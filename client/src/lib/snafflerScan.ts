import { ParadigmClient } from "../api/client";
import { useActionTabStore, buildSnafflerListCommand, buildSnafflerReadCommand, parseSnafflerFileList, snafflerTabId, type SnafflerFindingEntry } from "../stores/actionTabs";
import { useEventStore } from "../stores/events";
import { useToastStore } from "../stores/toast";
import { waitForJob, rejectJob } from "./jobWaiter";
import type { SnafflerFinding } from "../api/types";

const BATCH_SIZE = 50;
// Stay well under Flask's 16 MB MAX_CONTENT_LENGTH (base64 + JSON overhead)
const MAX_CONTENT_POST_BYTES = 14 * 1024 * 1024;

// Track active scans so they can be cancelled (keyed by scanId)
const activeScans = new Map<string, { cancelled: boolean; currentJobId: string | null }>();

let scanCounter = 0;

export function generateScanId(agentId: string): string {
  return `${agentId}:${Date.now()}:${++scanCounter}`;
}

export function cancelSnafflerScan(scanId: string, client?: ParadigmClient): void {
  const scan = activeScans.get(scanId);
  if (!scan) return;
  scan.cancelled = true;
  if (scan.currentJobId) {
    rejectJob(scan.currentJobId, "Job cancelled");
    if (client) {
      client.cancelJob(scan.currentJobId).catch(() => {});
    }
  }
}

export interface SnafflerScanConfig {
  rootPath: string;
  maxDepth: number | null;
  minInterest?: number;
  maxReadBytes?: number;
  exclusions?: string[];
}

function findingToEntry(f: SnafflerFinding): SnafflerFindingEntry {
  return {
    path: f.path,
    triage: f.triage,
    triageLevel: f.triage_level,
    ruleName: f.rule_name,
    match: f.match,
    context: f.context,
    size: f.size,
  };
}

export async function runSnafflerScan(
  agentId: string,
  agentLabel: string,
  config: SnafflerScanConfig,
  serverUrl: string,
  token: string | null,
  scanId?: string,
): Promise<void> {
  const id = scanId || generateScanId(agentId);

  const { addSnafflerResult } = useActionTabStore.getState();
  const { addEvent } = useEventStore.getState();
  const { addToast } = useToastStore.getState();
  const client = new ParadigmClient(serverUrl, token);

  const options: Record<string, unknown> = {};
  if (config.minInterest != null) options.min_interest = config.minInterest;
  if (config.maxReadBytes != null) options.max_read_bytes = config.maxReadBytes;
  if (config.exclusions && config.exclusions.length > 0) options.exclude_unc = config.exclusions;

  const scanState = { cancelled: false, currentJobId: null as string | null };
  activeScans.set(id, scanState);

  // 1. Open the tab immediately in scanning state
  addSnafflerResult({
    scanId: id,
    agentId,
    agentLabel,
    entries: [],
    timestamp: new Date().toISOString(),
    scanPath: config.rootPath,
    scanDepth: config.maxDepth,
    scanning: true,
  });

  try {
    // 2. Enqueue recursive file listing on the agent
    addToast("Snaffler: listing files...", "info");
    addEvent("job_queued", `Snaffler scan started for ${agentLabel}: ${config.rootPath}`);
    const listCmd = buildSnafflerListCommand(config.rootPath, config.maxDepth);
    const listJob = await client.enqueue(agentId, listCmd);
    scanState.currentJobId = listJob.id;
    const listResult = await waitForJob(listJob.id, 300000);
    scanState.currentJobId = null;
    if (scanState.cancelled) throw new Error("Snaffler scan cancelled");

    if (listResult.ok === false || !listResult.result) {
      throw new Error(listResult.result || "File listing failed");
    }

    const fileEntries = parseSnafflerFileList(listResult.result);
    if (fileEntries.length === 0) {
      addSnafflerResult({
        scanId: id,
        agentId,
        agentLabel,
        entries: [],
        timestamp: new Date().toISOString(),
        scanPath: config.rootPath,
        scanDepth: config.maxDepth,
        scanning: false,
      });
      addToast("Snaffler: no files found", "info");
      addEvent("job_done", `Snaffler scan completed for ${agentLabel}: 0 findings`);
      return;
    }

    addToast(`Snaffler: classifying ${fileEntries.length} files...`, "info");

    // 3. POST to /snaffler/check for phase 1 (metadata classification)
    if (scanState.cancelled) throw new Error("Snaffler scan cancelled");
    const checkResp = await client.snafflerCheck(fileEntries, options, id);
    const allFindings: SnafflerFindingEntry[] = checkResp.matched.map(findingToEntry);

    // 4. Show phase 1 matches immediately
    if (allFindings.length > 0) {
      addSnafflerResult({
        scanId: id,
        agentId,
        agentLabel,
        entries: [...allFindings],
        timestamp: new Date().toISOString(),
        scanPath: config.rootPath,
        scanDepth: config.maxDepth,
        scanning: checkResp.needs_content.length > 0,
      });
    }

    // 5. If files need content scanning, batch read and scan
    if (checkResp.needs_content.length > 0) {
      addToast(`Snaffler: reading ${checkResp.needs_content.length} files for content scan...`, "info");
      const needsContent = checkResp.needs_content;

      for (let i = 0; i < needsContent.length; i += BATCH_SIZE) {
        if (scanState.cancelled) throw new Error("Snaffler scan cancelled");
        const batch = needsContent.slice(i, i + BATCH_SIZE);
        const paths = batch.map((f) => f.path);

        // Enqueue batch read on agent
        const readCmd = buildSnafflerReadCommand(paths);
        const readJob = await client.enqueue(agentId, readCmd);
        scanState.currentJobId = readJob.id;
        const readResult = await waitForJob(readJob.id, 120000);
        scanState.currentJobId = null;
        if (scanState.cancelled) throw new Error("Snaffler scan cancelled");

        if (readResult.ok === false || !readResult.result) {
          addToast(`Snaffler: batch read failed (${i + 1}-${i + batch.length})`, "error");
          continue;
        }

        // Parse JSON array of {path, b} objects
        let readEntries: { path: string; b: string }[];
        try {
          const parsed = JSON.parse(readResult.result);
          readEntries = Array.isArray(parsed) ? parsed : [parsed];
        } catch {
          addToast("Snaffler: failed to parse batch read result", "error");
          continue;
        }

        // Build content request for the server
        const contentFiles = readEntries.map((re) => {
          const orig = batch.find((b) => b.path.toLowerCase() === re.path.toLowerCase());
          return {
            path: re.path,
            size: orig?.size ?? 0,
            mtime: orig?.mtime ?? 0,
            content_b64: re.b,
          };
        });

        // POST to /snaffler/content in sub-batches sized under the server limit
        const subBatches: typeof contentFiles[] = [];
        let cur: typeof contentFiles = [];
        let curSize = 0;
        for (const cf of contentFiles) {
          const entrySize = cf.content_b64.length + cf.path.length + 100;
          if (cur.length > 0 && curSize + entrySize > MAX_CONTENT_POST_BYTES) {
            subBatches.push(cur);
            cur = [];
            curSize = 0;
          }
          cur.push(cf);
          curSize += entrySize;
        }
        if (cur.length > 0) subBatches.push(cur);

        for (const sub of subBatches) {
          if (scanState.cancelled) throw new Error("Snaffler scan cancelled");
          let contentResp: Awaited<ReturnType<typeof client.snafflerContent>>;
          try {
            contentResp = await client.snafflerContent(sub, options, id);
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            addToast(`Snaffler: content scan batch skipped (${msg})`, "error");
            continue;
          }
          for (const f of contentResp.matched) {
            allFindings.push(findingToEntry(f));
          }
        }

        // Update tab after each batch
        const isLastBatch = i + BATCH_SIZE >= needsContent.length;
        addSnafflerResult({
          scanId: id,
          agentId,
          agentLabel,
          entries: [...allFindings],
          timestamp: new Date().toISOString(),
          scanPath: config.rootPath,
          scanDepth: config.maxDepth,
          scanning: !isLastBatch,
        });
      }
    }

    // 6. Final state — mark scan complete
    addSnafflerResult({
      scanId: id,
      agentId,
      agentLabel,
      entries: [...allFindings],
      timestamp: new Date().toISOString(),
      scanPath: config.rootPath,
      scanDepth: config.maxDepth,
      scanning: false,
    });

    addEvent("job_done", `Snaffler scan completed for ${agentLabel}: ${allFindings.length} findings`);
    addToast(`Snaffler complete: ${allFindings.length} findings`, "success");
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("cancelled")) {
      addToast("Snaffler scan cancelled", "info");
      addEvent("job_cancelled", `Snaffler scan cancelled for ${agentLabel}`);
    } else {
      addToast(`Snaffler scan failed: ${msg}`, "error");
      addEvent("error", `Snaffler scan failed for ${agentLabel}: ${msg}`);
    }
    // Mark scan as done with whatever we have
    const current = useActionTabStore.getState().snafflerTabs[id];
    if (current) {
      addSnafflerResult({ ...current, scanning: false });
    }
  } finally {
    activeScans.delete(id);
  }
}
