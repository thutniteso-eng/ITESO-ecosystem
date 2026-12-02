import { NextResponse } from 'next/server';
import { validateOrigin } from '@/lib/csrf';
import { clearSessionCookie, getSession, setSessionCookie } from '@/lib/session';

export async function PUT(req: Request) {
  if (!validateOrigin(req)) {
    return NextResponse.json({ error: 'CSRF_ORIGIN_INVALID' }, { status: 403 });
  }

  const session = await getSession();
  if (!session || session.account.isPlatformAdmin || !session.tenant) {
    return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const gwUrl = (process.env.GATEWAY_URL || 'http://gateway:3000').replace(/\/+$/, '');

  const res = await fetch(`${gwUrl}/v1/me/password`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.accessToken}`,
      'X-Tenant': session.tenant,
    },
    body: JSON.stringify(body),
  });

  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    await clearSessionCookie();
    return NextResponse.json(data, { status: 401 });
  }

  if (res.ok) {
    await setSessionCookie({
      ...session,
      accessToken: data.access_token || session.accessToken,
      refreshToken: data.refresh_token || session.refreshToken,
      expiresAt: data.expires_in ? Date.now() + data.expires_in * 1000 : session.expiresAt,
      issuedAt: Date.now(),
      passwordChangeRequired: false,
    });
  }

  return NextResponse.json(
    { success: Boolean(data.success), error: data.error, message: data.message },
    { status: res.status },
  );
}
