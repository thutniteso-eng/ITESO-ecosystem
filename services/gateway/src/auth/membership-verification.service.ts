import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import { Pool } from 'pg';
import { connect, NatsConnection, StringCodec } from 'nats';

interface CachedMembership {
  id: string;
  tenantId: string;
  status: string;
  cachedAt: number;
}

@Injectable()
export class MembershipVerificationService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MembershipVerificationService.name);
  readonly pgPool: Pool;
  private readonly cache = new Map<string, CachedMembership>();
  private readonly CACHE_TTL_MS = 30 * 1000;
  private nc?: NatsConnection;

  constructor() {
    this.pgPool = new Pool({
      host: process.env.POSTGRES_HOST ?? 'postgres',
      port: Number(process.env.POSTGRES_PORT ?? 5432),
      user: process.env.POSTGRES_USER ?? 'iteso_gateway',
      password: process.env.POSTGRES_PASSWORD ?? '',
      database: process.env.POSTGRES_DB ?? 'platform',
      connectionTimeoutMillis: 3000,
    });
  }

  async onModuleInit(): Promise<void> {
    const natsUrl = process.env.NATS_URL ?? 'nats://nats:4222';
    try {
      this.nc = await connect({ servers: natsUrl, timeout: 3000, reconnect: true });
      this.subscribeToMembershipChanges();
    } catch (err) {
      this.logger.warn(`Gateway: NATS connection failed for membership listener: ${err}`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.nc) {
      await this.nc.drain();
      await this.nc.close();
    }
    await this.pgPool.end();
  }

  private subscribeToMembershipChanges(): void {
    if (!this.nc) return;
    const sub = this.nc.subscribe('platform.memberships.changed');
    const sc = StringCodec();

    (async () => {
      for await (const m of sub) {
        try {
          const payload = JSON.parse(sc.decode(m.data));
          if (payload?.membership_id) {
            this.evictCache(payload.membership_id);
          } else {
            this.cache.clear();
          }
        } catch {
          this.cache.clear();
        }
      }
    })().catch((err) => {
      this.logger.warn(`Gateway: NATS memberships subscription loop error: ${err}`);
    });
  }

  evictCache(membershipId: string): void {
    this.cache.delete(membershipId);
  }

  clearCache(): void {
    this.cache.clear();
  }

  async verifyMembershipActive(membershipId: string): Promise<CachedMembership> {
    const now = Date.now();
    const cached = this.cache.get(membershipId);
    if (cached && now - cached.cachedAt < this.CACHE_TTL_MS) {
      if (cached.status !== 'active') {
        throw new UnauthorizedException({
          error: 'MEMBERSHIP_DISABLED',
          message: 'Membership has been disabled',
        });
      }
      return cached;
    }

    const res = await this.pgPool.query(
      `SELECT id, tenant_id, status FROM memberships WHERE id = $1`,
      [membershipId],
    );

    if (res.rows.length === 0) {
      throw new UnauthorizedException({
        error: 'MEMBERSHIP_DISABLED',
        message: 'Membership not found or disabled',
      });
    }

    const row = res.rows[0];
    const membership: CachedMembership = {
      id: row.id,
      tenantId: row.tenant_id,
      status: row.status,
      cachedAt: now,
    };

    this.cache.set(membershipId, membership);

    if (membership.status !== 'active') {
      throw new UnauthorizedException({
        error: 'MEMBERSHIP_DISABLED',
        message: 'Membership has been disabled',
      });
    }

    return membership;
  }
}
