import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { env } from '@/lib/services';

export const dynamic = 'force-dynamic';

/** Serves hand-picked art kept in `storage/art` (`storage://art/<file>`) to the dashboard preview. Admin-only via the proxy. */
export async function GET(_req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  if (!/^[\w.-]+\.(png|jpe?g|webp)$/i.test(name)) return new Response('Not found', { status: 404 });
  try {
    const data = await readFile(join(env().STORAGE_DIR, 'art', name));
    const type = /\.png$/i.test(name) ? 'image/png' : /\.webp$/i.test(name) ? 'image/webp' : 'image/jpeg';
    return new Response(new Uint8Array(data), {
      headers: { 'Content-Type': type, 'Cache-Control': 'private, max-age=60' },
    });
  } catch {
    return new Response('Not found', { status: 404 });
  }
}
