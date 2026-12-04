// 리뷰 요청 빈도 제한: 사용자당 최대 3회, 직전 요청 후 7일. 핵심 행동을 끝낸 직후에만 부른다.
import { requestReview, reviewSupported } from '../platform/toss';
import { store, type KeyValueStore } from './kv';

export const REVIEW_KEY = 'review-request.v1';
export const REVIEW_MAX = 3;
export const REVIEW_GAP_MS = 7 * 24 * 60 * 60 * 1000;

interface ReviewState {
  count: number;
  lastAt: number;
}

export interface ReviewApi {
  supported: () => Promise<boolean>;
  request: () => Promise<void>;
}

const sdkApi: ReviewApi = { supported: reviewSupported, request: requestReview };
let busy = false;

function parse(raw: string | null): ReviewState {
  try {
    const p = JSON.parse(raw ?? '') as Partial<ReviewState>;
    if (Number.isInteger(p.count) && Number.isFinite(p.lastAt)) return { count: p.count!, lastAt: p.lastAt! };
  } catch {
    // 기록 없음·손상
  }
  return { count: 0, lastAt: 0 };
}

/** 요청을 보냈으면 true. 어떤 실패도 앱 흐름을 막지 않는다. */
export async function maybeRequestReview(kv: KeyValueStore = store, now = Date.now(), api: ReviewApi = sdkApi): Promise<boolean> {
  if (busy) return false;
  busy = true;
  try {
    if (!(await api.supported())) return false;
    const s = parse(await kv.get(REVIEW_KEY));
    if (s.count >= REVIEW_MAX || (s.count > 0 && now - s.lastAt < REVIEW_GAP_MS)) return false;
    const next = JSON.stringify({ count: s.count + 1, lastAt: now });
    // 먼저 기록한다. 기록이 안 남으면 제한을 지킬 수 없으므로 요청하지 않는다.
    await kv.set(REVIEW_KEY, next);
    if ((await kv.get(REVIEW_KEY)) !== next) return false;
    await api.request();
    return true;
  } catch (e) {
    console.warn('[review] 요청 실패', e instanceof Error ? e.name : 'unknown');
    return false;
  } finally {
    busy = false;
  }
}
