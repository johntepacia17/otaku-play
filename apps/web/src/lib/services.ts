import { getEnv } from '@otakuplay/core/config';
import { FacebookClient } from '@otakuplay/core/publish';
import { LocalDiskStorage } from '@otakuplay/core/storage';
import { getPrisma } from '@otakuplay/db';

export const db = () => getPrisma();
export const env = () => getEnv();
export const storage = () => new LocalDiskStorage(getEnv().STORAGE_DIR);

/** Same configuration as the worker's client; the web app only uses it to cancel scheduled posts. */
export const facebook = () => {
  const e = getEnv();
  return new FacebookClient({
    pageId: e.FB_PAGE_ID,
    accessToken: e.FB_PAGE_ACCESS_TOKEN,
    graphVersion: e.FB_GRAPH_VERSION,
    dryRun: e.FB_DRY_RUN,
  });
};
