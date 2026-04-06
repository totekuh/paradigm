import type { Job } from "../api/types";

const pending = new Map<string, { resolve: (job: Job) => void; reject: (err: Error) => void }>();

/** Optional poll function set via setJobPoller — used as fallback when WS events are missed. */
let pollJobFn: ((jobId: string) => Promise<Job>) | null = null;

/**
 * Register a function that can poll job status from the server.
 * Called once during app initialisation (e.g. when the socket connects).
 */
export function setJobPoller(fn: (jobId: string) => Promise<Job>): void {
  pollJobFn = fn;
}

/**
 * Try to resolve a pending job by polling the server.
 * Returns true if the job was resolved via poll.
 */
async function tryPollResolve(jobId: string): Promise<boolean> {
  if (!pollJobFn || !pending.has(jobId)) return false;
  try {
    const job = await pollJobFn(jobId);
    if ((job.status === "completed" || job.status === "failed") && pending.has(jobId)) {
      const entry = pending.get(jobId)!;
      pending.delete(jobId);
      entry.resolve(job);
      return true;
    }
  } catch { /* network error — ignore, will retry or timeout */ }
  return false;
}

/**
 * Returns a promise that resolves when the job with the given ID completes.
 * The job_done handler in useSocket calls resolveJob() to fulfill these promises.
 *
 * Before declaring a timeout, polls the server as a fallback — WebSocket events
 * can be lost during reconnects or long-running operations.
 */
export function waitForJob(jobId: string, timeout = 120000): Promise<Job> {
  return new Promise((resolve, reject) => {
    pending.set(jobId, { resolve, reject });

    // Poll every 20s as a safety net for missed WebSocket events.
    // First poll fires after 20s; stops automatically when resolved.
    const POLL_INTERVAL = 20000;
    const pollTimer = pollJobFn
      ? setInterval(() => { tryPollResolve(jobId); }, POLL_INTERVAL)
      : null;

    setTimeout(async () => {
      if (pollTimer) clearInterval(pollTimer);
      if (!pending.has(jobId)) return; // already resolved

      // One final poll attempt before declaring timeout
      if (await tryPollResolve(jobId)) return;

      if (pending.delete(jobId)) reject(new Error(`Job ${jobId} timed out`));
    }, timeout);
  });
}

/**
 * Called from the job_done socket handler. If any code is awaiting this job,
 * resolves the promise and returns true. Otherwise returns false.
 */
export function resolveJob(job: Job): boolean {
  const entry = pending.get(job.id);
  if (!entry) return false;
  pending.delete(job.id);
  entry.resolve(job);
  return true;
}

/**
 * Called when a job is cancelled. Rejects the pending promise so orchestration
 * code can handle the cancellation. Returns true if a waiter was found.
 */
export function rejectJob(jobId: string, reason?: string): boolean {
  const entry = pending.get(jobId);
  if (!entry) return false;
  pending.delete(jobId);
  entry.reject(new Error(reason || `Job ${jobId} cancelled`));
  return true;
}
