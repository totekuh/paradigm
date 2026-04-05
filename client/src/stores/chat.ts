import { create } from "zustand";
import type { ChatMessage } from "../api/types";

const MAX_MESSAGES = 500;

interface ChatState {
  messages: ChatMessage[];
  addMessage: (msg: ChatMessage) => void;
  setMessages: (msgs: ChatMessage[]) => void;
}

export const useChatStore = create<ChatState>((set) => ({
  messages: [],
  addMessage: (msg) =>
    set((state) => {
      const messages = [...state.messages, msg];
      if (messages.length > MAX_MESSAGES) {
        return { messages: messages.slice(-MAX_MESSAGES) };
      }
      return { messages };
    }),
  setMessages: (msgs) => set({ messages: msgs.slice(-MAX_MESSAGES) }),
}));
