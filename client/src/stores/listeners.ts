import { create } from "zustand";
import type { Listener } from "../api/types";

interface ListenerState {
  listeners: Listener[];
  setListeners: (listeners: Listener[]) => void;
  addListener: (listener: Listener) => void;
  removeListener: (id: string) => void;
}

export const useListenerStore = create<ListenerState>((set) => ({
  listeners: [],
  setListeners: (listeners) => set({ listeners }),
  addListener: (listener) =>
    set((state) => {
      if (state.listeners.some((l) => l.id === listener.id)) {
        return {
          listeners: state.listeners.map((l) =>
            l.id === listener.id ? listener : l,
          ),
        };
      }
      return { listeners: [...state.listeners, listener] };
    }),
  removeListener: (id) =>
    set((state) => ({
      listeners: state.listeners.filter((l) => l.id !== id),
    })),
}));
