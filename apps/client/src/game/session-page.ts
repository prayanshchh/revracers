import { paintKeyHints } from "./controls-panel.ts";

const roots = [
  "[data-testid=hud]",
  "[data-radio-root]",
  "[data-menu=root]",
  "[data-replay-root]",
  "[data-photo-root]",
  "[data-reel-root]",
  "[data-finish-root]",
  "[data-podium-root]",
  "[data-results=root]",
  "[data-garage=root]",
  "[data-grid=root]",
  "[data-ready=root]",
];

export function rememberPage(): () => void {
  const pages = roots.map((selector) => {
    const node = document.querySelector(selector);
    if (!node) throw new Error(`drive page markup is missing ${selector}`);
    return { selector, blank: node.cloneNode(true) };
  });
  return () => {
    for (const { selector, blank } of pages)
      document.querySelector(selector)?.replaceWith(blank.cloneNode(true));
    paintKeyHints(document);
  };
}
