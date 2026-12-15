export interface SettingsPanel {
  readonly list: HTMLElement;
  readonly side: HTMLElement;
  readonly listening: boolean;
  key(event: KeyboardEvent): boolean;
  reset(): void;
  cancel(): void;
  shown?: () => void;
}

export interface PanelMoves {
  move(delta: number): void;
  sideways(delta: number): void;
  listen(): void;
  clear(): void;
}

export function panelKey(event: KeyboardEvent, panel: PanelMoves): boolean {
  const actions: Record<string, () => void> = {
    ArrowUp: () => {
      panel.move(-1);
    },
    ArrowDown: () => {
      panel.move(1);
    },
    ArrowLeft: () => {
      panel.sideways(-1);
    },
    ArrowRight: () => {
      panel.sideways(1);
    },
    Enter: () => {
      panel.listen();
    },
    Backspace: () => {
      panel.clear();
    },
    Delete: () => {
      panel.clear();
    },
  };
  const action = actions[event.key];
  if (!action) return false;
  action();
  return true;
}

export function nextFocus(
  views: readonly { node: HTMLElement }[],
  focus: number,
  delta: number,
): number {
  const count = views.length;
  const next = (focus + delta + count) % count;
  views[next]?.node.scrollIntoView({ block: "nearest" });
  return next;
}
