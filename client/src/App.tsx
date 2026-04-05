import React, { useState, useCallback } from "react";
import { useConnectionStore } from "./stores/connection";
import { useAgentStore } from "./stores/agents";
import { useListenerStore } from "./stores/listeners";
import { useSocket } from "./hooks/useSocket";
import { ParadigmClient } from "./api/client";
import { ConnectDialog } from "./components/dialogs/ConnectDialog";
import { MainLayout } from "./components/layout/MainLayout";

export default function App() {
  const { serverUrl, connected, token } = useConnectionStore();
  const { setAgents } = useAgentStore();
  const { setListeners } = useListenerStore();
  const [ready, setReady] = useState(false);

  // Connect Socket.IO when we have a URL and are connected
  useSocket(connected ? serverUrl : "");

  // Fetch initial state after connection
  const handleConnect = useCallback(async () => {
    try {
      // Read token fresh from store — the closure value may be stale
      // when called right after setAuth() in ConnectDialog
      const freshToken = useConnectionStore.getState().token;
      const client = new ParadigmClient(serverUrl, freshToken);
      const [agents, listeners] = await Promise.all([
        client.getAgents(),
        client.getListeners(),
      ]);
      setAgents(agents);
      setListeners(listeners);
      setReady(true);
    } catch {
      setReady(true); // Show main layout anyway, socket will populate
    }
  }, [serverUrl, setAgents, setListeners]);

  if (!connected || !ready) {
    return <ConnectDialog onConnect={handleConnect} />;
  }

  return <MainLayout />;
}
