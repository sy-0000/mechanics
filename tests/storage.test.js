import { describe, it, expect } from 'vitest';
import { checkStorage, storageLimit, STORAGE_LIMIT_BYTES } from '../worker/lib/storage.js';
import { HttpError } from '../worker/lib/http.js';

const fakeDb = (works, boards, aids = 0, scenes = 0) => ({ prepare: () => ({ bind: () => ({ first: async () => ({ works, boards, aids, scenes }) }) }) });

describe('檔案總容量上限', () => {
  it('預設 9 GB,可用環境變數覆蓋', () => {
    expect(STORAGE_LIMIT_BYTES).toBe(9 * 1024 ** 3);
    expect(storageLimit({})).toBe(STORAGE_LIMIT_BYTES);
    expect(storageLimit({ STORAGE_LIMIT_BYTES: '1000' })).toBe(1000);
  });
  it('未超過上限時通過', async () => {
    await expect(checkStorage({ DB: fakeDb(400, 100), STORAGE_LIMIT_BYTES: '1000' }, 500)).resolves.toBeUndefined();
  });
  it('超過上限時丟 507 storage_full', async () => {
    const err = await checkStorage({ DB: fakeDb(400, 100), STORAGE_LIMIT_BYTES: '1000' }, 501).catch(e => e);
    expect(err).toBeInstanceOf(HttpError);
    expect(err.status).toBe(507);
    expect(err.code).toBe('storage_full');
  });
});

describe('自訂教具也算容量', () => {
  it('works + boards + aids', async () => {
    const err = await checkStorage({ DB: fakeDb(400, 100, 300), STORAGE_LIMIT_BYTES: '1000' }, 201).catch(e => e);
    expect(err.status).toBe(507);
  });
});

describe('自訂場景也算容量', () => {
  it('works + boards + aids + scenes', async () => {
    await expect(checkStorage({ DB: fakeDb(400, 100, 0, 300), STORAGE_LIMIT_BYTES: '1000' }, 200)).resolves.toBeUndefined();
    expect((await checkStorage({ DB: fakeDb(400, 100, 0, 300), STORAGE_LIMIT_BYTES: '1000' }, 201).catch(e => e)).status).toBe(507);
  });
});
