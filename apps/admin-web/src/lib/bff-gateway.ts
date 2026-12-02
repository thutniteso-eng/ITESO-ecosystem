import { NextResponse } from 'next/server';
import { validateOrigin } from './csrf';
import { clearSessionCookie, getSession } from './session';

const GATEWAY_URL = () => (process.env.GATEWAY_URL || 'http://gateway:3000').replace(/\/+$/, '');

export async function forwardToGateway(
  req: Request,
  gatewayPath: string,
  options?: { method?: string; body?: unknown },
): Promise<NextResponse> {
  const method = (options?.method || req.method || 'GET').toUpperCase();

  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && !validateOrigin(req)) {
    return NextResponse.json(
      { error: 'CSRF_ORIGIN_INVALID', message: 'Yêu cầu không hợp lệ (Origin mismatch)' },
      { status: 403 },
    );
  }

  const session = await getSession();
  if (!session || session.account.isPlatformAdmin || !session.tenant) {
    return NextResponse.json(
      { error: 'UNAUTHORIZED', message: 'Phiên đăng nhập không hợp lệ' },
      { status: 401 },
    );
  }

  let bodyText: string | undefined;
  if (['POST', 'PUT', 'PATCH'].includes(method)) {
    if (options && 'body' in options) {
      bodyText = JSON.stringify(options.body ?? {});
    } else {
      const raw = await req.text();
      bodyText = raw || '{}';
    }
  }

  try {
    const res = await fetch(`${GATEWAY_URL()}${gatewayPath}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.accessToken}`,
        'X-Tenant': session.tenant,
      },
      ...(bodyText !== undefined ? { body: bodyText } : {}),
    });

    const data = await res.json().catch(() => ({}));

    if (res.status === 401) {
      await clearSessionCookie();
    }

    return NextResponse.json(data, { status: res.status });
  } catch (err) {
    return NextResponse.json(
      { error: 'BAD_GATEWAY', message: String(err) },
      { status: 502 },
    );
  }
}
