import {
  SMARTPHONE_ASPECTS,
  type AnalysisSnapshot,
  type AspectKey,
  type AspectSentimentResult,
  type BatchAnalyzeResponse,
  type BatchCommentAnalysis,
  type ScrapeResult,
  type SpamComment,
} from "./types";

export const ANALYSIS_HISTORY_STORAGE_KEY = "analysisHistory";
export const MAX_ANALYSIS_HISTORY = 10;

const VALID_SITES = new Set<ScrapeResult["site"]>(["thegioididong", "cellphones", "selection", "generic"]);
const VALID_ASPECTS = new Set<AspectKey>(SMARTPHONE_ASPECTS);
const VALID_SENTIMENTS = new Set<AspectSentimentResult["sentiment"]>(["Positive", "Neutral", "Negative"]);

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

function isValidPrediction(value: unknown): value is AspectSentimentResult {
  if (!value || typeof value !== "object") return false;
  const entry = value as Partial<AspectSentimentResult>;
  return typeof entry.aspect === "string"
    && VALID_ASPECTS.has(entry.aspect as AspectKey)
    && typeof entry.sentiment === "string"
    && VALID_SENTIMENTS.has(entry.sentiment as AspectSentimentResult["sentiment"]);
}

function normalizeImportedSnapshot(candidate: unknown): AnalysisSnapshot | null {
  if (!candidate || typeof candidate !== "object") return null;
  const raw = candidate as Record<string, unknown>;
  const rawScrape = raw.scrape as Record<string, unknown> | undefined;
  const rawResult = raw.result as Record<string, unknown> | undefined;

  if (!rawScrape || typeof rawScrape !== "object" || !rawResult || typeof rawResult !== "object") {
    return null;
  }

  const productTitle = typeof rawScrape.productTitle === "string" ? rawScrape.productTitle.trim() : "";
  const url = typeof rawScrape.url === "string" ? rawScrape.url : "";
  if (!productTitle || !Array.isArray(rawResult.results)) return null;

  const cleanAnalyses: BatchCommentAnalysis[] = [];
  for (const item of rawResult.results) {
    if (!item || typeof item !== "object") continue;
    const row = item as { comment?: unknown; results?: unknown };
    if (typeof row.comment !== "string" || !Array.isArray(row.results)) continue;
    const validPredictions = row.results.filter(isValidPrediction);
    if (validPredictions.length === 0) continue;
    cleanAnalyses.push({ comment: row.comment, results: validPredictions });
  }
  if (cleanAnalyses.length === 0) return null;

  const spamComments: SpamComment[] = Array.isArray(rawResult.spam_comments)
    ? rawResult.spam_comments
      .filter((item): item is SpamComment => (
        !!item
        && typeof item === "object"
        && typeof (item as SpamComment).comment === "string"
        && typeof (item as SpamComment).reason === "string"
      ))
    : [];

  const spamCount = typeof rawResult.spam_count === "number" && Number.isFinite(rawResult.spam_count)
    ? Math.max(0, rawResult.spam_count)
    : spamComments.length;
  const totalComments = typeof rawResult.total_comments === "number" && Number.isFinite(rawResult.total_comments)
    ? Math.max(cleanAnalyses.length, rawResult.total_comments)
    : cleanAnalyses.length + spamCount;
  const spamRatio = typeof rawResult.spam_ratio === "number" && Number.isFinite(rawResult.spam_ratio)
    ? rawResult.spam_ratio
    : (totalComments > 0 ? spamCount / totalComments : 0);

  const siteCandidate = typeof rawScrape.site === "string" ? rawScrape.site : "generic";
  const site: ScrapeResult["site"] = VALID_SITES.has(siteCandidate as ScrapeResult["site"])
    ? (siteCandidate as ScrapeResult["site"])
    : "generic";
  const comments = Array.isArray(rawScrape.comments)
    ? rawScrape.comments.filter((c): c is string => typeof c === "string")
    : cleanAnalyses.map((entry) => entry.comment);

  const capturedRaw = typeof raw.capturedAt === "string" ? raw.capturedAt : "";
  const capturedAt = capturedRaw && !Number.isNaN(Date.parse(capturedRaw))
    ? capturedRaw
    : new Date().toISOString();
  const id = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : crypto.randomUUID();
  const source: AnalysisSnapshot["source"] = raw.source === "in-page" ? "in-page" : "popup";

  const normalized: AnalysisSnapshot = {
    id,
    capturedAt,
    source,
    scrape: {
      site,
      productTitle,
      url,
      comments,
    },
    result: {
      total_comments: totalComments,
      spam_count: spamCount,
      spam_ratio: spamRatio,
      spam_comments: spamComments,
      results: cleanAnalyses,
    },
  };

  return isAnalysisSnapshot(normalized) ? normalized : null;
}

export function parseImportedSnapshots(rawText: string): AnalysisSnapshot[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error("Tệp JSON không đúng cú pháp.");
  }

  let candidates: unknown[];
  if (Array.isArray(parsed)) {
    candidates = parsed;
  } else if (parsed && typeof parsed === "object") {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.snapshots)) {
      candidates = obj.snapshots;
    } else if (obj.snapshot && typeof obj.snapshot === "object") {
      candidates = [obj.snapshot];
    } else {
      candidates = [obj];
    }
  } else {
    candidates = [];
  }

  const normalized = candidates
    .map(normalizeImportedSnapshot)
    .filter((item): item is AnalysisSnapshot => item !== null);

  if (normalized.length === 0) {
    throw new Error("Không tìm thấy dữ liệu phiên phân tích hợp lệ trong tệp JSON. Hãy dùng tệp được xuất từ Dashboard.");
  }

  return normalized;
}

export async function importAnalysisSnapshots(incoming: AnalysisSnapshot[]): Promise<AnalysisSnapshot[]> {
  const previous = await getAnalysisHistory();
  const incomingIds = new Set(incoming.map((item) => item.id));
  const merged = newestFirst([
    ...incoming,
    ...previous.filter((item) => !incomingIds.has(item.id)),
  ]).slice(0, MAX_ANALYSIS_HISTORY);
  await chrome.storage.local.set({ [ANALYSIS_HISTORY_STORAGE_KEY]: merged });
  return merged;
}
