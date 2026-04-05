import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type { EventLogEntry, EventType } from "../api/types";
import { idbStorage } from "../lib/idbStorage";

const MAX_EVENTS = 1000;

let nextId = Date.now();

interface EventState {
  events: EventLogEntry[];
  addEvent: (type: EventType, message: string, data?: unknown) => void;
  clearEvents: () => void;
}

export const useEventStore = create<EventState>()(
  persist(
    (set) => ({
      events: [],
      addEvent: (type, message, data) =>
        set((state) => {
          const entry: EventLogEntry = {
            id: String(nextId++),
            type,
            message,
            timestamp: new Date().toISOString(),
            data,
          };
          const events = [...state.events, entry];
          if (events.length > MAX_EVENTS) {
            return { events: events.slice(-MAX_EVENTS) };
          }
          return { events };
        }),
      clearEvents: () => set({ events: [] }),
    }),
    {
      name: "paradigm-events",
      storage: createJSONStorage(() => idbStorage),
      partialize: (state) => ({ events: state.events }),
    },
  ),
);
