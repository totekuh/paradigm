import { create } from "zustand";

const MAX_HISTORY = 200;
const STORAGE_KEY = "paradigm_command_history";

function loadHistory(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

interface CommandState {
  history: string[];
  historyIndex: number;
  addToHistory: (cmd: string) => void;
  navigateUp: () => string;
  navigateDown: () => string;
  resetIndex: () => void;
}

export const useCommandStore = create<CommandState>((set, get) => ({
  history: loadHistory(),
  historyIndex: -1,
  addToHistory: (cmd) => {
    if (!cmd.trim()) return;
    set((state) => {
      const history = [cmd, ...state.history.filter((h) => h !== cmd)].slice(
        0,
        MAX_HISTORY,
      );
      localStorage.setItem(STORAGE_KEY, JSON.stringify(history));
      return { history, historyIndex: -1 };
    });
  },
  navigateUp: () => {
    const state = get();
    const newIndex = Math.min(state.historyIndex + 1, state.history.length - 1);
    set({ historyIndex: newIndex });
    return state.history[newIndex] || "";
  },
  navigateDown: () => {
    const state = get();
    const newIndex = Math.max(state.historyIndex - 1, -1);
    set({ historyIndex: newIndex });
    return newIndex === -1 ? "" : state.history[newIndex] || "";
  },
  resetIndex: () => set({ historyIndex: -1 }),
}));
