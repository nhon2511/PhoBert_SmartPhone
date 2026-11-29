export const SMARTPHONE_ASPECTS = [
  "SCREEN",
  "CAMERA",
  "BATTERY",
  "PERFORMANCE",
  "STORAGE",
  "DESIGN",
  "PRICE",
  "FEATURES",
  "GENERAL",
  "SER&ACC",
] as const;

export type AspectKey = (typeof SMARTPHONE_ASPECTS)[number];

export interface BatchAnalyzeRequest {
  comments: string[];
  aspects: string[];
}

export interface AspectSentimentResult {
  aspect: AspectKey;
  sentiment: "Positive" | "Neutral" | "Negative";
  confidence?: number;
  scores?: Record<"Positive" | "Neutral" | "Negative", number>;
}

export interface BatchCommentAnalysis {
  comment: string;
  results: AspectSentimentResult[];
}

export interface SpamComment {
  comment: string;
  reason: string;
}

export interface BatchAnalyzeResponse {
  total_comments: number;
  spam_count: number;
  spam_ratio: number;
  spam_comments: SpamComment[];
  results: BatchCommentAnalysis[];
}

export interface ScrapeResult {
  site: "thegioididong" | "cellphones" | "selection" | "generic";
  productTitle: string;
  url: string;
  comments: string[];
}

/**
 * A locally persisted analysis run.  It deliberately keeps the scraped input
 * together with the API response so the dashboard can be opened later without
 * sending reviews through a URL or re-running the model.
 */
export interface AnalysisSnapshot {
  id: string;
  capturedAt: string;
  source: "popup" | "in-page";
  scrape: ScrapeResult;
  result: BatchAnalyzeResponse;
}

export type ExtensionMessage =
  | { type: "SCRAPE_REVIEWS"; autoExpand?: boolean }
  | { type: "ANALYZE_BATCH"; payload: BatchAnalyzeRequest; apiUrl?: string }
  | { type: "SAVE_ANALYSIS"; snapshot: AnalysisSnapshot }
  | { type: "OPEN_DASHBOARD" };
