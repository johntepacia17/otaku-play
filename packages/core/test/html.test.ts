import { describe, expect, it } from 'vitest';
import { toDbSafeText } from '../src/news/html';

describe('toDbSafeText', () => {
  it('keeps text a Windows-1252 database can store', () => {
    const text = 'It’s a “test” — café €5…\nsecond line';
    expect(toDbSafeText(text)).toBe(text);
  });

  it('replaces symbols and CJK text that WIN1252 rejects with a single space', () => {
    expect(toDbSafeText('Comic Earth☆Star')).toBe('Comic Earth Star');
    expect(toDbSafeText('東京レイヴンズ Tokyo Ravens')).toBe(' Tokyo Ravens');
    expect(toDbSafeText('emoji 🙂 ok')).toBe('emoji ok');
  });
});
