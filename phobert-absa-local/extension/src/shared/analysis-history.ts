import type { AnalysisSnapshot, BatchAnalyzeResponse, ScrapeResult } from "./types";

export const ANALYSIS_HISTORY_STORAGE_KEY = "analysisHistory";
export const MAX_ANALYSIS_HISTORY = 10;

function isAnalysisSnapshot(value: unknown): value is AnalysisSnapshot {
  if (!value || typeof value !== "object") return false;
  const snapshot = value as Partial<AnalysisSnapshot>;
  return typeof snapshot.id === "string"
    && typeof snapshot.capturedAt === "string"
    && (snapshot.source === "popup" || snapshot.source === "in-page")
    && !!snapshot.scrape
    && typeof snapshot.scrape.productTitle === "string"
    && typeof snapshot.scrape.url === "string"
    && !!snapshot.result
    && Array.isArray(snapshot.result.results);
}

function newestFirst(snapshots: AnalysisSnapshot[]): AnalysisSnapshot[] {
  return [...snapshots].sort((left, right) => (
    Date.parse(right.capturedAt) - Date.parse(left.capturedAt)
  ));
}

export function createAnalysisSnapshot(
  scrape: ScrapeResult,
  result: BatchAnalyzeResponse,
  source: AnalysisSnapshot["source"],
): AnalysisSnapshot {
  return {
    id: crypto.randomUUID(),
    capturedAt: new Date().toISOString(),
    source,
    scrape,
    result,
  };
}

export async function getAnalysisHistory(): Promise<AnalysisSnapshot[]> {
  const stored = await chrome.storage.local.get(ANALYSIS_HISTORY_STORAGE_KEY);
  const candidate = stored[ANALYSIS_HISTORY_STORAGE_KEY];
  if (!Array.isArray(candidate)) return [];
  return newestFirst(candidate.filter(isAnalysisSnapshot));
}

export async function saveAnalysisSnapshot(snapshot: AnalysisSnapshot): Promise<AnalysisSnapshot[]> {
  const previous = await getAnalysisHistory();
  const next = newestFirst([
    snapshot,
    ...previous.filter((item) => item.id !== snapshot.id),
  ]).slice(0, MAX_ANALYSIS_HISTORY);
  await chrome.storage.local.set({ [ANALYSIS_HISTORY_STORAGE_KEY]: next });
  return next;
}

export async function deleteAnalysisSnapshot(id: string): Promise<AnalysisSnapshot[]> {
  const next = (await getAnalysisHistory()).filter((snapshot) => snapshot.id !== id);
  await chrome.storage.local.set({ [ANALYSIS_HISTORY_STORAGE_KEY]: next });
  return next;
}

export async function clearAnalysisHistory(): Promise<void> {
  await chrome.storage.local.remove(ANALYSIS_HISTORY_STORAGE_KEY);
}
