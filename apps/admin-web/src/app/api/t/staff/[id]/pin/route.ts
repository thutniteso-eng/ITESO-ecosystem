import { forwardToGateway } from '@/lib/bff-gateway';

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  return forwardToGateway(req, `/v1/tenant/staff/${id}/pin`, { method: 'DELETE' });
}
