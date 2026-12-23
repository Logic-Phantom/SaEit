// 토스 공유 링크에 공유 그림이 붙고, 그림 때문에 실패해도 링크는 만들어지는지 확인한다.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const createLink = vi.hoisted(() => vi.fn<(v: { path: string; ogImageUrl?: string }) => Promise<string>>(async () => 'https://toss.test/x'));
vi.mock('@apps-in-toss/web-framework', () => ({ Share: { createLink } }));

import { createResultLink, OG_IMAGE_URL } from '../src/platform/toss';

beforeEach(() => vi.stubGlobal('window', { ReactNativeWebView: {} }));
afterEach(() => {
  vi.unstubAllGlobals();
  createLink.mockClear();
});

it('공유 그림 주소를 함께 넘긴다', async () => {
  expect(await createResultLink('v=1')).toBe('https://toss.test/x');
  expect(createLink.mock.calls).toEqual([[{ path: 'intoss://saeit/result?v=1', ogImageUrl: OG_IMAGE_URL }]]);
});

it('그림을 붙여 실패하면 그림 없이 다시 만든다', async () => {
  createLink.mockRejectedValueOnce(new Error('image'));
  expect(await createResultLink('v=1')).toBe('https://toss.test/x');
  expect(createLink.mock.calls[1]).toEqual([{ path: 'intoss://saeit/result?v=1' }]);
});

it('그림은 저장소에 있는 1200×600 PNG다', () => {
  expect(OG_IMAGE_URL).toMatch(/^https:\/\/raw\.githubusercontent\.com\/Logic-Phantom\/SaEit\/main\/assets\/brand\/og-share\.png$/);
  const png = readFileSync(new URL('../../assets/brand/og-share.png', import.meta.url));
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 600]);
});
