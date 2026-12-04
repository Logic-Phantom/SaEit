import { minutes } from '../../lib/format';

export interface ResultMessageInput {
  starts: string[];
  station: string;
  avgSec: number;
  minSec: number;
  maxSec: number;
}

/** 공정성을 숫자로 보여 주는 한 줄. 소요시간은 표준 운행시간 기준 추정치라 '약'을 붙인다. */
export function fairnessLine(r: Pick<ResultMessageInput, 'avgSec' | 'minSec' | 'maxSec'>): string {
  return `평균 약 ${minutes(r.avgSec)}분 · 최대 약 ${minutes(r.maxSec)}분 · 차이 약 ${minutes(r.maxSec - r.minSec)}분`;
}

export function resultMessage(r: ResultMessageInput, link: string): string {
  return `사잇 - 우리 사이를 잇다\n${r.starts.join(', ')} → ${r.station}\n${fairnessLine(r)}\n\n${link}`;
}
