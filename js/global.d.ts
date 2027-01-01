export {};

declare global {
  interface Window {
    _toastTimer?: ReturnType<typeof setTimeout>;
    isDictLoading?: boolean;
    dictLoaded?: boolean;
    dictDebug?: Record<string, (...args: any[]) => any>;
    loadDict?: () => Promise<void>;
    toInfo?: (char: string) => any;
    queryDict?: (...args: any[]) => any;
    handleClearBtnVisibility?: () => void;
    triggerResultAnimation?: (isIncremental?: boolean) => void;
    stopAllRhymeAnimations?: () => void;
    startMainAnimations?: () => void;
    dbManager?: any;
  }

  interface Error {
    status?: number;
    retryable?: boolean;
  }

  // 兼容旧版 DOM 取值写法（getElementById/querySelectorAll 结果直接取 value/checked/dataset 等）。
  // 后续逐步收敛为具体元素类型后移除。
  interface EventTarget {
    value: any;
    checked: any;
    dataset: DOMStringMap;
    disabled: boolean;
    closest(selector: string): any;
  }

  interface HTMLElement {
    disabled: boolean;
    placeholder: string;
    href: string;
  }

  interface Element {
    value: any;
    checked: any;
    style: CSSStyleDeclaration;
    dataset: DOMStringMap;
    title: string;
    content: string;
    click(): void;
  }
}
