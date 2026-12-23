// 화면을 실제로 그려 버튼을 누르는 테스트 도구(jsdom). 테스트 파일 맨 위에 `// @vitest-environment jsdom`이 있어야 한다.
import { act, createElement, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

export async function mount(App: ComponentType): Promise<() => void> {
  const box = document.body.appendChild(document.createElement('div'));
  const root = createRoot(box);
  await act(async () => root.render(createElement(App)));
  return () => {
    act(() => root.unmount());
    box.remove();
  };
}

/** 조건이 맞을 때까지 화면을 계속 갱신하며 기다린다. */
export async function until<T>(find: () => T | null | undefined | false, what: string, ms = 3000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = find();
    if (v) return v;
    if (Date.now() > end) throw new Error(`'${what}'을(를) 기다리다 끝남. 화면: ${document.body.textContent?.slice(0, 300)}`);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
  }
}

export async function go(path: string): Promise<void> {
  await act(async () => {
    location.hash = `#${path}`;
    await new Promise((r) => setTimeout(r, 20));
  });
}

/** 글자나 aria-label이 name을 포함하는, 누를 수 있는 버튼을 누른다. */
export async function tap(name: string, nth = 0): Promise<void> {
  const b = await until(
    () => [...document.querySelectorAll('button')].filter((x) => !x.disabled && (x.textContent?.includes(name) || x.getAttribute('aria-label')?.includes(name)))[nth],
    `${name} 버튼`,
  );
  await act(async () => b.click());
}

export async function fill(selector: string, value: string): Promise<void> {
  const el = await until(() => document.querySelector<HTMLInputElement>(selector), selector);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
