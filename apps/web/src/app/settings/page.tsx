import { getSettings } from '@otakuplay/core/settings';
import { Nav } from '@/components/Nav';
import { getCanva } from '@/lib/canva';
import { db, env } from '@/lib/services';
import { disconnectCanvaAction, saveSettingsAction } from '../actions';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Settings · OtakuPlay Studio' };

const CANVA_MESSAGES: Record<string, string> = {
  connected: 'Canva connected.',
  denied: 'Canva access was denied.',
  'bad-state': 'The Canva sign-in could not be verified. Try again.',
  'exchange-failed': 'Canva rejected the sign-in. Check the client id/secret and redirect URL.',
  'not-started': 'The Canva sign-in session expired. Try again.',
};

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ canva?: string }>;
}) {
  const canvaMessage = CANVA_MESSAGES[(await searchParams).canva ?? ''];
  const canva = getCanva();
  const canvaConnected = canva ? await canva.service.isConnected() : false;
  const settings = await getSettings(db());
  const { FB_DRY_RUN, ANTHROPIC_MODEL, FB_GRAPH_VERSION } = env();

  return (
    <>
      <Nav />
      <main className="mx-auto max-w-xl space-y-8 p-4">
        <section>
          <h1 className="mb-4 text-lg font-semibold">Brand &amp; limits</h1>
          <form action={saveSettingsAction} className="space-y-4">
            <label className="block text-sm">
              Brand name (poster footer)
              <input
                name="brandName"
                defaultValue={settings.brandName}
                className="input mt-1"
                required
              />
            </label>
            <label className="block text-sm">
              Page handle (poster footer)
              <input
                name="brandHandle"
                defaultValue={settings.brandHandle}
                className="input mt-1"
                required
              />
            </label>
            <label className="block text-sm">
              Max posts published per 24 hours
              <input
                name="dailyPostCap"
                type="number"
                min={1}
                max={50}
                defaultValue={settings.dailyPostCap}
                className="input mt-1"
              />
            </label>
            <button className="btn-primary">Save settings</button>
          </form>
        </section>

        <section className="space-y-2 text-sm text-zinc-400">
          <h2 className="text-base font-semibold text-zinc-200">Canva (optional)</h2>
          {!canva ? (
            <p>Set CANVA_CLIENT_ID and CANVA_CLIENT_SECRET to enable sending posters to Canva.</p>
          ) : canvaConnected ? (
            <form action={disconnectCanvaAction} className="flex items-center gap-3">
              <span className="text-green-300">Connected</span>
              <button className="btn">Disconnect</button>
            </form>
          ) : (
            <a href="/api/canva/connect" className="btn">
              Connect Canva
            </a>
          )}
          {canvaMessage ? <p className="text-zinc-300">{canvaMessage}</p> : null}
        </section>

        <section className="space-y-1 text-sm text-zinc-400">
          <h2 className="text-base font-semibold text-zinc-200">Environment</h2>
          <p>AI model: {ANTHROPIC_MODEL}</p>
          <p>Facebook Graph API: {FB_GRAPH_VERSION}</p>
          <p>
            Facebook mode:{' '}
            <strong className={FB_DRY_RUN ? 'text-amber-300' : 'text-green-300'}>
              {FB_DRY_RUN ? 'DRY RUN (photos upload unpublished)' : 'LIVE (posts go public)'}
            </strong>
          </p>
          <p>Change these in the server environment (.env), then restart.</p>
        </section>
      </main>
    </>
  );
}
