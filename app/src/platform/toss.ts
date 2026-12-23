// 토스 앱 안(WebView)인지 판별하고 SDK 호출을 감싼다. SDK는 토스 밖에서 호출하면 throw하므로(설치된 3.9.0 dist 확인:
// window.ReactNativeWebView == null 이면 "apps-in-toss 웹뷰 환경이 아니에요") 같은 조건으로 판별해 브라우저 대체 동작을 쓴다.

export const APP_NAME = 'saeit'; // 콘솔 등록명 확정 전 기본 제안값(apps-in-toss.config.ts와 같게)

declare global {
  interface Window { ReactNativeWebView?: unknown }
}

export function isInToss(): boolean {
  return typeof window !== 'undefined' && window.ReactNativeWebView != null;
}

async function sdk() {
  return import('@apps-in-toss/web-framework');
}

/** 앱에 처음 들어온 스킴 URL(intoss://saeit/result?…). 토스 밖이면 null. */
export async function initialSchemeUrl(): Promise<string | null> {
  if (!isInToss()) return null;
  try {
    return (await sdk()).Environment.initialURL || null;
  } catch {
    return null;
  }
}

/** 공유 카드 그림(1200×600). 앱 번들 안 파일은 https 주소가 없어 공개 저장소에 있는 파일을 쓴다. */
export const OG_IMAGE_URL = 'https://raw.githubusercontent.com/Logic-Phantom/SaEit/main/assets/brand/og-share.png';

/** 토스 공유 링크. 그림 때문에 링크를 못 만들면 그림 없이 한 번 더 만든다(토스가 앱 그림을 대신 보여 준다). */
async function tossLink(path: string): Promise<string> {
  const { Share } = await sdk();
  try {
    return await Share.createLink({ path, ogImageUrl: OG_IMAGE_URL });
  } catch {
    return Share.createLink({ path });
  }
}

/** 결과 공유 링크. 토스: Share.createLink(intoss://), 브라우저: 현재 주소 기준 해시 링크. */
export async function createResultLink(query: string): Promise<string> {
  if (isInToss()) return tossLink(`intoss://${APP_NAME}/result?${query}`);
  return `${location.origin}${location.pathname}#/result?${query}`;
}

export async function shareMessage(message: string): Promise<'shared' | 'copied'> {
  if (isInToss()) {
    const { Share } = await sdk();
    await Share.sendMessage({ message });
    return 'shared';
  }
  if (navigator.share) {
    try {
      await navigator.share({ text: message });
      return 'shared';
    } catch {
      // 사용자가 취소했거나 미지원 → 복사로 대체
    }
  }
  await copyText(message);
  return 'copied';
}

export async function copyText(text: string): Promise<void> {
  if (isInToss()) {
    const { Clipboard } = await sdk();
    await Clipboard.setText(text);
    return;
  }
  await navigator.clipboard.writeText(text);
}

/** 핵심 지표용 이벤트. 이름만 보낸다(입력값·위치·사진 정보는 넣지 않음). */
export type AppEvent = 'result_view' | 'stations_submitted' | 'result_shared';

/** 토스 밖이거나 실패해도 앱 동작에 영향을 주지 않는다. */
export async function logEvent(name: AppEvent): Promise<void> {
  if (!isInToss()) return;
  try {
    const { Analytics } = await sdk();
    await Analytics.log({ log_name: name, log_type: 'event', params: {} });
  } catch {
    // 통계 실패는 사용자에게 알리지 않는다
  }
}

/** 화면 이벤트(home_screen, result_screen …). 2026-11-02 출시본의 이름과 같게 둔다. 경로의 첫 칸만 쓰고 쿼리는 보내지 않는다. */
export async function logScreen(pathname: string): Promise<void> {
  if (!isInToss()) return;
  try {
    const { Analytics } = await sdk();
    await Analytics.log({ log_name: screenName(pathname), log_type: 'screen', params: {} });
  } catch {
    // 통계 실패는 사용자에게 알리지 않는다
  }
}

export function screenName(pathname: string): string {
  return `${pathname.split('/')[1] || 'home'}_screen`;
}

/** 리뷰 요청 창(설치된 SDK 타입: Review.request, isSupported 확인 필요). 토스 밖·미지원 버전이면 false */
export async function reviewSupported(): Promise<boolean> {
  if (!isInToss()) return false;
  try {
    const { Review } = await sdk();
    return Review.request.isSupported();
  } catch {
    return false;
  }
}

export async function requestReview(): Promise<void> {
  const { Review } = await sdk();
  await Review.request();
}
