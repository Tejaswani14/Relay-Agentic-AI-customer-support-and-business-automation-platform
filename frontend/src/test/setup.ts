import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

const DEFAULT_WIDTH = 640;
const DEFAULT_HEIGHT = 260;

const DEFAULT_TEST_RECT = {
  width: DEFAULT_WIDTH,
  height: DEFAULT_HEIGHT,
  top: 0,
  left: 0,
  bottom: DEFAULT_HEIGHT,
  right: DEFAULT_WIDTH,
  x: 0,
  y: 0,
  toJSON() {
    return {};
  },
} as DOMRect;

function isRechartsContainer(el: HTMLElement): boolean {
  return Boolean(
    el.classList?.contains("recharts-responsive-container") ||
      el.classList?.contains("recharts-wrapper")
  );
}

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class ResizeObserver {
    private callback: ResizeObserverCallback;

    constructor(callback: ResizeObserverCallback) {
      this.callback = callback;
    }

    observe(target: Element) {
      const entry = {
        target,
        contentRect: DEFAULT_TEST_RECT,
        borderBoxSize: [{ inlineSize: DEFAULT_WIDTH, blockSize: DEFAULT_HEIGHT }],
        contentBoxSize: [{ inlineSize: DEFAULT_WIDTH, blockSize: DEFAULT_HEIGHT }],
        devicePixelContentBoxSize: [{ inlineSize: DEFAULT_WIDTH, blockSize: DEFAULT_HEIGHT }],
      } as unknown as ResizeObserverEntry;
      this.callback([entry], this);
    }

    unobserve() {}
    disconnect() {}
  };
}

if (typeof HTMLElement !== "undefined") {
  const originalGetBoundingClientRect = HTMLElement.prototype.getBoundingClientRect;
  HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    if (isRechartsContainer(this)) {
      return DEFAULT_TEST_RECT;
    }
    return originalGetBoundingClientRect.call(this);
  };

  const origClientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
  const origClientHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight");
  const origOffsetWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth");
  const origOffsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight");

  Object.defineProperty(HTMLElement.prototype, "clientWidth", {
    configurable: true,
    get() {
      if (isRechartsContainer(this)) return DEFAULT_WIDTH;
      return origClientWidth?.get ? origClientWidth.get.call(this) : 0;
    },
  });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", {
    configurable: true,
    get() {
      if (isRechartsContainer(this)) return DEFAULT_HEIGHT;
      return origClientHeight?.get ? origClientHeight.get.call(this) : 0;
    },
  });
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
    configurable: true,
    get() {
      if (isRechartsContainer(this)) return DEFAULT_WIDTH;
      return origOffsetWidth?.get ? origOffsetWidth.get.call(this) : 0;
    },
  });
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get() {
      if (isRechartsContainer(this)) return DEFAULT_HEIGHT;
      return origOffsetHeight?.get ? origOffsetHeight.get.call(this) : 0;
    },
  });
}

afterEach(() => {
  cleanup();
});
