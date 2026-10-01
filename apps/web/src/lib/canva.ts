import { CanvaClient, CanvaService } from '@otakuplay/core/publish';
import { db, env, storage } from './services';

export function canvaRedirectUri(): string {
  return env().CANVA_REDIRECT_URI ?? `${env().APP_URL}/api/canva/callback`;
}

/** Returns null when Canva credentials are not configured (the integration is optional). */
export function getCanva(): { client: CanvaClient; service: CanvaService } | null {
  const { CANVA_CLIENT_ID, CANVA_CLIENT_SECRET, AUTH_SECRET } = env();
  if (!CANVA_CLIENT_ID || !CANVA_CLIENT_SECRET) return null;
  const client = new CanvaClient({
    clientId: CANVA_CLIENT_ID,
    clientSecret: CANVA_CLIENT_SECRET,
    redirectUri: canvaRedirectUri(),
  });
  return {
    client,
    service: new CanvaService({ db: db(), client, storage: storage(), secret: AUTH_SECRET }),
  };
}
