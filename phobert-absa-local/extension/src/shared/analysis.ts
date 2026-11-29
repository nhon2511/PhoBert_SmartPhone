import {
  SMARTPHONE_ASPECTS,
  type AspectKey,
  type AspectSentimentResult,
  type BatchCommentAnalysis,
} from "./types";

export const ASPECT_LABELS_VI: Record<AspectKey, string> = {
  SCREEN: "Màn hình",
  CAMERA: "Camera",
  BATTERY: "Pin & Sạc",
  PERFORMANCE: "Hiệu năng",
  STORAGE: "Bộ nhớ & RAM",
  DESIGN: "Thiết kế",
  PRICE: "Giá bán",
  FEATURES: "Tính năng",
  GENERAL: "Đánh giá chung",
  "SER&ACC": "Dịch vụ & Phụ kiện",
};

export const SENTIMENT_LABELS_VI: Record<AspectSentimentResult["sentiment"], string> = {
  Positive: "Tích cực",
  Neutral: "Trung tính",
  Negative: "Tiêu cực",
};

export interface AspectStats {
  aspect: AspectKey;
  positive: number;
  neutral: number;
  negative: number;
  total: number;
}

export interface SentimentSummary {
  positive: number;
  neutral: number;
  negative: number;
  total: number;
  averageConfidence: number;
}

export function percent(value: number, total: number, digits = 0): number {
  if (!total) return 0;
  const factor = 10 ** digits;
  return Math.round((value / total) * 100 * factor) / factor;
}

export function calculateAspectStats(analyses: BatchCommentAnalysis[]): AspectStats[] {
  return SMARTPHONE_ASPECTS.map((aspect) => {
    let positive = 0;
    let neutral = 0;
    let negative = 0;

    for (const analysis of analyses) {
      const result = analysis.results.find((entry) => entry.aspect === aspect);
      if (result?.sentiment === "Positive") positive += 1;
      else if (result?.sentiment === "Neutral") neutral += 1;
      else if (result?.sentiment === "Negative") negative += 1;
    }

    return { aspect, positive, neutral, negative, total: positive + neutral + negative };
  });
}

export function calculateSentimentSummary(analyses: BatchCommentAnalysis[]): SentimentSummary {
  let positive = 0;
  let neutral = 0;
  let negative = 0;
  let confidenceTotal = 0;
  let confidenceCount = 0;

  for (const analysis of analyses) {
    for (const result of analysis.results) {
      if (result.sentiment === "Positive") positive += 1;
      else if (result.sentiment === "Neutral") neutral += 1;
      else if (result.sentiment === "Negative") negative += 1;

      if (typeof result.confidence === "number") {
        confidenceTotal += result.confidence;
        confidenceCount += 1;
      }
    }
  }

  return {
    positive,
    neutral,
    negative,
    total: positive + neutral + negative,
    averageConfidence: confidenceCount ? confidenceTotal / confidenceCount : 0,
  };
}

export function netSentimentScore(stats: Pick<AspectStats, "positive" | "negative" | "total">): number {
  if (!stats.total) return 0;
  return ((stats.positive - stats.negative) / stats.total) * 100;
}

export function sortAspectStatsByVolume(stats: AspectStats[]): AspectStats[] {
  return [...stats].sort((left, right) => right.total - left.total);
}
