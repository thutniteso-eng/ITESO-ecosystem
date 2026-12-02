import { forwardToGateway } from '@/lib/bff-gateway';

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  return forwardToGateway(req, `/v1/tenant/staff/${id}/reset-password`, { method: 'POST', body: {} });
}
