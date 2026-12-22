// 내 출발역 기억: 이 기기에만 저장하고 서버로 보내지 않는다. 끄면 저장한 역도 함께 지운다.
import type { KeyValueStore } from './kv';

const KEY = 'saeit.myStation.v1';

export interface MyStation {
  /** 기억하기 사용 여부(기본 켬) */
  on: boolean;
  id: string | null;
}

const DEFAULT: MyStation = { on: true, id: null };

/** 저장값을 믿지 않는다: 형식이 다르거나 지금 노선도에 없는 역이면 역을 비운다. */
export async function loadMyStation(s: KeyValueStore, validIds: { has(id: string): boolean }): Promise<MyStation> {
  try {
    const v = JSON.parse((await s.get(KEY)) ?? '') as Partial<MyStation> | null;
    if (typeof v?.on !== 'boolean') return DEFAULT;
    return { on: v.on, id: v.on && typeof v.id === 'string' && validIds.has(v.id) ? v.id : null };
  } catch {
    return DEFAULT;
  }
}

export async function saveMyStation(s: KeyValueStore, v: MyStation): Promise<MyStation> {
  const next: MyStation = v.on ? v : { on: false, id: null };
  await s.set(KEY, JSON.stringify(next));
  return next;
}
