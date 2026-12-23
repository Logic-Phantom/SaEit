// 사잇 MCP 도구 3개. 계산(evaluate)·자료(graph.v1.json)·검색은 미니앱 코드를 그대로 불러 쓴다. 여기서 다시 계산하지 않는다.
import { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { graph, stationName } from '../../app/src/data/graph';
import { evaluate, MAX_PARTICIPANTS, MIN_PARTICIPANTS } from '../../app/src/engine';
import { minutes } from '../../app/src/lib/format';
import { findStations, resolveStation, stationLabel } from './stations';

/** 앱 결과 화면(RESULT_LIMIT)과 같은 개수. 테스트가 두 값이 같은지 확인한다 */
export const RESULT_LIMIT = 5;
const SEARCH_LIMIT = 10;
/** 한 번에 비교할 약속 장소 수 */
export const COMPARE_MIN = 2;
export const COMPARE_MAX = 5;
const NAME_MAX = 40;

export interface CallLog { tool: string; ok: boolean }

const NOTE = `※ 표준 운행시간 기준 추정치이며 실제 소요시간·배차·지연·급행과 다를 수 있어요.\n${graph.raw.note ?? ''}`.trim();
const SOURCE = `출처: ${[...new Set(graph.raw.sources.map((s) => s.attribution.match(/^출처: ([^,(]+)/)?.[1].trim()).filter(Boolean))].join(', ')} 공공데이터 · 자료 생성일 ${graph.raw.builtAt}`;

const ANNOTATIONS = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const bullets = (idxs: number[]) => idxs.map((i) => `- ${stationLabel(i)}`).join('\n');
/** 사용자가 보낸 글을 되돌려 줄 때 마크다운·줄바꿈을 뺀다 */
const quote = (s: string) => `'${s.replace(/[^\p{L}\p{N} ().·-]/gu, '').trim()}'`;

interface Answer { ok: boolean; text: string }

export function findStationAnswer(query: string): Answer {
  const idxs = findStations(query, SEARCH_LIMIT);
  if (!idxs.length) return { ok: false, text: `${quote(query)} 역을 찾지 못했어요. 역 이름을 다시 확인해 주세요.\n${graph.raw.note ?? ''}`.trim() };
  const same = resolveStation(query);
  const ask = same.kind === 'many' ? '\n\n이름이 같은 역이 여럿이에요. 어느 노선의 역인지 사용자에게 물어보세요.' : '';
  return { ok: true, text: `**${quote(query)} 검색 결과**\n${bullets(idxs)}${ask}` };
}

/** 이름을 역으로 바꾼다. 하나로 정해지지 않는 이름이 있으면 되물을 답을 돌려준다 */
function resolveAll(names: string[], role: string): { idxs: number[] } | { ask: Answer } {
  const idxs: number[] = [];
  const problems: string[] = [];
  for (const name of names) {
    const r = resolveStation(name);
    if (r.kind === 'one') idxs.push(r.idx);
    else if (r.kind === 'many') problems.push(`${quote(name)}: 이름이 같은 역이 여럿이에요. 어느 역인가요?\n${bullets(r.idxs)}`);
    else if (r.kind === 'similar') problems.push(`${quote(name)}: 정확히 맞는 역이 없어요. 혹시 이 중에 있나요?\n${bullets(r.idxs)}`);
    else problems.push(`${quote(name)}: 역을 찾지 못했어요.`);
  }
  if (problems.length) {
    return { ask: { ok: false, text: `**${role}을 먼저 확인해 주세요**\n\n${problems.join('\n\n')}\n\n임의로 고르지 말고 사용자에게 물어본 뒤, 역 ID나 '신촌(2호선)'처럼 노선을 붙인 이름으로 다시 불러 주세요.\n${graph.raw.note ?? ''}`.trim() } };
  }
  return { idxs };
}

export function middleStationAnswer(names: string[], preferFewerTransfers: boolean, allStations: boolean): Answer {
  const from = resolveAll(names, '출발역');
  if ('ask' in from) return from.ask;
  const starts = from.idxs;

  const { results } = evaluate(graph, starts, { candidates: allStations ? 'all' : 'hubs', preferFewerTransfers, limit: RESULT_LIMIT });
  if (!results.length) return { ok: false, text: '모든 출발역에서 갈 수 있는 중간역을 찾지 못했어요.' };

  const list = results.map((c, i) => {
    const per = c.per.map((p, k) => `${stationName(starts[k])} ${minutes(p.sec)}분(환승 ${p.transfers}회)`).join(', ');
    return `${i + 1}. **${stationName(c.stationIdx)}** 가장 오래 걸리는 사람 약 ${minutes(c.maxSec)}분, 평균 약 ${minutes(c.avgSec)}분${c.estimated ? ' · 추정 포함' : ''}\n   - ${per}`;
  });
  return { ok: true, text: `**중간역 추천** (${allStations ? '모든 역' : '환승역'} 기준)\n\n${list.join('\n')}\n\n${NOTE}\n${SOURCE}` };
}

/** 사용자가 고른 약속 장소끼리 비교한다. 앱의 evaluate를 모든 역으로 돌린 결과에서 고른 역만 꺼내므로 시간·순서·공평 점수가 앱과 같다 */
export function compareStationsAnswer(names: string[], places: string[]): Answer {
  const from = resolveAll(names, '출발역');
  if ('ask' in from) return from.ask;
  const to = resolveAll(places, '약속 장소 역');
  if ('ask' in to) return to.ask;
  const starts = from.idxs;
  const wanted = new Set(to.idxs);
  if (wanted.size < COMPARE_MIN) return { ok: false, text: '비교할 약속 장소가 같은 역이에요. 서로 다른 역을 2개 이상 알려 주세요.' };

  const { results } = evaluate(graph, starts, { candidates: 'all', preferFewerTransfers: false, limit: graph.raw.stations.length });
  const rows = results.filter((c) => wanted.has(c.stationIdx));
  const missing = [...wanted].filter((i) => !rows.some((c) => c.stationIdx === i));
  if (!rows.length) return { ok: false, text: '모든 출발역에서 갈 수 있는 약속 장소가 없어요.' };

  const head = `| 약속 장소 | ${starts.map(stationName).join(' | ')} | 최대 | 평균 | 가장 긴 사람과 짧은 사람의 차이 | 총 환승 | 공평 점수 |`;
  const line = `|${'---|'.repeat(starts.length + 6)}`;
  const body = rows.map((c) => `| ${stationName(c.stationIdx)}${c.estimated ? ' (추정 포함)' : ''} | ${c.per.map((p) => `${minutes(p.sec)}분·환승 ${p.transfers}회`).join(' | ')} | ${minutes(c.maxSec)}분 | ${minutes(c.avgSec)}분 | ${minutes(c.maxSec - c.minSec)}분 | ${c.totalTransfers}회 | ${c.fairness} |`);
  const pick = (score: (c: (typeof rows)[number]) => number) => {
    const best = Math.min(...rows.map(score));
    return rows.filter((c) => score(c) === best).map((c) => stationName(c.stationIdx)).join(', ');
  };
  const notes = [
    `- 가장 오래 걸리는 사람의 시간이 짧은 곳: **${pick((c) => minutes(c.maxSec))}**`,
    `- 서로 걸리는 시간이 비슷한 곳: **${pick((c) => minutes(c.maxSec - c.minSec))}**`,
    `- 환승이 적은 곳: **${pick((c) => c.totalTransfers)}**`,
    ...(missing.length ? [`- 갈 수 없는 출발역이 있어 뺀 곳: ${missing.map(stationName).join(', ')}`] : []),
  ];
  return { ok: true, text: `**약속 장소 비교**\n\n${[head, line, ...body].join('\n')}\n\n${notes.join('\n')}\n\n공평 점수는 가장 짧은 시간 ÷ 가장 긴 시간 × 100인 참고 값이에요.\n${NOTE}\n${SOURCE}` };
}

export function createSaeitMcpServer(log: (entry: CallLog) => void): McpServer {
  const server = new McpServer({ name: 'saeit', title: '사잇', version: '0.2.0' });

  /** 기록에는 도구 이름과 성공 여부만 넘긴다. 출발역·결과·오류 내용은 남기지 않는다 */
  const run = (tool: string, answer: () => Answer) => {
    let a: Answer;
    let isError = false;
    try {
      a = answer();
    } catch {
      a = { ok: false, text: '계산하지 못했어요. 잠시 뒤 다시 시도해 주세요.' };
      isError = true;
    }
    log({ tool, ok: a.ok });
    return { content: [{ type: 'text' as const, text: a.text }], ...(isError && { isError }) };
  };

  server.registerTool(
    'find_station',
    {
      title: '역 이름 찾기',
      description:
        'Search Seoul metropolitan subway stations by Korean name, using SaEit(사잇). Returns matching station names, lines and station IDs. Use it to check a station name or to tell apart stations that share a name (for example 신촌 or 양평).',
      inputSchema: z.object({ query: z.string().trim().min(1).max(NAME_MAX).describe('Station name or part of it in Korean, e.g. 강남') }),
      annotations: { title: '역 이름 찾기', ...ANNOTATIONS },
    },
    ({ query }) => run('find_station', () => findStationAnswer(query)),
  );

  server.registerTool(
    'recommend_middle_station',
    {
      title: '중간역 추천',
      description:
        `Recommend up to ${RESULT_LIMIT} subway stations in the Seoul metropolitan area where ${MIN_PARTICIPANTS} to ${MAX_PARTICIPANTS} people can meet fairly, using SaEit(사잇). Ranks by the longest travel time among participants. Times are estimates based on standard timetables, not real-time arrivals. If a station name is ambiguous or unknown, the tool returns candidates: ask the user which one they mean instead of guessing.`,
      inputSchema: z.object({
        stations: z
          .array(z.string().trim().min(1).max(NAME_MAX))
          .min(MIN_PARTICIPANTS, `출발역은 ${MIN_PARTICIPANTS}개 이상 필요해요. 다른 사람의 출발역을 물어보세요.`)
          .max(MAX_PARTICIPANTS, `출발역은 ${MAX_PARTICIPANTS}개까지 넣을 수 있어요.`)
          .describe('Departure station of each person: Korean name, name with line such as 신촌(2호선), or station ID from find_station'),
        prefer_fewer_transfers: z.boolean().default(false).describe('Prefer fewer transfers when the longest travel time is the same'),
        include_all_stations: z.boolean().default(false).describe('Consider every station instead of transfer stations only'),
      }),
      annotations: { title: '중간역 추천', ...ANNOTATIONS },
    },
    ({ stations, prefer_fewer_transfers, include_all_stations }) =>
      run('recommend_middle_station', () => middleStationAnswer(stations, prefer_fewer_transfers, include_all_stations)),
  );

  server.registerTool(
    'compare_meeting_stations',
    {
      title: '약속 장소 비교',
      description:
        `Compare ${COMPARE_MIN} to ${COMPARE_MAX} meeting stations the user already has in mind, using SaEit(사잇). For each place, shows every person's estimated travel time and transfers, the longest and average time, the gap between people, and a fairness score. Use recommend_middle_station instead when the user has no candidate places. Times are estimates based on standard timetables, not real-time arrivals. If a station name is ambiguous or unknown, ask the user which one they mean instead of guessing.`,
      inputSchema: z.object({
        stations: z
          .array(z.string().trim().min(1).max(NAME_MAX))
          .min(MIN_PARTICIPANTS, `출발역은 ${MIN_PARTICIPANTS}개 이상 필요해요. 다른 사람의 출발역을 물어보세요.`)
          .max(MAX_PARTICIPANTS, `출발역은 ${MAX_PARTICIPANTS}개까지 넣을 수 있어요.`)
          .describe('Departure station of each person: Korean name, name with line such as 신촌(2호선), or station ID from find_station'),
        places: z
          .array(z.string().trim().min(1).max(NAME_MAX))
          .min(COMPARE_MIN, `비교할 약속 장소는 ${COMPARE_MIN}개 이상 필요해요.`)
          .max(COMPARE_MAX, `약속 장소는 ${COMPARE_MAX}개까지 비교할 수 있어요.`)
          .describe('Meeting stations to compare, in the same formats as stations'),
      }),
      annotations: { title: '약속 장소 비교', ...ANNOTATIONS },
    },
    ({ stations, places }) => run('compare_meeting_stations', () => compareStationsAnswer(stations, places)),
  );

  return server;
}
