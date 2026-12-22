// 결과 공유 실행: 결과 화면과 공유 화면이 함께 쓴다. 링크는 사용자가 누른 뒤에만 만든다(결과 화면).
import { useRef, useState } from 'react';
import { createResultLink, logEvent, shareMessage } from '../../platform/toss';
import { useApp } from '../../state/AppState';
import { maybeRequestReview } from '../../storage/review';

/** 공유 버튼 옆에 늘 함께 보여 주는 안내 */
export const SHARE_NOTICE = '링크에는 모두의 출발역과 닉네임이 담겨요. 링크를 받은 사람은 누구나 볼 수 있으니 믿을 수 있는 사람에게만 보내 주세요.';

export function useShareResult() {
  const { toast } = useApp();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);

  /** link를 이미 만들었으면 그대로 쓰고, 없으면 지금 만든다. */
  const share = async (query: string, message: (link: string) => string, link?: string) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      const how = await shareMessage(message(link ?? (await createResultLink(query))));
      if (how === 'copied') {
        toast('공유 문구를 복사했어요');
        return;
      }
      void logEvent('result_shared');
      void maybeRequestReview();
    } catch {
      toast('공유하지 못했어요. 링크 복사를 이용해 주세요.');
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  return { share, busy };
}
