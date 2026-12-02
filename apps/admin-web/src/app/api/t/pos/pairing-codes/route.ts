import { forwardToGateway } from '@/lib/bff-gateway';

export async function POST(req: Request) {
  return forwardToGateway(req, '/v1/pos/pairing-codes', { method: 'POST' });
}
