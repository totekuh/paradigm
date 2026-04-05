import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { ParadigmClient } from "../api/client";
import { getSocket, disconnectSocket } from "../api/socket";
import type { Agent, Listener } from "../api/types";

declare const global: Record<string, unknown>;

const AGENTS: Agent[] = [
  {
    id: "aaaa-1111-2222-3333",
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
  },
  {
    id: "bbbb-4444-5555-6666",
    hostname: "WEB01",
    username: "svc",
    pid: 5678,
    ip: "10.0.0.10",
    first_seen: "",
    last_seen: "",
    cwd: "",
    domain: "CORP",
    arch: "x64",
    proc: "powershell",
    sleep: 2,
    os: "windows",
  },
];

const LISTENERS: Listener[] = [
  {
    id: "cccc-7777-8888-9999",
    name: "https-443",
    bind_host: "0.0.0.0",
    bind_port: 443,
    callback_host: "10.0.0.1",
    callback_port: 443,
    tls: true,
    alive: true,
    url: "https://0.0.0.0:443",
  },
];

describe("ParadigmClient resolution helpers", () => {
  const client = new ParadigmClient("http://localhost:5000");

  it("resolves agent by index", () => {
    expect(client.resolveAgent("1", AGENTS)).toBe("aaaa-1111-2222-3333");
    expect(client.resolveAgent("2", AGENTS)).toBe("bbbb-4444-5555-6666");
  });

  it("resolves agent by UUID prefix", () => {
    expect(client.resolveAgent("aaaa-111", AGENTS)).toBe("aaaa-1111-2222-3333");
  });

  it("returns null for unresolvable agent", () => {
    expect(client.resolveAgent("99", AGENTS)).toBeNull();
    expect(client.resolveAgent("nonexistent", AGENTS)).toBeNull();
  });

  it("resolves listener by index", () => {
    expect(client.resolveListener("1", LISTENERS)).toBe("cccc-7777-8888-9999");
  });

  it("resolves listener by UUID prefix", () => {
    expect(client.resolveListener("cccc-777", LISTENERS)).toBe("cccc-7777-8888-9999");
  });

  it("returns null for unresolvable listener", () => {
    expect(client.resolveListener("99", LISTENERS)).toBeNull();
    expect(client.resolveListener("nonexistent", LISTENERS)).toBeNull();
  });

  it("digit out of range falls through to UUID prefix", () => {
    const agents: Agent[] = [
      {
        id: "12345678-abcd-0000-0000-000000000000",
        hostname: "H",
        username: "U",
        pid: 1,
        ip: "127.0.0.1",
        first_seen: "",
        last_seen: "",
        cwd: "",
        domain: "CORP",
        arch: "x64",
        proc: "powershell",
        sleep: 2,
        os: "windows",
      },
    ];
    // "12345678" is all digits, int=12345678, way out of index range
    // but should match as UUID prefix
    expect(client.resolveAgent("12345678", agents)).toBe("12345678-abcd-0000-0000-000000000000");
  });
});

describe("ParadigmClient.cancelJob", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    global.fetch = vi.fn();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("sends DELETE to /jobs/:id", async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ status: "cancelled", id: "job-123" }),
    });

    const client = new ParadigmClient("http://localhost:5000", "test-token");
    const result = await client.cancelJob("job-123");

    expect(result).toEqual({ status: "cancelled", id: "job-123" });
    expect(global.fetch).toHaveBeenCalledWith(
      "http://localhost:5000/jobs/job-123",
      expect.objectContaining({ method: "DELETE" }),
    );
  });

  it("throws on 404", async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: false,
      status: 404,
      text: async () => "Not found",
    });

    const client = new ParadigmClient("http://localhost:5000", "test-token");
    await expect(client.cancelJob("nonexistent")).rejects.toThrow("404");
  });

  it("throws on 409 (not pending)", async () => {
    (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok: false,
      status: 409,
      text: async () => "Job is not pending",
    });

    const client = new ParadigmClient("http://localhost:5000", "test-token");
    await expect(client.cancelJob("dispatched-job")).rejects.toThrow("409");
  });
});

// ── Bug C1 fix dependency: getSocket returns null when not connected ─

describe("getSocket", () => {
  beforeEach(() => {
    // Ensure clean state — disconnect any lingering socket
    disconnectSocket();
  });

  it("returns null when no socket has been created", () => {
    expect(getSocket()).toBeNull();
  });

  it("returns null after disconnectSocket is called", () => {
    // Even if a socket was previously created and then disconnected
    disconnectSocket();
    expect(getSocket()).toBeNull();
  });
});
