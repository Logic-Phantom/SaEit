// 앱과 같은 입력 → 같은 결과. 앱 결과 화면이 쓰는 useResult 훅을 실제로 돌려 MCP 답과 비교한다(테스트에서만 react를 쓴다).
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { graph, stationName } from '../../app/src/data/graph';
import { RESULT_LIMIT as APP_LIMIT, useResult, type ResultState } from '../../app/src/features/results/useResult';
import { minutes } from '../../app/src/lib/format';
import { compareStationsAnswer, middleStationAnswer, RESULT_LIMIT } from '../src/tools';

function appResult(query: string): ResultState {
  let out: ResultState | null = null;
  const Probe = () => { out = useResult(); return null; };
  renderToString(createElement(MemoryRouter, { initialEntries: [`/result?${query}`] }, createElement(Probe)));
  if (!out) throw new Error(`앱이 받지 않는 입력: ${query}`);
  return out;
}

/** MCP 답에서 역 이름, 최대·평균 분, 사람별 분·환승을 읽는다 */
function parse(text: string) {
  return [...text.matchAll(/^\d+\. \*\*(.+?)\*\* 가장 오래 걸리는 사람 약 (\d+)분, 평균 약 (\d+)분( · 추정 포함)?\n {3}- (.+)$/gm)].map((m) => ({
    name: m[1], max: +m[2], avg: +m[3], estimated: !!m[4],
    per: [...m[5].matchAll(/(\d+)분\(환승 (\d+)회\)/g)].map((p) => [+p[1], +p[2]]),
  }));
}

const id = (name: string) => graph.raw.stations.find((s) => s.name === name)!.id;
/** 사람 수·노선이 다양하도록 역 목록에서 일정 간격으로 뽑는다(매번 같은 입력) */
const spread = Array.from({ length: 40 }, (_, k) => Array.from({ length: 2 + (k % 5) }, (_, j) => graph.raw.stations[(k * 37 + j * 101) % graph.raw.stations.length].id));
const cases = [[id('강남'), id('홍대입구')], [id('수원'), id('노원'), id('인천')], [id('신촌'), id('신촌(경의중앙선)')], ...spread];

describe('앱과 같은 결과', () => {
  it('추천 개수가 앱과 같다', () => expect(RESULT_LIMIT).toBe(APP_LIMIT));

  for (const [label, all, fewer] of [['기본', false, false], ['모든 역', true, false], ['환승 적은 순', false, true], ['둘 다', true, true]] as const) {
    it(`${label}: ${cases.length}가지 출발역`, () => {
      for (const s of cases) {
        const app = appResult(`v=1&s=${s.join(',')}${all ? '&m=all' : ''}${fewer ? '&t=1' : ''}`);
        const want = app.results.map((r) => ({
          name: stationName(r.stationIdx), max: minutes(r.maxSec), avg: minutes(r.avgSec), estimated: r.estimated,
          per: r.per.map((p) => [minutes(p.sec), p.transfers]),
        }));
        expect(want.length).toBeGreaterThan(0);
        expect(parse(middleStationAnswer(s, fewer, all).text), s.join(',')).toEqual(want);
      }
    });
  }

  it(`약속 장소 비교: 앱 추천 역을 넣으면 시간·환승·공평 점수와 순서가 같다(${cases.length}가지)`, () => {
    for (const s of cases) {
      const app = appResult(`v=1&s=${s.join(',')}&m=all`);
      // 넣는 순서를 뒤집어도 앱의 순서로 나와야 한다
      const { text } = compareStationsAnswer(s, app.results.map((r) => graph.raw.stations[r.stationIdx].id).reverse());
      const got = [...text.matchAll(/^\| (.+?)(?: \(추정 포함\))? \| (\d.+?) \| (\d+)분 \| (\d+)분 \| \d+분 \| (\d+)회 \| (\d+) \|$/gm)].map((m) => ({
        name: m[1], per: [...m[2].matchAll(/(\d+)분·환승 (\d+)회/g)].map((p) => [+p[1], +p[2]]), max: +m[3], avg: +m[4], transfers: +m[5], fairness: +m[6],
      }));
      expect(got, s.join(',')).toEqual(app.results.map((r) => ({
        name: stationName(r.stationIdx), per: r.per.map((p) => [minutes(p.sec), p.transfers]), max: minutes(r.maxSec), avg: minutes(r.avgSec), transfers: r.totalTransfers, fairness: r.fairness,
      })));
    }
  });
});
