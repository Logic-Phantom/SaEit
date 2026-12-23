// 테스트용 토스 SDK 흉내. 화면이 이벤트 여러 개를 한꺼번에 보내면 vi.mock의 함수 방식은 진짜 SDK를 섞어 돌려줘서 파일로 둔다.
import { vi } from 'vitest';

export const kv = new Map<string, string>();
export const Analytics = { log: vi.fn<(v: unknown) => Promise<void>>(async () => {}) };
export const Share = { createLink: vi.fn<(v: { path: string }) => Promise<string>>(async () => 'https://toss.test/x'), sendMessage: vi.fn<(v: unknown) => Promise<void>>(async () => {}) };
export const Clipboard = { setText: async () => {} };
export const Environment = { initialURL: '' };
export const Review = { request: Object.assign(async () => {}, { isSupported: () => false }) };
export const Storage = {
  getItem: async (k: string) => kv.get(k) ?? null,
  setItem: async (k: string, v: string) => void kv.set(k, v),
  removeItem: async (k: string) => void kv.delete(k),
};
