import type { Job } from "../api/types";

const pending = new Map<string, { resolve: (job: Job) => void; reject: (err: Error) => void }>();

/**
 * Returns a promise that resolves when the job with the given ID completes.
 * The job_done handler in useSocket calls resolveJob() to fulfill these promises.
 */
export function waitForJob(jobId: string, timeout = 120000): Promise<Job> {
  return new Promise((resolve, reject) => {
    pending.set(jobId, { resolve, reject });
    setTimeout(() => {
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
