import { forwardToGateway } from '@/lib/bff-gateway';

export async function GET(req: Request) {
  return forwardToGateway(req, '/v1/tenant/permissions', { method: 'GET' });
}
