import { NextResponse, type NextRequest } from 'next/server';
import { getCanva } from '@/lib/canva';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const settings = new URL('/settings', request.url);
  const canva = getCanva();
  const params = request.nextUrl.searchParams;
  const saved = request.cookies.get('canva_oauth')?.value;

  const fail = (reason: string) => {
    settings.searchParams.set('canva', reason);
    const res = NextResponse.redirect(settings);
    res.cookies.delete({ name: 'canva_oauth', path: '/api/canva' });
    return res;
  };

  if (!canva || !saved) return fail('not-started');
  if (params.get('error')) return fail('denied');

  const { verifier, state } = JSON.parse(saved) as { verifier: string; state: string };
  const code = params.get('code');
  if (!code || params.get('state') !== state) return fail('bad-state');

  try {
    await canva.service.connect(code, verifier);
  } catch {
    return fail('exchange-failed');
  }
  settings.searchParams.set('canva', 'connected');
  const res = NextResponse.redirect(settings);
  res.cookies.delete({ name: 'canva_oauth', path: '/api/canva' });
  return res;
}
