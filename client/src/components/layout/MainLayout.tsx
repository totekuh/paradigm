import React, { useState, useEffect, useCallback } from "react";
import { TitleBar } from "./TitleBar";
import { DragDivider } from "./DragDivider";
import { ToastContainer } from "./ToastContainer";
import { AgentsPanel } from "../panels/AgentsPanel";
import { ListenersPanel } from "../panels/ListenersPanel";
import { PayloadsPanel } from "../panels/PayloadsPanel";
import { ChatPanel } from "../panels/ChatPanel";
import { ScriptsPanel } from "../panels/ScriptsPanel";
import { EventLog } from "../panels/EventLog";
import { CommandInput } from "../command/CommandInput";
import { KeyboardShortcuts } from "../dialogs/KeyboardShortcuts";
import { useAgentStore } from "../../stores/agents";
import { useListenerStore } from "../../stores/listeners";
import { useChatStore } from "../../stores/chat";
import { useNavigationStore, type MainTab } from "../../stores/navigation";
import { Monitor, Radio, Crosshair, MessageSquare, Code } from "lucide-react";

export function MainLayout() {
  const [splitFraction, setSplitFraction] = useState(0.4);
  const { activeMainTab, setActiveMainTab } = useNavigationStore();
  const [showShortcuts, setShowShortcuts] = useState(false);
  const agentCount = useAgentStore((s) => s.agents.length);
  const listenerCount = useListenerStore((s) => s.listeners.length);
  const chatCount = useChatStore((s) => s.messages.length);

  // Global keyboard shortcuts
  const handleGlobalKeys = useCallback((e: KeyboardEvent) => {
    const target = e.target as HTMLElement;
    const isInput = target.tagName === "INPUT" || target.tagName === "TEXTAREA";

    if (!isInput) {
      if (e.key === "?") {
        e.preventDefault();
        setShowShortcuts((v) => !v);
      }
      if (e.key === "1") {
        e.preventDefault();
        setActiveMainTab("agents");
      }
      if (e.key === "2") {
        e.preventDefault();
        setActiveMainTab("listeners");
      }
      if (e.key === "3") {
        e.preventDefault();
        setActiveMainTab("payloads");
      }
      if (e.key === "4") {
        e.preventDefault();
        setActiveMainTab("chat");
      }
      if (e.key === "5") {
        e.preventDefault();
        setActiveMainTab("scripts");
      }
    }
  }, [setActiveMainTab]);

  useEffect(() => {
    window.addEventListener("keydown", handleGlobalKeys);
    return () => window.removeEventListener("keydown", handleGlobalKeys);
  }, [handleGlobalKeys]);

  return (
    <div className="flex flex-col h-screen noise-bg crt-scanlines vignette grid-bg" style={{ backgroundColor: "var(--bg-primary)" }}>
      <TitleBar />

      {/* Glow accent line */}
      <div className="glow-line shrink-0" />

      {/* Tabbed top panel */}
      <div
        className="flex flex-col min-h-0"
        style={{ height: `${splitFraction * 100}%` }}
      >
        {/* Tab bar */}
        <div
          className="flex items-center shrink-0 px-3 gap-4"
          style={{ borderBottom: "1px solid var(--border)", backgroundColor: "var(--bg-surface)", paddingTop: 4, paddingBottom: 4 }}
        >
          <TabButton
            active={activeMainTab === "agents"}
            onClick={() => setActiveMainTab("agents")}
            icon={<Monitor size={11} />}
            label="Agents"
            count={agentCount}
          />
          <TabButton
            active={activeMainTab === "listeners"}
            onClick={() => setActiveMainTab("listeners")}
            icon={<Radio size={11} />}
            label="Listeners"
            count={listenerCount}
          />
          <TabButton
            active={activeMainTab === "payloads"}
            onClick={() => setActiveMainTab("payloads")}
            icon={<Crosshair size={11} />}
            label="Payloads"
            count={0}
          />
          <TabButton
            active={activeMainTab === "chat"}
            onClick={() => setActiveMainTab("chat")}
            icon={<MessageSquare size={11} />}
            label="Chat"
            count={chatCount}
          />
          <TabButton
            active={activeMainTab === "scripts"}
            onClick={() => setActiveMainTab("scripts")}
            icon={<Code size={11} />}
            label="Scripts"
            count={0}
          />
        </div>

        {/* Tab content */}
        <div className="flex-1 min-h-0">
          {activeMainTab === "agents" ? (
            <AgentsPanel />
          ) : activeMainTab === "listeners" ? (
            <ListenersPanel />
          ) : activeMainTab === "payloads" ? (
            <PayloadsPanel />
          ) : activeMainTab === "scripts" ? (
            <ScriptsPanel />
          ) : (
            <ChatPanel />
          )}
        </div>
      </div>

      {/* Draggable divider */}
      <DragDivider onResize={setSplitFraction} />

      {/* Bottom: EventLog (full width) */}
      <div className="flex-1 min-h-0">
        <EventLog />
      </div>

      {/* Command input bar */}
      <CommandInput />

      {/* Toast notifications */}
      <ToastContainer />

      {/* Keyboard shortcuts overlay */}
      {showShortcuts && <KeyboardShortcuts onClose={() => setShowShortcuts(false)} />}
    </div>
  );
}

function TabButton({ active, onClick, icon, label, count }: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  count: number;
}) {
  return (
    <button
      className={`flex items-center gap-1.5 px-8 py-7 text-[11px] font-semibold font-mono tracking-wider uppercase border-b-2 transition-all duration-150${active ? " tab-glow-active" : ""}`}
      style={{
        color: active ? "var(--accent)" : "var(--text-muted)",
        borderColor: active ? "var(--accent)" : "transparent",
        textShadow: active ? "0 0 8px var(--accent-glow)" : undefined,
      }}
      onClick={onClick}
    >
      {icon}
      {label}
      {count > 0 && (
        <span
          className="text-[10px] font-mono font-bold tabular-nums badge-pop"
          style={{
            color: active ? "var(--accent)" : "var(--text-muted)",
            opacity: active ? 0.8 : 0.5,
          }}
        >
          {count}
        </span>
      )}
    </button>
  );
}
