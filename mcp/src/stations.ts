// 역 이름 → 역 번호. 검색은 앱의 searchStations를 그대로 쓰고, 여기서는 "하나로 정해졌는지"만 판단한다.
import { graph } from '../../app/src/data/graph';
import { searchStations } from '../../app/src/features/station-search/search';

const { stations, lines } = graph.raw;
const lineName = new Map(lines.map((l) => [l.id, l.name]));
/** '신촌'이 '신촌(경의중앙선)'보다 먼저 잘리지 않도록 긴 이름부터 */
const lineNames = lines.map((l) => l.name).sort((a, b) => b.length - a.length);

const norm = (s: string) => s.normalize('NFC').replace(/\s+/g, '').replace(/역$/, '');

export type Resolved =
  | { kind: 'one'; idx: number }
  /** 같은 이름의 역이 여럿이거나, 정확히 맞는 이름은 없고 비슷한 이름만 있음 */
  | { kind: 'many' | 'similar'; idxs: number[] }
  | { kind: 'none' };

export function stationLabel(idx: number): string {
  const s = stations[idx];
  return `${s.name} [${s.lines.map((l) => lineName.get(l) ?? l).join('·')}] (ID ${s.id})`;
}

export function findStations(query: string, limit: number): number[] {
  return searchStations(stations, query.normalize('NFC'), limit);
}

const exact = (q: string) => findStations(q, stations.length).filter((i) => [stations[i].name, ...stations[i].aliases].some((n) => norm(n) === q));

/** 역 이름, 역 ID(S0074), 노선을 붙인 이름('신촌(2호선)', '2호선 신촌')을 받는다. 비슷한 이름으로 넘겨짚지 않는다. */
export function resolveStation(input: string): Resolved {
  const id = graph.stationById.get(input.trim().toUpperCase());
  if (id !== undefined) return { kind: 'one', idx: id };

  const q = norm(input);
  if (!q) return { kind: 'none' };
  let hits = exact(q);
  if (!hits.length) {
    const line = lineNames.find((n) => q.includes(n));
    const base = line && norm(q.replace(line, '').replace(/[()[\]]/g, ''));
    if (base) hits = exact(base).filter((i) => stations[i].lines.some((l) => lineName.get(l) === line));
  }
  if (hits.length === 1) return { kind: 'one', idx: hits[0] };
  if (hits.length > 1) return { kind: 'many', idxs: hits };
  const similar = findStations(q, 5);
  return similar.length ? { kind: 'similar', idxs: similar } : { kind: 'none' };
}
