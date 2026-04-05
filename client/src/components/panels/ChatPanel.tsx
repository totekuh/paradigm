import React, { useRef, useEffect, useState, useCallback } from "react";
import { useChatStore } from "../../stores/chat";
import { useConnectionStore } from "../../stores/connection";
import { ParadigmClient } from "../../api/client";
import { formatTime } from "../../lib/utils";
import { Send } from "lucide-react";

// Deterministic color per username
const USERNAME_COLORS = [
  "var(--accent)",
  "var(--success)",
  "var(--warning)",
  "#c084fc",  // purple
  "#f472b6",  // pink
  "#fb923c",  // orange
  "#38bdf8",  // sky
  "#a3e635",  // lime
];

function usernameColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = ((hash << 5) - hash + name.charCodeAt(i)) | 0;
  }
  return USERNAME_COLORS[Math.abs(hash) % USERNAME_COLORS.length];
}

export function ChatPanel() {
  const { messages, setMessages } = useChatStore();
  const { serverUrl, token, username: currentUser } = useConnectionStore();
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const loadedRef = useRef(false);

  // Fetch backlog on mount
  useEffect(() => {
    if (loadedRef.current) return;
    loadedRef.current = true;
    const client = new ParadigmClient(serverUrl, token);
    client.getChatMessages().then(setMessages).catch(() => {});
  }, [serverUrl, token, setMessages]);

  // Auto-scroll on new messages
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // Focus input on mount
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const handleSend = useCallback(async () => {
    const msg = input.trim();
    if (!msg || sending) return;
    setInput("");
    setSending(true);
    try {
      const client = new ParadigmClient(serverUrl, token);
      await client.sendChatMessage(msg);
    } catch {
      // Message will appear via Socket.IO if successful
    } finally {
      setSending(false);
      inputRef.current?.focus();
    }
  }, [input, sending, serverUrl, token]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        handleSend();
      }
    },
    [handleSend],
  );

  return (
    <div className="flex flex-col min-h-0 h-full" style={{ backgroundColor: "var(--bg-primary)" }}>
      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 py-2 font-mono">
        {messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 gap-3">
            <span className="text-xs font-mono text-shimmer tracking-wider">
              NO MESSAGES YET
            </span>
          </div>
        ) : (
          messages.map((msg) => {
            const isMe = msg.username === currentUser;
            return (
              <div
                key={msg.id}
                className="text-xs py-0.5 flex gap-2 leading-relaxed event-row"
                style={{
                  borderLeft: isMe
                    ? "2px solid var(--accent)"
                    : "2px solid transparent",
                  paddingLeft: "8px",
                }}
              >
                <span
                  className="text-[11px] shrink-0 font-mono"
                  style={{ color: "var(--text-muted)" }}
                >
                  {formatTime(msg.timestamp)}
                </span>
                <span
                  className="shrink-0 font-semibold"
                  style={{ color: usernameColor(msg.username) }}
                >
                  {msg.username}
                </span>
                <span style={{ color: "var(--text-secondary)" }}>
                  {msg.message}
                </span>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* Input bar */}
      <div
        className="flex items-center gap-2 px-4 py-2 shrink-0 border-t"
        style={{
          borderColor: "var(--border)",
          backgroundColor: "var(--bg-surface)",
        }}
      >
        <span
          className="text-[11px] font-mono font-semibold shrink-0"
          style={{ color: "var(--accent)" }}
        >
          {currentUser ?? "operator"}
        </span>
        <input
          ref={inputRef}
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Type a message..."
          className="flex-1 bg-transparent text-xs font-mono outline-none"
          style={{ color: "var(--text-primary)" }}
          maxLength={2000}
        />
        <button
          className="p-1 rounded btn-ghost"
          onClick={handleSend}
          disabled={sending || !input.trim()}
          title="Send (Enter)"
        >
          <Send
            size={12}
            style={{
              color: input.trim() ? "var(--accent)" : "var(--text-muted)",
            }}
          />
        </button>
      </div>
    </div>
  );
}
