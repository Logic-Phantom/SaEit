import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as entry from '../src/index';
import worker, { type Env } from '../src/index';
import { resolveStation, stationLabel } from '../src/stations';

const env = (success = true): Env => ({ LIMITER: { limit: async () => ({ success }) } });
const headers = (version: string) => ({ 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': version });

async function rpc(method: string, params: unknown, version = '2025-11-25') {
  const res = await worker.fetch(new Request('https://x.test/mcp', { method: 'POST', headers: headers(version), body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }), env());
  expect(res.status).toBe(200);
  const body = await res.text();
  const data = body.startsWith('{') ? body : body.split('\n').find((l) => l.startsWith('data: '))!.slice(6);
  return JSON.parse(data);
}
const call = async (name: string, args: unknown) => {
  const { result } = await rpc('tools/call', { name, arguments: args });
  return { text: result.content[0].text as string, isError: !!result.isError };
};
const middle = (...stations: string[]) => call('recommend_middle_station', { stations });

let logs: string[];
beforeEach(() => { logs = []; vi.spyOn(console, 'log').mockImplementation((m) => void logs.push(String(m))); });
afterEach(() => vi.restoreAllMocks());

describe('프로토콜', () => {
  it.each(['2025-03-26', '2025-06-18', '2025-11-25'])('%s 로 연결된다', async (version) => {
    const { result } = await rpc('initialize', { protocolVersion: version, capabilities: {}, clientInfo: { name: 't', version: '1' } }, version);
    expect(result.protocolVersion).toBe(version);
  });

  it('도구는 3개이고 PlayMCP 필수 항목을 갖춘다', async () => {
    const { result } = await rpc('tools/list', {});
    expect(result.tools.map((t: { name: string }) => t.name)).toEqual(['find_station', 'recommend_middle_station', 'compare_meeting_stations']);
    for (const t of result.tools) {
      expect(t.description).toContain('SaEit(사잇)');
      expect(t.description.length).toBeLessThanOrEqual(1024);
      expect(t.inputSchema.type).toBe('object');
      expect(Object.keys(t.annotations).sort()).toEqual(['destructiveHint', 'idempotentHint', 'openWorldHint', 'readOnlyHint', 'title']);
    }
    expect(JSON.stringify(result).toLowerCase()).not.toContain('kakao');
  });
});

describe('중간역 추천', () => {
  it('정상: 추정치 안내와 출처를 함께 준다', async () => {
    const r = await middle('강남', '홍대입구역');
    expect(r.isError).toBe(false);
    expect(r.text).toMatch(/1\. \*\*/);
    expect(r.text).toContain('표준 운행시간 기준 추정치');
    expect(r.text).toContain('출처: 서울교통공사');
    expect(r.text).not.toMatch(/정확한 도착/);
    expect(r.text.length).toBeLessThan(2000);
  });
  it('없는 역', async () => expect((await middle('강남', '없는역이름')).text).toContain('역을 찾지 못했어요'));
  it('비슷한 이름은 넘겨짚지 않고 되묻는다', async () => {
    const { text } = await middle('강남', '홍대');
    expect(text).toContain('홍대입구');
    expect(text).not.toContain('중간역 추천');
  });
  it('같은 이름의 역은 되묻고, 노선을 붙이면 계산한다', async () => {
    const { text } = await middle('신촌', '강남');
    expect(text).toContain('어느 역인가요?');
    expect(text).toContain('신촌 [2호선]');
    expect(text).toContain('신촌(경의중앙선) [경의중앙선]');
    expect((await middle('신촌(2호선)', '강남')).text).toContain('중간역 추천');
    expect((await middle('경의중앙선 신촌', '강남')).text).toContain('신촌(경의중앙선) ');
  });
  it('역 1개, 7개는 계산하지 않는다', async () => {
    const one = await middle('강남');
    expect(one.isError).toBe(true);
    expect(one.text).toContain('2개 이상');
    const many = await middle(...Array(7).fill('강남'));
    expect(many.isError).toBe(true);
    expect(many.text).toContain('6개까지');
  });
});

describe('약속 장소 비교', () => {
  const compare = (stations: string[], places: string[]) => call('compare_meeting_stations', { stations, places });
  it('정상: 표, 추정치 안내, 출처를 준다', async () => {
    const r = await compare(['강남', '노원'], ['왕십리', '홍대입구']);
    expect(r.isError).toBe(false);
    expect(r.text).toContain('| 약속 장소 | 강남 | 노원 | 최대 |');
    expect(r.text).toContain('표준 운행시간 기준 추정치');
    expect(r.text).toContain('출처: 서울교통공사');
  });
  it('가장 큰 입력도 24,000자보다 훨씬 짧다', async () => {
    const r = await compare(['강남', '노원', '사당', '잠실', '수원', '인천'], ['왕십리', '홍대입구', '서울역', '고속터미널', '종로3가']);
    expect(r.text.match(/^\| .+분/gm)).toHaveLength(5);
    expect(r.text.length).toBeLessThan(3000);
  });
  it('이름이 정해지지 않으면 어느 쪽인지 밝혀 되묻는다', async () => {
    expect((await compare(['신촌', '강남'], ['왕십리', '홍대입구'])).text).toContain('출발역을 먼저 확인');
    const { text } = await compare(['강남', '노원'], ['양평', '없는역이름']);
    expect(text).toContain('약속 장소 역을 먼저 확인');
    expect(text).toContain('역을 찾지 못했어요');
    expect(text).not.toContain('**약속 장소 비교**');
  });
  it('개수가 맞지 않거나 같은 역이면 계산하지 않는다', async () => {
    expect((await compare(['강남'], ['왕십리', '홍대입구'])).isError).toBe(true);
    expect((await compare(['강남', '노원'], ['왕십리'])).text).toContain('2개 이상');
    expect((await compare(['강남', '노원'], Array(6).fill('왕십리'))).text).toContain('5개까지');
    expect((await compare(['강남', '노원'], ['왕십리', '왕십리역'])).text).toContain('서로 다른 역');
  });
});

describe('역 이름', () => {
  const name = (q: string) => { const r = resolveStation(q); return r.kind === 'one' ? stationLabel(r.idx) : r.kind; };
  it.each([
    ['서울', '서울역'], ['서울역', '서울역'], [' s0074 ', '신촌 [2호선]'], ['2호선 신촌', '신촌 [2호선]'],
    ['신촌역(경의중앙선)', '신촌(경의중앙선)'], ['양평 5호선', '양평 [5호선]'], ['양평(경의중앙선)', '양평(경의중앙선)'],
  ])('%s → %s', (q, want) => expect(name(q).startsWith(want)).toBe(true));
  it('정하지 못하는 이름', () => {
    expect(name('양평')).toBe('many');
    expect(name('신촌(3호선)')).not.toMatch(/ID/);
    expect(name('ㄱㄴ')).toBe('similar');
    expect(name('역')).toBe('none');
    expect(name('2호선')).toBe('none');
  });
  it('찾기 도구: 같은 이름이면 물어보라고 알린다', async () => {
    expect((await call('find_station', { query: '신촌' })).text).toContain('사용자에게 물어보세요');
    expect((await call('find_station', { query: '강남' })).text).not.toContain('물어보세요');
    expect((await call('find_station', { query: '**없는**\n[링크](https://x.y)' })).text).not.toMatch(/\*\*없는|\]\(/);
  });
});

describe('보호', () => {
  it('진입 파일은 처리기만 내보낸다(다른 값이 있으면 Workers가 시작하지 못한다)', () => expect(Object.keys(entry)).toEqual(['default']));
  it('기록에는 도구 이름과 성공 여부만 남는다', async () => {
    await middle('강남', '홍대입구');
    await middle('강남', '없는역이름');
    expect(logs.map((l) => JSON.parse(l))).toEqual([{ tool: 'recommend_middle_station', ok: true }, { tool: 'recommend_middle_station', ok: false }]);
  });
  it('큰 요청, 긴 이름, 호출 제한, 다른 주소와 방식을 막는다', async () => {
    const post = (body: string, e = env()) => worker.fetch(new Request('https://x.test/mcp', { method: 'POST', headers: headers('2025-11-25'), body }), e);
    expect((await post('x'.repeat(16 * 1024 + 1))).status).toBe(413);
    expect((await post('{}', env(false))).status).toBe(429);
    expect((await call('find_station', { query: '가'.repeat(41) })).isError).toBe(true);
    expect((await worker.fetch(new Request('https://x.test/mcp'), env())).status).toBe(405);
    expect((await worker.fetch(new Request('https://x.test/'), env())).status).toBe(404);
  });
});
