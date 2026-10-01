import type { PrismaClient } from '@otakuplay/db';

export interface BrandSettings {
  brandName: string;
  brandHandle: string;
  dailyPostCap: number;
}

export const DEFAULT_SETTINGS: BrandSettings = {
  brandName: 'Otaku Play',
  brandHandle: '@otakuplay11',
  dailyPostCap: 5,
};

/** Reads settings from the Setting table, falling back to defaults for missing keys. */
export async function getSettings(db: PrismaClient): Promise<BrandSettings> {
  const rows = await db.setting.findMany();
  const stored = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return { ...DEFAULT_SETTINGS, ...stored } as BrandSettings;
}

export async function saveSettings(db: PrismaClient, patch: Partial<BrandSettings>): Promise<void> {
  for (const [key, value] of Object.entries(patch)) {
    await db.setting.upsert({
      where: { key },
      create: { key, value: value as never },
      update: { value: value as never },
    });
  }
}
