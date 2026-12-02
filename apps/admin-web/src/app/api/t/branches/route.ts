import { forwardToGateway } from '@/lib/bff-gateway';

export async function GET(req: Request) {
  return forwardToGateway(req, '/v1/tenant/branches', { method: 'GET' });
}

export async function POST(req: Request) {
  return forwardToGateway(req, '/v1/tenant/branches', { method: 'POST' });
}
