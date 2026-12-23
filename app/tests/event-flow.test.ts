// @vitest-environment jsdom
// 핵심 행동을 화면에서 끝냈을 때 통계 이벤트가 정확한 이름·모양으로 한 번만 나가는지 확인한다(토스 SDK는 흉내).
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  window.ReactNativeWebView = {};
  window.scrollTo = () => {};
});
vi.mock('@apps-in-toss/web-framework');

import { Analytics, kv, Share as share } from '../__mocks__/@apps-in-toss/web-framework';
import { App } from '../src/App';
import { fill, go, mount, tap, until } from './ui';

const { log } = Analytics;
const event = (name: string) => ({ log_name: name, log_type: 'event', params: {} });
/** 지금까지 나간 행동 이벤트(화면 이벤트 제외) */
const events = () => log.mock.calls.map((c) => c[0] as { log_type: string }).filter((e) => e.log_type === 'event');

let unmount = () => {};
beforeEach(async () => {
  log.mockClear();
  kv.clear();
  share.createLink.mockClear();
  share.sendMessage.mockClear();
  unmount = await mount(App);
});
afterEach(() => unmount());

const pick = async (slot: number, name: string) => {
  await tap('출발역 선택', slot);
  await fill('#station-q', name);
  await tap(`${name} (`);
};

it('출발역을 넣고 결과를 보면 result_view·stations_submitted, 공유하면 result_shared', async () => {
  await go('/input');
  await pick(0, '강남');
  await pick(0, '홍대입구');
  expect(events()).toEqual([]);
  await tap('중간역 찾기');
  await until(() => events().length >= 2, '결과 이벤트');
  expect(events()).toEqual([event('result_view'), event('stations_submitted')]);

  await tap('친구에게 공유하기');
  await until(() => events().length >= 3, '공유 이벤트');
  expect(events()[2]).toEqual(event('result_shared'));
  expect(share.sendMessage).toHaveBeenCalledTimes(1);

  // 받은 링크로 연 사람은 결과를 봤을 뿐 직접 입력한 것이 아니다
  const link = share.createLink.mock.calls[0][0].path.split('?')[1];
  log.mockClear();
  await go('/');
  await go(`/result?${link}`);
  await until(() => events().length, '받은 결과 이벤트');
  expect(events()).toEqual([event('result_view')]);
});

it('공유 창을 열지 못하면 result_shared를 보내지 않는다', async () => {
  share.sendMessage.mockRejectedValueOnce(new Error('fail'));
  await go('/input');
  await pick(0, '강남');
  await pick(0, '시청');
  await tap('중간역 찾기');
  await tap('친구에게 공유하기');
  await until(() => document.body.textContent?.includes('공유하지 못했어요'), '실패 안내');
  expect(events()).not.toContainEqual(event('result_shared'));
});
