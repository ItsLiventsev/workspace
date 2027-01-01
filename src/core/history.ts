export interface HistoryState<T> {
  stack: T[];
  index: number;
}

export function createHistory<T>(initial: T): HistoryState<T> {
  return { stack: [initial], index: 0 };
}

export function pushHistory<T>(history: HistoryState<T>, snapshot: T, limit = 300): HistoryState<T> {
  const stack = history.stack.slice(0, history.index + 1);
  stack.push(snapshot);
  while (stack.length > limit) stack.shift();
  return { stack, index: stack.length - 1 };
}

export function canUndo<T>(h: HistoryState<T>): boolean {
  return h.index > 0;
}

export function canRedo<T>(h: HistoryState<T>): boolean {
  return h.index < h.stack.length - 1;
}

export function undo<T>(h: HistoryState<T>): HistoryState<T> {
  return h.index > 0 ? { ...h, index: h.index - 1 } : h;
}

export function redo<T>(h: HistoryState<T>): HistoryState<T> {
  return h.index < h.stack.length - 1 ? { ...h, index: h.index + 1 } : h;
}
