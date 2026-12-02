import { forwardToGateway } from '@/lib/bff-gateway';

export async function PUT(req: Request) {
  return forwardToGateway(req, '/v1/me/pin', { method: 'PUT' });
}
