export interface Agent {
  id: string;
  hostname: string;
  username: string;
  domain: string;
  pid: number;
  arch: string;
  proc: string;
  os: string;
  sleep: number;
  ip: string;
  first_seen: string;
  last_seen: string;
  cwd: string;
  status?: "alive" | "dead" | "killed";
  listener_id?: string;
}

export interface Job {
  id: string;
  op: string;
  agent_id: string;
  status: "pending" | "dispatched" | "completed" | "failed" | "cancelled";
  created_at: string;
  dispatched_at: string | null;
  completed_at: string | null;
  ok?: boolean;
  result?: string;
  cwd?: string;
}

export interface Listener {
  id: string;
  name: string;
  type?: string;
  bind_host: string;
  bind_port: number;
  callback_host: string;
  callback_port: number;
  tls: boolean;
  tls_thumbprint?: string | null;
  pipe_name?: string;
  alive: boolean;
  url: string;
}

export interface StagerInfo {
  listener: Listener;
  url?: string;
  pipe_path?: string;
  tls_prefix?: string;
  download_cradle?: string;
  invoke_webrequest?: string;
  encoded_command?: string;
  start_process?: string;
  wmi_create?: string;
  schtasks?: string;
  // Full shellcode (donut-wrapped C agent, ~74KB — standalone, no staging needed)
  shellcode_base64?: string;
  shellcode_hex?: string;
  shellcode_c_array?: string;
  shellcode_python?: string;
  shellcode_powershell?: string;
  shellcode_csharp?: string;
  shellcode_size?: number;
  shellcode_arch?: string;
  // ASM stager (~2.5KB — tiny, downloads full agent from listener at runtime)
  stager_base64?: string;
  stager_hex?: string;
  stager_c_array?: string;
  stager_python?: string;
  stager_powershell?: string;
  stager_csharp?: string;
  stager_size?: number;
  // Native Linux agent (ELF binary deployment one-liners)
  elf_size?: number;
  wget_execute?: string;
  curl_execute?: string;
  curl_memfd?: string;
  python_execute?: string;
  nohup_background?: string;
}

export interface ServerStatus {
  version?: string;
  agents: number;
  queue: number;
  jobs_total: number;
  pending: number;
  dispatched: number;
  completed: number;
  failed: number;
  cancelled: number;
  listeners: number;
}

export interface LoginResponse {
  token: string;
  username: string;
}

export interface VerifyResponse {
  valid: boolean;
  username?: string;
}

export interface ChatMessage {
  id: string;
  username: string;
  message: string;
  timestamp: string;
}

export interface PayloadType {
  name: string;
  label: string;
  platform: string;
  description: string;
}

export type PayloadTypesMap = Record<string, PayloadType[]>;

export interface SnafflerFinding {
  path: string;
  triage: string;
  triage_level: number;
  rule_name: string;
  match: string;
  context: string;
  size: number;
}

export interface SnafflerNeedsContent {
  path: string;
  size: number;
  mtime: number;
}

export interface SnafflerCheckResponse {
  matched: SnafflerFinding[];
  needs_content: SnafflerNeedsContent[];
}

export interface SnafflerContentResponse {
  matched: SnafflerFinding[];
}

export interface ListenerCreatePayload {
  bind_port: number;
  callback_host: string;
  type?: string;
  bind_host?: string;
  callback_port?: number;
  tls?: boolean;
  name?: string;
  pipe_name?: string;
}

export type EventType =
  | "agent_new"
  | "agent_removed"
  | "agent_checkin"
  | "job_queued"
  | "job_done"
  | "job_output"
  | "help"
  | "listener_new"
  | "listener_removed"
  | "connected"
  | "disconnected"
  | "error"
  | "job_cancelled";

export interface EventLogEntry {
  id: string;
  type: EventType;
  message: string;
  timestamp: string;
  data?: unknown;
}
