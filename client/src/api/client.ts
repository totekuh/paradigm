import type {
  Agent,
  Job,
  Listener,
  StagerInfo,
  ServerStatus,
  ListenerCreatePayload,
  LoginResponse,
  VerifyResponse,
  ChatMessage,
  PayloadTypesMap,
  SnafflerCheckResponse,
  SnafflerContentResponse,
} from "./types";

export class ParadigmClient {
  private baseUrl: string;
  private token: string | null;

  constructor(serverUrl: string, token?: string | null) {
    this.baseUrl = serverUrl.replace(/\/+$/, "");
    this.token = token ?? null;
  }

  private async request<T>(
    path: string,
    options?: RequestInit,
  ): Promise<T> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      ...(options?.headers as Record<string, string>),
    };
    if (this.token) {
      headers["Authorization"] = `Bearer ${this.token}`;
    }
    const res = await fetch(`${this.baseUrl}${path}`, {
      ...options,
      headers,
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`${res.status}: ${body}`);
    }
    if (res.status === 204) return undefined as T;
    return res.json();
  }

  // ── Auth ───────────────────────────────────────────────────────

  async login(username: string, password: string): Promise<LoginResponse> {
    // Login does not require an existing token
    const res = await fetch(`${this.baseUrl}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`${res.status}: ${body}`);
    }
    return res.json();
  }

  async verify(): Promise<VerifyResponse> {
    return this.request<VerifyResponse>("/auth/verify");
  }

  // ── Agents ──────────────────────────────────────────────────────

  async getAgents(): Promise<Agent[]> {
    return this.request<Agent[]>("/agents");
  }

  async getAgent(id: string): Promise<Agent> {
    return this.request<Agent>(`/agents/${id}`);
  }

  async deleteAgent(id: string): Promise<{ status: string; id: string }> {
    return this.request(`/agents/${id}`, { method: "DELETE" });
  }

  // ── Jobs ────────────────────────────────────────────────────────

  async enqueue(
    agentId: string,
    op: string,
  ): Promise<{ id: string; op: string; agent_id: string }> {
    return this.request("/jobs", {
      method: "POST",
      body: JSON.stringify({ agent_id: agentId, op }),
    });
  }

  async getJob(jobId: string): Promise<Job> {
    return this.request<Job>(`/jobs/${jobId}`);
  }

  async cancelJob(jobId: string): Promise<{ status: string; id: string }> {
    return this.request(`/jobs/${jobId}`, { method: "DELETE" });
  }

  // ── Status ──────────────────────────────────────────────────────

  async getStatus(): Promise<ServerStatus> {
    return this.request<ServerStatus>("/status");
  }

  async getInterfaces(): Promise<string[]> {
    return this.request<string[]>("/status/interfaces");
  }

  // ── Listeners ───────────────────────────────────────────────────

  async getListeners(): Promise<Listener[]> {
    return this.request<Listener[]>("/listeners");
  }

  async getListenerTypes(): Promise<string[]> {
    return this.request<string[]>("/listeners/types");
  }

  async createListener(payload: ListenerCreatePayload): Promise<Listener> {
    return this.request<Listener>("/listeners", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  async deleteListener(id: string): Promise<{ status: string; id: string }> {
    return this.request(`/listeners/${id}`, { method: "DELETE" });
  }

  // ── Scripts ─────────────────────────────────────────────────────

  async getScripts(): Promise<{ name: string; size: number }[]> {
    return this.request("/scripts");
  }

  async uploadScript(file: File): Promise<{ name: string; size: number }> {
    const form = new FormData();
    form.append("file", file);
    const headers: Record<string, string> = {};
    if (this.token) headers["Authorization"] = `Bearer ${this.token}`;
    const res = await fetch(`${this.baseUrl}/scripts`, {
      method: "POST",
      headers,
      body: form,
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`${res.status}: ${body}`);
    }
    return res.json();
  }

  async deleteScript(name: string): Promise<{ status: string; name: string }> {
    return this.request(`/scripts/${encodeURIComponent(name)}`, { method: "DELETE" });
  }

  // ── SAM dump ────────────────────────────────────────────────────

  async secretsdump(
    sam: string,
    system: string,
    security: string,
  ): Promise<{ output: string }> {
    return this.request("/secretsdump", {
      method: "POST",
      body: JSON.stringify({ sam, system, security }),
    });
  }

  async secretsdumpFromUploads(
    samFile: string,
    systemFile: string,
    securityFile: string,
  ): Promise<{ output: string }> {
    return this.request("/secretsdump", {
      method: "POST",
      body: JSON.stringify({ sam_file: samFile, system_file: systemFile, security_file: securityFile }),
    });
  }

  // ── LSASS dump ──────────────────────────────────────────────────

  async lsassdump(dump: string): Promise<Record<string, unknown>> {
    return this.request("/lsassdump", {
      method: "POST",
      body: JSON.stringify({ dump }),
    });
  }

  async lsassdumpFromUpload(dumpFile: string): Promise<Record<string, unknown>> {
    return this.request("/lsassdump", {
      method: "POST",
      body: JSON.stringify({ dump_file: dumpFile }),
    });
  }

  // ── NTDS dump ──────────────────────────────────────────────────

  async ntdsdump(ntdsFile: string, systemFile: string): Promise<{ output: string }> {
    return this.request("/ntdsdump", {
      method: "POST",
      body: JSON.stringify({ ntds_file: ntdsFile, system_file: systemFile }),
    });
  }

  // ── Snaffler ──────────────────────────────────────────────────────

  async snafflerCheck(
    entries: { path: string; size: number; mtime: number }[],
    options?: Record<string, unknown>,
    scanId?: string,
  ): Promise<SnafflerCheckResponse> {
    return this.request<SnafflerCheckResponse>("/snaffler/check", {
      method: "POST",
      body: JSON.stringify({ entries, options, scan_id: scanId }),
    });
  }

  async snafflerContent(
    files: { path: string; size: number; mtime: number; content_b64: string }[],
    options?: Record<string, unknown>,
    scanId?: string,
  ): Promise<SnafflerContentResponse> {
    return this.request<SnafflerContentResponse>("/snaffler/content", {
      method: "POST",
      body: JSON.stringify({ files, options, scan_id: scanId }),
    });
  }

  // ── Payloads ────────────────────────────────────────────────────

  async getPayloadTypes(): Promise<PayloadTypesMap> {
    return this.request<PayloadTypesMap>("/payloads/types");
  }

  // ── Privesc ───────────────────────────────────────────────────��─

  async getPrintSpooferScripts(): Promise<Record<string, string>> {
    return this.request<Record<string, string>>("/privesc/printspoofer");
  }

  getPrintSpooferExeUrl(name: string): string {
    return `${this.baseUrl}/privesc/printspoofer/exe/${encodeURIComponent(name)}`;
  }

  // ── Stager ──────────────────────────────────────────────────────

  async getStager(listenerId: string, type?: string): Promise<StagerInfo> {
    const q = type ? `?type=${encodeURIComponent(type)}` : "";
    return this.request<StagerInfo>(`/listeners/${listenerId}/stager${q}`);
  }

  getStagerRawUrl(listenerId: string, type: string = "shellcode"): string {
    const q = `?type=${encodeURIComponent(type)}`;
    return `${this.baseUrl}/listeners/${listenerId}/stager/raw${q}`;
  }

  // ── Chat ──────────────────────────────────────────────────────────

  async getChatMessages(): Promise<ChatMessage[]> {
    return this.request<ChatMessage[]>("/chat");
  }

  async sendChatMessage(message: string): Promise<ChatMessage> {
    return this.request<ChatMessage>("/chat", {
      method: "POST",
      body: JSON.stringify({ message }),
    });
  }

  // ── Resolution helpers ──────────────────────────────────────────

  resolveAgent(token: string, agents: Agent[]): string | null {
    if (/^\d+$/.test(token)) {
      const idx = parseInt(token, 10);
      if (idx >= 1 && idx <= agents.length) {
        return agents[idx - 1].id;
      }
    }
    for (const agent of agents) {
      if (agent.id === token || agent.id.startsWith(token)) {
        return agent.id;
      }
    }
    return null;
  }

  resolveListener(token: string, listeners: Listener[]): string | null {
    if (/^\d+$/.test(token)) {
      const idx = parseInt(token, 10);
      if (idx >= 1 && idx <= listeners.length) {
        return listeners[idx - 1].id;
      }
    }
    for (const lsnr of listeners) {
      if (lsnr.id === token || lsnr.id.startsWith(token)) {
        return lsnr.id;
      }
    }
    return null;
  }
}
