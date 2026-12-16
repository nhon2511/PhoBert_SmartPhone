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

export interface AspectComparisonRow {
  aspect: AspectKey;
  left: AspectStats;
  right: AspectStats;
  leftNetScore: number;
  rightNetScore: number;
  deltaNetScore: number;
  leftPositiveRate: number;
  rightPositiveRate: number;
  leftNeutralRate: number;
  rightNeutralRate: number;
  leftNegativeRate: number;
  rightNegativeRate: number;
  winner: "left" | "right" | "tie";
}

export const COMPARE_TIE_THRESHOLD = 0.5;
export const CONFIDENCE_THRESHOLDS = [0, 0.5, 0.7, 0.85] as const;

export function meetsConfidence(prediction: AspectSentimentResult, minConfidence: number): boolean {
  if (minConfidence <= 0) return true;
  return typeof prediction.confidence === "number" && prediction.confidence >= minConfidence;
}

export function percent(value: number, total: number, digits = 0): number {
  if (!total) return 0;
  const factor = 10 ** digits;
  return Math.round((value / total) * 100 * factor) / factor;
}

export function calculateAspectStats(
  analyses: BatchCommentAnalysis[],
  minConfidence = 0,
): AspectStats[] {
  return SMARTPHONE_ASPECTS.map((aspect) => {
    let positive = 0;
    let neutral = 0;
    let negative = 0;

    for (const analysis of analyses) {
      const result = analysis.results.find((entry) => entry.aspect === aspect);
      if (!result || !meetsConfidence(result, minConfidence)) continue;
      if (result.sentiment === "Positive") positive += 1;
      else if (result.sentiment === "Neutral") neutral += 1;
      else if (result.sentiment === "Negative") negative += 1;
    }

    return { aspect, positive, neutral, negative, total: positive + neutral + negative };
  });
}

export function calculateSentimentSummary(
  analyses: BatchCommentAnalysis[],
  minConfidence = 0,
): SentimentSummary {
  let positive = 0;
  let neutral = 0;
  let negative = 0;
  let confidenceTotal = 0;
  let confidenceCount = 0;

  for (const analysis of analyses) {
    for (const result of analysis.results) {
      if (!meetsConfidence(result, minConfidence)) continue;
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

/**
 * Compares two sets of comment analyses side-by-side across all 10 smartphone
 * aspects using net sentiment score (`positive% - negative%`) to determine lead.
 */
export function compareAspectStats(
  leftAnalyses: BatchCommentAnalysis[],
  rightAnalyses: BatchCommentAnalysis[],
  minConfidence = 0,
): AspectComparisonRow[] {
  const leftStats = calculateAspectStats(leftAnalyses, minConfidence);
  const rightStats = calculateAspectStats(rightAnalyses, minConfidence);

  return SMARTPHONE_ASPECTS.map((aspect, index) => {
    const left = leftStats[index] ?? { aspect, positive: 0, neutral: 0, negative: 0, total: 0 };
    const right = rightStats[index] ?? { aspect, positive: 0, neutral: 0, negative: 0, total: 0 };
    const leftNetScore = netSentimentScore(left);
    const rightNetScore = netSentimentScore(right);
    const deltaNetScore = leftNetScore - rightNetScore;
    const winner: AspectComparisonRow["winner"] = Math.abs(deltaNetScore) < COMPARE_TIE_THRESHOLD
      ? "tie"
      : deltaNetScore > 0
        ? "left"
        : "right";

    return {
      aspect,
      left,
      right,
      leftNetScore,
      rightNetScore,
      deltaNetScore,
      leftPositiveRate: percent(left.positive, left.total, 1),
      rightPositiveRate: percent(right.positive, right.total, 1),
      leftNeutralRate: percent(left.neutral, left.total, 1),
      rightNeutralRate: percent(right.neutral, right.total, 1),
      leftNegativeRate: percent(left.negative, left.total, 1),
      rightNegativeRate: percent(right.negative, right.total, 1),
      winner,
    };
  });
}
