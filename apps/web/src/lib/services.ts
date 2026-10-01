import { getEnv } from '@otakuplay/core/config';
import { LocalDiskStorage } from '@otakuplay/core/storage';
import { getPrisma } from '@otakuplay/db';

export const db = () => getPrisma();
export const env = () => getEnv();
export const storage = () => new LocalDiskStorage(getEnv().STORAGE_DIR);
