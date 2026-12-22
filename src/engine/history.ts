/** Undo history over whole documents. Changes with the same `gesture` (one drag, one typing burst) are one step. */
export type History<T> = { past: readonly T[]; present: T; future: readonly T[]; gesture: string | null };
export type HistoryAction<T> = { type: "change"; next: (doc: T) => T; gesture?: string } | { type: "undo" } | { type: "redo" } | { type: "reset"; doc: T };

const LIMIT = 200;
export const initHistory = <T,>(doc: T): History<T> => ({ past: [], present: doc, future: [], gesture: null });

export function historyReducer<T>(state: History<T>, action: HistoryAction<T>): History<T> {
  switch (action.type) {
    case "change": {
      const next = action.next(state.present);
      if (next === state.present) return state;
      const gesture = action.gesture ?? null;
      const past = gesture && gesture === state.gesture ? state.past : [...state.past, state.present].slice(-LIMIT);
      return { past, present: next, future: [], gesture };
    }
    case "undo": {
      const previous = state.past[state.past.length - 1];
      if (previous === undefined) return state;
      return { past: state.past.slice(0, -1), present: previous, future: [state.present, ...state.future], gesture: null };
    }
    case "redo": {
      const next = state.future[0];
      if (next === undefined) return state;
      return { past: [...state.past, state.present], present: next, future: state.future.slice(1), gesture: null };
    }
    case "reset":
      return initHistory(action.doc);
  }
}
