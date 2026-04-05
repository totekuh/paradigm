import { create } from "zustand";

export interface Toast {
  id: string;
  message: string;
  type: "success" | "error" | "info";
  exiting?: boolean;
}

let nextId = 0;

const DURATION: Record<Toast["type"], number> = {
  success: 4000,
  info: 4000,
  error: 6000,
};

interface ToastState {
  toasts: Toast[];
  addToast: (message: string, type?: Toast["type"], duration?: number) => void;
  removeToast: (id: string) => void;
}

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],
  addToast: (message, type = "info", duration?: number) => {
    const id = String(nextId++);
    set((state) => ({ toasts: [...state.toasts, { id, message, type }] }));
    const ms = duration ?? DURATION[type];
    // Start exit animation before removal
    setTimeout(() => {
      set((state) => ({
        toasts: state.toasts.map((t) => t.id === id ? { ...t, exiting: true } : t),
      }));
    }, ms);
    setTimeout(() => {
      set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
    }, ms + 300);
  },
  removeToast: (id) =>
    set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
}));
