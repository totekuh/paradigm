/** Tracks job IDs for downloads initiated by this operator's browser session. */
const pendingDownloads = new Set<string>();

export function addPendingDownload(jobId: string) {
  pendingDownloads.add(jobId);
}

export function consumePendingDownload(jobId: string): boolean {
  return pendingDownloads.delete(jobId);
}
