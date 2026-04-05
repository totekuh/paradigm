export function relativeTime(isoStr: string): string {
  try {
    const dt = new Date(isoStr);
    const now = Date.now();
    const diff = (now - dt.getTime()) / 1000;

    if (diff < 60) return `${Math.floor(diff)}s ago`;
    if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
    return dt.toISOString().replace("T", " ").slice(0, 19) + " UTC";
  } catch {
    return isoStr;
  }
}

export function formatTime(isoStr: string): string {
  try {
    const dt = new Date(isoStr);
    return dt.toLocaleTimeString("en-US", { hour12: false });
  } catch {
    return isoStr;
  }
}

export function shortId(id: string): string {
  return id.slice(0, 8);
}

export function getAgentStatus(agent: { status?: string; last_seen: string; sleep?: number }): "alive" | "dead" | "killed" {
  if (agent.status === "killed") return "killed";
  try {
    const dt = new Date(agent.last_seen);
    const elapsed = (Date.now() - dt.getTime()) / 1000;
    const sleep = agent.sleep ?? 2;
    const threshold = Math.max(sleep * 3, 30);
    if (elapsed > threshold) return "dead";
  } catch {
    // fall through
  }
  return "alive";
}
