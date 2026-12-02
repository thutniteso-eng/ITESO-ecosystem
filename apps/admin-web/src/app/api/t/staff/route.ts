import { forwardToGateway } from '@/lib/bff-gateway';

export async function GET(req: Request) {
  return forwardToGateway(req, '/v1/tenant/staff', { method: 'GET' });
}

export async function POST(req: Request) {
  return forwardToGateway(req, '/v1/tenant/staff', { method: 'POST' });
}
