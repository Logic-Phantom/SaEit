// 사잇 MCP 서버 진입점(Cloudflare Workers). 로그인·저장소 없이 요청마다 새로 처리한다.
import { createMcpHandler } from '@modelcontextprotocol/server';
import { createSaeitMcpServer, middleStationAnswer } from './tools';

export interface Env {
  LIMITER: { limit(options: { key: string }): Promise<{ success: boolean }> };
}

/** 역 이름 6개면 1KB도 안 된다. Workers 진입 파일은 함수·처리기만 내보낼 수 있어 export하지 않는다 */
const MAX_BODY_BYTES = 16 * 1024;

const mcp = createMcpHandler(() => createSaeitMcpServer((entry) => console.log(JSON.stringify(entry))), {
  maxRequestBodySize: MAX_BODY_BYTES,
});

const plain = (status: number, text: string, headers: Record<string, string> = {}) =>
  new Response(text, { status, headers: { 'content-type': 'text/plain; charset=utf-8', ...headers } });

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (new URL(request.url).pathname !== '/mcp') return plain(404, 'Not found');
    if (request.method !== 'POST') return plain(405, 'Method not allowed', { allow: 'POST' });
    const { success } = await env.LIMITER.limit({ key: 'all' });
    if (!success) return plain(429, '요청이 많아요. 1분 뒤 다시 시도해 주세요.', { 'retry-after': '60' });
    return mcp.fetch(request);
  },
};

// 무료 요금제는 요청마다 CPU 10ms지만 시작 단계는 따로 1초를 준다. 첫 요청이 느리지 않도록 가장 무거운 계산을 시작할 때 미리 돌린다.
createSaeitMcpServer(() => {});
for (let i = 0; i < 5; i++) middleStationAnswer(['강남', '노원', '사당', '잠실', '수원', '인천'], false, true);
