import { createPkcePair } from '@otakuplay/core/publish';
import { NextResponse } from 'next/server';
import { getCanva } from '@/lib/canva';

export const dynamic = 'force-dynamic';

/** Starts the Canva OAuth (PKCE) flow. The verifier and state live in a short-lived httpOnly cookie. */
export async function GET(request: Request) {
  const canva = getCanva();
  if (!canva)
    return new Response('Canva is not configured (CANVA_CLIENT_ID / CANVA_CLIENT_SECRET).', {
      status: 400,
    });

  const pkce = createPkcePair();
  const response = NextResponse.redirect(canva.client.buildAuthorizeUrl(pkce));
  response.cookies.set(
    'canva_oauth',
    JSON.stringify({ verifier: pkce.verifier, state: pkce.state }),
    {
      httpOnly: true,
      sameSite: 'lax',
      secure: new URL(request.url).protocol === 'https:',
      maxAge: 600,
      path: '/api/canva',
    },
  );
  return response;
}
