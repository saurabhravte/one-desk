import { cleanup, configure } from "@testing-library/react";
import { afterEach } from "vitest";

// findBy… / waitFor give a page 1 s to appear by default. Slower machines (a Windows
// laptop running every package at once) need longer for heavy pages such as History's
// chart, so wait up to 10 s. Passing tests are no slower; only failures take longer.
configure({ asyncUtilTimeout: 10_000 });

// jsdom has no matchMedia; react-hot-toast and next-themes read it.
if (!window.matchMedia) {
  window.matchMedia = (query: string): MediaQueryList => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  });
}

// jsdom has no layout: input-otp measures its container and checks password-manager
// badges with these. Inert stand-ins are enough for behaviour tests.
if (!("ResizeObserver" in globalThis)) {
  globalThis.ResizeObserver = class {
    observe() { }
    unobserve() { }
    disconnect() { }
  };
}
// cmdk (command palette) scrolls the selected item into view.
if (!Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = () => undefined;
}
if (!document.elementFromPoint) {
  document.elementFromPoint = () => null;
}

afterEach(() => {
  cleanup();
});