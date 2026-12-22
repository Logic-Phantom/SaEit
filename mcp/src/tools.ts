// 사잇 MCP 도구 2개. 계산(evaluate)·자료(graph.v1.json)·검색은 미니앱 코드를 그대로 불러 쓴다. 여기서 다시 계산하지 않는다.
import { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { graph, stationName } from '../../app/src/data/graph';
import { evaluate, MAX_PARTICIPANTS, MIN_PARTICIPANTS } from '../../app/src/engine';
import { minutes } from '../../app/src/lib/format';
import { findStations, resolveStation, stationLabel } from './stations';

/** 앱 결과 화면(RESULT_LIMIT)과 같은 개수. 테스트가 두 값이 같은지 확인한다 */
export const RESULT_LIMIT = 5;
const SEARCH_LIMIT = 10;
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

export function middleStationAnswer(names: string[], preferFewerTransfers: boolean, allStations: boolean): Answer {
  const starts: number[] = [];
  const problems: string[] = [];
  for (const name of names) {
    const r = resolveStation(name);
    if (r.kind === 'one') starts.push(r.idx);
    else if (r.kind === 'many') problems.push(`${quote(name)}: 이름이 같은 역이 여럿이에요. 어느 역인가요?\n${bullets(r.idxs)}`);
    else if (r.kind === 'similar') problems.push(`${quote(name)}: 정확히 맞는 역이 없어요. 혹시 이 중에 있나요?\n${bullets(r.idxs)}`);
    else problems.push(`${quote(name)}: 역을 찾지 못했어요.`);
  }
  if (problems.length) {
    return { ok: false, text: `**출발역을 먼저 확인해 주세요**\n\n${problems.join('\n\n')}\n\n임의로 고르지 말고 사용자에게 물어본 뒤, 역 ID나 '신촌(2호선)'처럼 노선을 붙인 이름으로 다시 불러 주세요.\n${graph.raw.note ?? ''}`.trim() };
  }

  const { results } = evaluate(graph, starts, { candidates: allStations ? 'all' : 'hubs', preferFewerTransfers, limit: RESULT_LIMIT });
  if (!results.length) return { ok: false, text: '모든 출발역에서 갈 수 있는 중간역을 찾지 못했어요.' };

  const list = results.map((c, i) => {
    const per = c.per.map((p, k) => `${stationName(starts[k])} ${minutes(p.sec)}분(환승 ${p.transfers}회)`).join(', ');
    return `${i + 1}. **${stationName(c.stationIdx)}** 가장 오래 걸리는 사람 약 ${minutes(c.maxSec)}분, 평균 약 ${minutes(c.avgSec)}분${c.estimated ? ' · 추정 포함' : ''}\n   - ${per}`;
  });
  return { ok: true, text: `**중간역 추천** (${allStations ? '모든 역' : '환승역'} 기준)\n\n${list.join('\n')}\n\n${NOTE}\n${SOURCE}` };
}

export function createSaeitMcpServer(log: (entry: CallLog) => void): McpServer {
  const server = new McpServer({ name: 'saeit', title: '사잇', version: '0.1.0' });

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

  return server;
}
