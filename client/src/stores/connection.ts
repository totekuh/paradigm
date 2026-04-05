import { create } from "zustand";

interface ConnectionState {
  serverUrl: string;
  connected: boolean;
  error: string | null;
  token: string | null;
  username: string | null;
  setConnected: (connected: boolean) => void;
  setError: (error: string | null) => void;
  setAuth: (token: string, username: string) => void;
  clearAuth: () => void;
}

export const useConnectionStore = create<ConnectionState>((set) => ({
  serverUrl: window.location.origin,
  connected: false,
  error: null,
  token: localStorage.getItem("paradigm_token"),
  username: localStorage.getItem("paradigm_username"),
  setConnected: (connected) => set({ connected, error: null }),
  setError: (error) => set({ error, connected: false }),
  setAuth: (token, username) => {
    localStorage.setItem("paradigm_token", token);
    localStorage.setItem("paradigm_username", username);
    set({ token, username });
  },
  clearAuth: () => {
    localStorage.removeItem("paradigm_token");
    localStorage.removeItem("paradigm_username");
    set({ token: null, username: null });
  },
}));
