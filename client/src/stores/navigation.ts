import { create } from "zustand";

export type MainTab = "agents" | "listeners" | "payloads" | "chat" | "scripts";

interface NavigationState {
  activeMainTab: MainTab;
  setActiveMainTab: (tab: MainTab) => void;
}

export const useNavigationStore = create<NavigationState>((set) => ({
  activeMainTab: "agents",
  setActiveMainTab: (tab) => set({ activeMainTab: tab }),
}));
