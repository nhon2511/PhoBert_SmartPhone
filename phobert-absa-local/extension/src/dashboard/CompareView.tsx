import { useMemo, useState } from "react";
import type {
  AnalysisSnapshot,
  AspectKey,
  AspectSentimentResult,
  BatchCommentAnalysis,
} from "../shared/types";
import { SMARTPHONE_ASPECTS } from "../shared/types";
import {
  ASPECT_LABELS_VI,
  calculateSentimentSummary,
  COMPARE_TIE_THRESHOLD,
  compareAspectStats,
  CONFIDENCE_THRESHOLDS,
  meetsConfidence,
  netSentimentScore,
  percent,
  SENTIMENT_LABELS_VI,
  type AspectComparisonRow,
} from "../shared/analysis";
import {
  csvCell,
  downloadFile,
  fileName,
  formatDate,
  formatPercent,
  formatSignedPoints,
  hostFromUrl,
  numberFormatter,
  printReport,
  sentimentClass,
} from "./format";
import { RadarChart } from "./RadarChart";

type SentimentFilter = "ALL" | AspectSentimentResult["sentiment"];
type AspectSortMode = "default" | "delta" | "left" | "right";

export interface CompareViewProps {
  history: AnalysisSnapshot[];
  left: AnalysisSnapshot | null;
  right: AnalysisSnapshot | null;
  onSelectLeft: (id: string) => void;
  onSelectRight: (id: string) => void;
  onSwap: () => void;
  onOpenSingle: (id: string) => void;
  onBackToSingle: () => void;
  onImportClick: () => void;
}

function buildCompareCsv(
  left: AnalysisSnapshot,
  right: AnalysisSnapshot,
  rows: AspectComparisonRow[],
  minConfidence: number,
): string {
  const leftSummary = calculateSentimentSummary(left.result.results, minConfidence);
  const rightSummary = calculateSentimentSummary(right.result.results, minConfidence);
  const leftNet = netSentimentScore(leftSummary);
  const rightNet = netSentimentScore(rightSummary);

  const lines: (string | number)[][] = [
    ["Nhóm", "Chỉ số / Khía cạnh", `Máy A: ${left.scrape.productTitle}`, `Máy B: ${right.scrape.productTitle}`, "Chênh lệch (A - B)", "Kết quả"],
    ["Thông tin", "URL nguồn", left.scrape.url, right.scrape.url, "", ""],
    ["Thông tin", "Thời điểm quét", left.capturedAt, right.capturedAt, "", ""],
    ...(minConfidence > 0
      ? [["Thông tin", "Ngưỡng độ tin cậy áp dụng", `>= ${Math.round(minConfidence * 100)}%`, `>= ${Math.round(minConfidence * 100)}%`, "", ""]]
      : []),
    ["Tổng quan", "Tổng bình luận quét", left.result.total_comments, right.result.total_comments, left.result.total_comments - right.result.total_comments, ""],
    ["Tổng quan", "Review sạch", left.result.results.length, right.result.results.length, left.result.results.length - right.result.results.length, ""],
    [
      "Tổng quan",
      "Tỷ lệ Spam / nghi ngờ (%)",
      `${percent(left.result.spam_count, left.result.total_comments, 1)}%`,
      `${percent(right.result.spam_count, right.result.total_comments, 1)}%`,
      formatSignedPoints(
        percent(left.result.spam_count, left.result.total_comments, 1)
        - percent(right.result.spam_count, right.result.total_comments, 1),
      ),
      "",
    ],
    [
      "Tổng quan",
      "Tích cực (%)",
      `${percent(leftSummary.positive, leftSummary.total, 1)}%`,
      `${percent(rightSummary.positive, rightSummary.total, 1)}%`,
      formatSignedPoints(
        percent(leftSummary.positive, leftSummary.total, 1)
        - percent(rightSummary.positive, rightSummary.total, 1),
      ),
      "",
    ],
    [
      "Tổng quan",
      "Trung tính (%)",
      `${percent(leftSummary.neutral, leftSummary.total, 1)}%`,
      `${percent(rightSummary.neutral, rightSummary.total, 1)}%`,
      formatSignedPoints(
        percent(leftSummary.neutral, leftSummary.total, 1)
        - percent(rightSummary.neutral, rightSummary.total, 1),
      ),
      "",
    ],
    [
      "Tổng quan",
      "Tiêu cực (%)",
      `${percent(leftSummary.negative, leftSummary.total, 1)}%`,
      `${percent(rightSummary.negative, rightSummary.total, 1)}%`,
      formatSignedPoints(
        percent(leftSummary.negative, leftSummary.total, 1)
        - percent(rightSummary.negative, rightSummary.total, 1),
      ),
      "",
    ],
    [
      "Tổng quan",
      "Chỉ số cảm nhận ròng",
      formatSignedPoints(leftNet),
      formatSignedPoints(rightNet),
      formatSignedPoints(leftNet - rightNet),
      Math.abs(leftNet - rightNet) < COMPARE_TIE_THRESHOLD
        ? "Gần tương đương"
        : leftNet > rightNet
          ? "Máy A"
          : "Máy B",
    ],
    [
      "Tổng quan",
      "Độ tin cậy TB (%)",
      `${(leftSummary.averageConfidence * 100).toFixed(1)}%`,
      `${(rightSummary.averageConfidence * 100).toFixed(1)}%`,
      formatSignedPoints((leftSummary.averageConfidence - rightSummary.averageConfidence) * 100),
      "",
    ],
    ...rows.map((row) => [
      "Khía cạnh",
      ASPECT_LABELS_VI[row.aspect],
      `${row.leftPositiveRate.toFixed(1)}% tích cực / ${row.leftNegativeRate.toFixed(1)}% tiêu cực (ròng ${formatSignedPoints(row.leftNetScore)})`,
      `${row.rightPositiveRate.toFixed(1)}% tích cực / ${row.rightNegativeRate.toFixed(1)}% tiêu cực (ròng ${formatSignedPoints(row.rightNetScore)})`,
      formatSignedPoints(row.deltaNetScore),
      row.winner === "left" ? "Máy A" : row.winner === "right" ? "Máy B" : "Cân bằng",
    ]),
  ];

  return `\ufeff${lines.map((row) => row.map((cell) => csvCell(cell)).join(",")).join("\n")}`;
}

function filterComments(
  analyses: BatchCommentAnalysis[],
  aspectFilter: AspectKey | "ALL",
  sentimentFilter: SentimentFilter,
  minConfidence: number,
  query: string,
): BatchCommentAnalysis[] {
  const normalizedQuery = query.trim().toLocaleLowerCase("vi");
  return analyses.filter((analysis) => {
    const aspectPrediction = aspectFilter === "ALL"
      ? undefined
      : analysis.results.find((prediction) => prediction.aspect === aspectFilter);
    const applicable = (aspectPrediction ? [aspectPrediction] : analysis.results)
      .filter((prediction) => meetsConfidence(prediction, minConfidence));

    if (applicable.length === 0) return false;
    const matchesSentiment = sentimentFilter === "ALL"
      || applicable.some((prediction) => prediction.sentiment === sentimentFilter);
    const matchesQuery = !normalizedQuery || analysis.comment.toLocaleLowerCase("vi").includes(normalizedQuery);
    return matchesSentiment && matchesQuery;
  });
}

function clampTrackPercent(score: number): number {
  return Math.max(2, Math.min(98, (score + 100) / 2));
}

export function CompareView({
  history,
  left,
  right,
  onSelectLeft,
  onSelectRight,
  onSwap,
  onOpenSingle,
  onBackToSingle,
  onImportClick,
}: CompareViewProps) {
  const [sortMode, setSortMode] = useState<AspectSortMode>("default");
  const [minConfidence, setMinConfidence] = useState<number>(0);
  const [aspectFilter, setAspectFilter] = useState<AspectKey | "ALL">("ALL");
  const [sentimentFilter, setSentimentFilter] = useState<SentimentFilter>("ALL");
  const [query, setQuery] = useState("");
  const [leftReviewLimit, setLeftReviewLimit] = useState(5);
  const [rightReviewLimit, setRightReviewLimit] = useState(5);

  const comparisonRows = useMemo(
    () => (left && right ? compareAspectStats(left.result.results, right.result.results, minConfidence) : []),
    [left, minConfidence, right],
  );

  const leftSummary = useMemo(
    () => (left ? calculateSentimentSummary(left.result.results, minConfidence) : null),
    [left, minConfidence],
  );
  const rightSummary = useMemo(
    () => (right ? calculateSentimentSummary(right.result.results, minConfidence) : null),
    [minConfidence, right],
  );
  const leftTotalPredictions = useMemo(
    () => (left ? left.result.results.reduce((sum, item) => sum + item.results.length, 0) : 0),
    [left],
  );
  const rightTotalPredictions = useMemo(
    () => (right ? right.result.results.reduce((sum, item) => sum + item.results.length, 0) : 0),
    [right],
  );

  const sortedRows = useMemo(() => {
    const list = [...comparisonRows];
    if (sortMode === "delta") {
      return list.sort((a, b) => Math.abs(b.deltaNetScore) - Math.abs(a.deltaNetScore));
    }
    if (sortMode === "left") {
      return list.sort((a, b) => b.deltaNetScore - a.deltaNetScore);
    }
    if (sortMode === "right") {
      return list.sort((a, b) => a.deltaNetScore - b.deltaNetScore);
    }
    return list;
  }, [comparisonRows, sortMode]);

  const leftStrengths = useMemo(
    () => comparisonRows
      .filter((row) => row.winner === "left")
      .sort((a, b) => b.deltaNetScore - a.deltaNetScore)
      .slice(0, 3),
    [comparisonRows],
  );

  const rightStrengths = useMemo(
    () => comparisonRows
      .filter((row) => row.winner === "right")
      .sort((a, b) => a.deltaNetScore - b.deltaNetScore)
      .slice(0, 3),
    [comparisonRows],
  );

  const leftFilteredReviews = useMemo(
    () => (left ? filterComments(left.result.results, aspectFilter, sentimentFilter, minConfidence, query) : []),
    [aspectFilter, left, minConfidence, query, sentimentFilter],
  );

  const rightFilteredReviews = useMemo(
    () => (right ? filterComments(right.result.results, aspectFilter, sentimentFilter, minConfidence, query) : []),
    [aspectFilter, minConfidence, query, right, sentimentFilter],
  );

  if (history.length < 2 || !left || !right || !leftSummary || !rightSummary) {
    return (
      <section className="empty-dashboard">
        <div className="empty-icon">⇄</div>
        <p className="eyebrow">SO SÁNH 2 MÁY</p>
        <h2>Cần ít nhất 2 phiên phân tích để so sánh</h2>
        <p>
          Dashboard hiện có {history.length} phiên trong lịch sử cục bộ. Hãy mở thêm một trang sản phẩm
          smartphone khác trong extension và bấm quét, hoặc nhập tệp JSON đã xuất để đặt 2 máy cạnh nhau đối chiếu trên cả 10 khía cạnh.
        </p>
        <div className="empty-actions">
          <button type="button" className="primary-button" onClick={onImportClick}>
            ↑ Nhập tệp JSON
          </button>
          <button type="button" className="secondary-button" onClick={onBackToSingle}>
            Quay lại xem chi tiết 1 máy
          </button>
        </div>
      </section>
    );
  }

  const leftNet = netSentimentScore(leftSummary);
  const rightNet = netSentimentScore(rightSummary);
  const netDelta = leftNet - rightNet;
  const overallWinner: "left" | "right" | "tie" = Math.abs(netDelta) < COMPARE_TIE_THRESHOLD
    ? "tie"
    : netDelta > 0
      ? "left"
      : "right";

  const leftWins = comparisonRows.filter((row) => row.winner === "left").length;
  const rightWins = comparisonRows.filter((row) => row.winner === "right").length;
  const tieCount = comparisonRows.length - leftWins - rightWins;

  const sameProductTitle = left.scrape.productTitle.trim() === right.scrape.productTitle.trim();
  const smallSample = left.result.results.length < 10 || right.result.results.length < 10;

  const leftSpamRate = percent(left.result.spam_count, left.result.total_comments, 1);
  const rightSpamRate = percent(right.result.spam_count, right.result.total_comments, 1);
  const leftPosRate = percent(leftSummary.positive, leftSummary.total, 1);
  const rightPosRate = percent(rightSummary.positive, rightSummary.total, 1);
  const leftNeuRate = percent(leftSummary.neutral, leftSummary.total, 1);
  const rightNeuRate = percent(rightSummary.neutral, rightSummary.total, 1);
  const leftNegRate = percent(leftSummary.negative, leftSummary.total, 1);
  const rightNegRate = percent(rightSummary.negative, rightSummary.total, 1);
  const leftConf = leftSummary.averageConfidence * 100;
  const rightConf = rightSummary.averageConfidence * 100;

  function resetReviewLimits() {
    setLeftReviewLimit(5);
    setRightReviewLimit(5);
  }

  function handleAspectClick(aspect: AspectKey) {
    setAspectFilter((current) => (current === aspect ? "ALL" : aspect));
    resetReviewLimits();
  }

  const summaryRows: Array<{
    label: string;
    leftText: string;
    rightText: string;
    winner: "left" | "right" | "none";
  }> = [
    {
      label: "Tổng bình luận quét",
      leftText: numberFormatter.format(left.result.total_comments),
      rightText: numberFormatter.format(right.result.total_comments),
      winner: "none",
    },
    {
      label: "Review sạch",
      leftText: numberFormatter.format(left.result.results.length),
      rightText: numberFormatter.format(right.result.results.length),
      winner: "none",
    },
    {
      label: "Tỷ lệ Spam / nghi ngờ",
      leftText: `${numberFormatter.format(left.result.spam_count)} (${formatPercent(leftSpamRate, 1)})`,
      rightText: `${numberFormatter.format(right.result.spam_count)} (${formatPercent(rightSpamRate, 1)})`,
      winner: Math.abs(leftSpamRate - rightSpamRate) < 0.5
        ? "none"
        : leftSpamRate < rightSpamRate
          ? "left"
          : "right",
    },
    {
      label: "Tích cực (toàn bộ dự đoán)",
      leftText: formatPercent(leftPosRate, 1),
      rightText: formatPercent(rightPosRate, 1),
      winner: Math.abs(leftPosRate - rightPosRate) < COMPARE_TIE_THRESHOLD
        ? "none"
        : leftPosRate > rightPosRate
          ? "left"
          : "right",
    },
    {
      label: "Trung tính",
      leftText: formatPercent(leftNeuRate, 1),
      rightText: formatPercent(rightNeuRate, 1),
      winner: "none",
    },
    {
      label: "Tiêu cực",
      leftText: formatPercent(leftNegRate, 1),
      rightText: formatPercent(rightNegRate, 1),
      winner: Math.abs(leftNegRate - rightNegRate) < COMPARE_TIE_THRESHOLD
        ? "none"
        : leftNegRate < rightNegRate
          ? "left"
          : "right",
    },
    {
      label: "Chỉ số cảm nhận ròng",
      leftText: `${formatSignedPoints(leftNet)} điểm`,
      rightText: `${formatSignedPoints(rightNet)} điểm`,
      winner: overallWinner === "tie" ? "none" : overallWinner,
    },
    {
      label: "Độ tin cậy TB",
      leftText: formatPercent(leftConf, 1),
      rightText: formatPercent(rightConf, 1),
      winner: "none",
    },
  ];

  return (
    <>
      <div className="print-report-meta">
        <span><strong>Báo cáo so sánh PhoBERT ABSA</strong> · Xuất lúc {formatDate(new Date().toISOString())}</span>
        <span>
          Ngưỡng tin cậy: {minConfidence > 0 ? `≥ ${Math.round(minConfidence * 100)}%` : "Tất cả dự đoán"}
        </span>
      </div>

      <header className="dashboard-header">
        <div>
          <p className="eyebrow">SO SÁNH TRỰC TIẾP · 2 PHIÊN PHÂN TÍCH</p>
          <h2>So sánh 2 máy</h2>
          <div className="metadata">
            <span>{left.scrape.productTitle}</span>
            <span>vs</span>
            <span>{right.scrape.productTitle}</span>
          </div>
        </div>
        <div className="header-actions">
          <button type="button" className="secondary-button" onClick={onSwap}>
            ⇄ Đổi vị trí
          </button>
          <button
            type="button"
            className="secondary-button"
            onClick={() => printReport(`So-sanh-ABSA-${fileName(left.scrape.productTitle)}-vs-${fileName(right.scrape.productTitle)}`)}
          >
            Xuất PDF
          </button>
          <button
            type="button"
            className="primary-button"
            onClick={() => downloadFile(
              `so-sanh-${fileName(left.scrape.productTitle)}-vs-${fileName(right.scrape.productTitle)}.csv`,
              buildCompareCsv(left, right, comparisonRows, minConfidence),
              "text/csv;charset=utf-8",
            )}
          >
            Xuất CSV so sánh
          </button>
          <button type="button" className="secondary-button" onClick={onBackToSingle}>
            Xem chi tiết 1 máy
          </button>
        </div>
      </header>

      <section className="card compare-picker-card" aria-label="Chọn 2 máy để so sánh">
        <div className="compare-picker-grid">
          <div className="compare-slot slot-a">
            <div className="compare-slot-header">
              <span className="compare-slot-badge slot-a">A</span>
              <strong>Máy A</strong>
            </div>
            <select
              aria-label="Chọn Máy A"
              value={left.id}
              onChange={(event) => onSelectLeft(event.target.value)}
            >
              {history.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.scrape.productTitle} ({formatDate(item.capturedAt)} · {item.result.results.length} sạch)
                </option>
              ))}
            </select>
            <div className="compare-slot-meta">
              <span>{hostFromUrl(left.scrape.url)}</span>
              <span>•</span>
              <span>{formatDate(left.capturedAt)}</span>
              <span>•</span>
              <a href={left.scrape.url} target="_blank" rel="noreferrer">Mở trang nguồn ↗</a>
              <button type="button" className="inline-link-btn" onClick={() => onOpenSingle(left.id)}>
                Xem chi tiết
              </button>
            </div>
          </div>

          <button
            type="button"
            className="compare-swap-button"
            onClick={onSwap}
            title="Đổi vị trí Máy A và Máy B"
            aria-label="Đổi vị trí Máy A và Máy B"
          >
            ⇄
          </button>

          <div className="compare-slot slot-b">
            <div className="compare-slot-header">
              <span className="compare-slot-badge slot-b">B</span>
              <strong>Máy B</strong>
            </div>
            <select
              aria-label="Chọn Máy B"
              value={right.id}
              onChange={(event) => onSelectRight(event.target.value)}
            >
              {history.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.scrape.productTitle} ({formatDate(item.capturedAt)} · {item.result.results.length} sạch)
                </option>
              ))}
            </select>
            <div className="compare-slot-meta">
              <span>{hostFromUrl(right.scrape.url)}</span>
              <span>•</span>
              <span>{formatDate(right.capturedAt)}</span>
              <span>•</span>
              <a href={right.scrape.url} target="_blank" rel="noreferrer">Mở trang nguồn ↗</a>
              <button type="button" className="inline-link-btn" onClick={() => onOpenSingle(right.id)}>
                Xem chi tiết
              </button>
            </div>
          </div>
        </div>

        {(sameProductTitle || smallSample) && (
          <div className="compare-notices">
            {sameProductTitle && (
              <p className="compare-notice">
                Bạn đang so sánh 2 lần quét cùng tên sản phẩm — hữu ích khi đối chiếu giữa 2 sàn hoặc 2 thời điểm.
              </p>
            )}
            {smallSample && (
              <p className="compare-notice">
                Một trong hai phiên có ít hơn 10 review sạch; hãy cân nhắc cỡ mẫu khi đọc tỷ lệ phần trăm.
              </p>
            )}
          </div>
        )}
      </section>

      <section className="card confidence-bar" aria-label="Bộ lọc độ tin cậy dự đoán">
        <div className="confidence-bar-info">
          <strong>Lọc ngưỡng độ tin cậy PhoBERT</strong>
          <span>
            Máy A giữ {numberFormatter.format(leftSummary.total)}/{numberFormatter.format(leftTotalPredictions)} ·
            Máy B giữ {numberFormatter.format(rightSummary.total)}/{numberFormatter.format(rightTotalPredictions)} dự đoán
          </span>
        </div>
        <div className="confidence-pills" role="group" aria-label="Chọn ngưỡng độ tin cậy">
          {CONFIDENCE_THRESHOLDS.map((threshold) => (
            <button
              key={threshold}
              type="button"
              className={minConfidence === threshold ? "active" : ""}
              onClick={() => {
                setMinConfidence(threshold);
                resetReviewLimits();
              }}
            >
              {threshold === 0 ? "Tất cả" : `≥ ${Math.round(threshold * 100)}%`}
            </button>
          ))}
        </div>
      </section>

      <section className="insight-grid compare-verdict-grid">
        <section className="card score-card compare-verdict-card">
          <div className="card-heading">
            <div>
              <p className="section-kicker">KẾT QUẢ TỔNG QUAN</p>
              <h3>
                {formatSignedPoints(leftNet)} <span className="vs-divider">vs</span> {formatSignedPoints(rightNet)}
              </h3>
            </div>
            <span
              className={`winner-pill ${
                overallWinner === "left" ? "slot-a" : overallWinner === "right" ? "slot-b" : "tie"
              }`}
            >
              {overallWinner === "left"
                ? `Máy A nhỉnh hơn +${Math.abs(netDelta).toFixed(1).replace(".", ",")}`
                : overallWinner === "right"
                  ? `Máy B nhỉnh hơn +${Math.abs(netDelta).toFixed(1).replace(".", ",")}`
                  : "Gần tương đương"}
            </span>
          </div>
          <p className="muted">
            Máy A dẫn <strong>{leftWins}/10</strong> · Máy B dẫn <strong>{rightWins}/10</strong> · Cân bằng <strong>{tieCount}</strong> khía cạnh
          </p>
          <div className="dual-score-scale" aria-label="So sánh thang cảm nhận ròng từ -100 đến +100">
            <div className="score-scale">
              <span className="score-negative" />
              <span className="score-neutral" />
              <span className="score-positive" />
            </div>
            <div className="dual-marker marker-a" style={{ left: `${clampTrackPercent(leftNet)}%` }} title={`Máy A: ${formatSignedPoints(leftNet)}`}>
              <span>A</span>
            </div>
            <div className="dual-marker marker-b" style={{ left: `${clampTrackPercent(rightNet)}%` }} title={`Máy B: ${formatSignedPoints(rightNet)}`}>
              <span>B</span>
            </div>
          </div>
          <div className="score-labels"><span>-100</span><span>0</span><span>+100</span></div>
        </section>

        <section className="card highlight-card compare-strength-a">
          <p className="section-kicker">LỢI THẾ RÒNG CAO NHẤT</p>
          <h3>Thế mạnh của Máy A</h3>
          {leftStrengths.length === 0 ? (
            <p className="muted">Máy A chưa dẫn điểm khía cạnh nào rõ rệt hơn Máy B.</p>
          ) : (
            <ol>
              {leftStrengths.map((row, index) => (
                <li key={row.aspect}>
                  <span className="rank">0{index + 1}</span>
                  <span className="highlight-label">
                    {ASPECT_LABELS_VI[row.aspect]}
                    <small>A: {formatSignedPoints(row.leftNetScore)} vs B: {formatSignedPoints(row.rightNetScore)}</small>
                  </span>
                  <strong>{formatSignedPoints(row.deltaNetScore)}</strong>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="card highlight-card compare-strength-b">
          <p className="section-kicker">LỢI THẾ RÒNG CAO NHẤT</p>
          <h3>Thế mạnh của Máy B</h3>
          {rightStrengths.length === 0 ? (
            <p className="muted">Máy B chưa dẫn điểm khía cạnh nào rõ rệt hơn Máy A.</p>
          ) : (
            <ol>
              {rightStrengths.map((row, index) => (
                <li key={row.aspect}>
                  <span className="rank">0{index + 1}</span>
                  <span className="highlight-label">
                    {ASPECT_LABELS_VI[row.aspect]}
                    <small>B: {formatSignedPoints(row.rightNetScore)} vs A: {formatSignedPoints(row.leftNetScore)}</small>
                  </span>
                  <strong>+{Math.abs(row.deltaNetScore).toFixed(1).replace(".", ",")}</strong>
                </li>
              ))}
            </ol>
          )}
        </section>
      </section>

      <section className="compare-visual-grid">
        <RadarChart
          rows={comparisonRows}
          leftLabel={left.scrape.productTitle}
          rightLabel={right.scrape.productTitle}
          activeAspect={aspectFilter}
          onSelectAspect={handleAspectClick}
        />

        <section className="card compare-table-card">
          <div className="card-heading stacked-heading">
            <div>
              <p className="section-kicker">ĐỐI CHIẾU CHỈ SỐ</p>
              <h3>Bảng tổng quan 2 phiên</h3>
            </div>
            <div className="legend">
              <span><i className="legend-dot slot-a" />{left.scrape.productTitle}</span>
              <span><i className="legend-dot slot-b" />{right.scrape.productTitle}</span>
            </div>
          </div>
          <div className="compare-table-wrap">
            <table className="compare-table">
              <thead>
                <tr>
                  <th>Chỉ số</th>
                  <th><span className="compare-slot-badge slot-a">A</span> Máy A</th>
                  <th><span className="compare-slot-badge slot-b">B</span> Máy B</th>
                </tr>
              </thead>
              <tbody>
                {summaryRows.map((row) => (
                  <tr key={row.label}>
                    <td>{row.label}</td>
                    <td className={row.winner === "left" ? "winner-a" : ""}>{row.leftText}</td>
                    <td className={row.winner === "right" ? "winner-b" : ""}>{row.rightText}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </section>

      <section className="card compare-aspects-card">
        <div className="card-heading stacked-heading">
          <div>
            <p className="section-kicker">SO SÁNH CHI TIẾT</p>
            <h3>10 khía cạnh song song</h3>
          </div>
          <div className="compare-sort-tabs" role="group" aria-label="Sắp xếp khía cạnh">
            <button type="button" className={sortMode === "default" ? "active" : ""} onClick={() => setSortMode("default")}>10 khía cạnh</button>
            <button type="button" className={sortMode === "delta" ? "active" : ""} onClick={() => setSortMode("delta")}>Chênh lệch lớn nhất</button>
            <button type="button" className={sortMode === "left" ? "active" : ""} onClick={() => setSortMode("left")}>Máy A dẫn</button>
            <button type="button" className={sortMode === "right" ? "active" : ""} onClick={() => setSortMode("right")}>Máy B dẫn</button>
          </div>
        </div>
        <p className="muted">Bấm vào một khía cạnh để lọc nhanh review đối chiếu bên dưới.</p>

        <div className="compare-aspect-list">
          {sortedRows.map((row) => {
            const isActive = aspectFilter === row.aspect;
            return (
              <button
                type="button"
                key={row.aspect}
                className={`compare-aspect-item ${isActive ? "active" : ""}`}
                onClick={() => handleAspectClick(row.aspect)}
              >
                <div className="compare-aspect-top">
                  <span className="aspect-name">{ASPECT_LABELS_VI[row.aspect]}</span>
                  <span
                    className={`winner-pill ${
                      row.winner === "left" ? "slot-a" : row.winner === "right" ? "slot-b" : "tie"
                    }`}
                  >
                    {row.winner === "left"
                      ? `Máy A +${Math.abs(row.deltaNetScore).toFixed(1).replace(".", ",")}`
                      : row.winner === "right"
                        ? `Máy B +${Math.abs(row.deltaNetScore).toFixed(1).replace(".", ",")}`
                        : "Cân bằng"}
                  </span>
                </div>

                <div className="compare-bar-line">
                  <span className="compare-slot-badge slot-a">A</span>
                  <span className="stacked-bar" aria-label={`Máy A ${row.leftPositiveRate}% tích cực`}>
                    <i className="positive" style={{ width: `${row.leftPositiveRate}%` }} />
                    <i className="neutral" style={{ width: `${row.leftNeutralRate}%` }} />
                    <i className="negative" style={{ width: `${row.leftNegativeRate}%` }} />
                  </span>
                  <span className="compare-bar-metrics">
                    <b>{formatPercent(row.leftPositiveRate, 1)}</b>
                    <small>ròng {formatSignedPoints(row.leftNetScore)}</small>
                  </span>
                </div>

                <div className="compare-bar-line">
                  <span className="compare-slot-badge slot-b">B</span>
                  <span className="stacked-bar" aria-label={`Máy B ${row.rightPositiveRate}% tích cực`}>
                    <i className="positive" style={{ width: `${row.rightPositiveRate}%` }} />
                    <i className="neutral" style={{ width: `${row.rightNeutralRate}%` }} />
                    <i className="negative" style={{ width: `${row.rightNegativeRate}%` }} />
                  </span>
                  <span className="compare-bar-metrics">
                    <b>{formatPercent(row.rightPositiveRate, 1)}</b>
                    <small>ròng {formatSignedPoints(row.rightNetScore)}</small>
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      <section className="card compare-reviews-card">
        <div className="card-heading stacked-heading">
          <div>
            <p className="section-kicker">KIỂM CHỨNG ĐỐI CHIẾU</p>
            <h3>Review song song theo khía cạnh</h3>
          </div>
          <span className="count-pill">
            A: {leftFilteredReviews.length} · B: {rightFilteredReviews.length} review phù hợp
          </span>
        </div>

        <div className="filter-row compare-filter-row">
          <label>
            <span>Khía cạnh</span>
            <select
              value={aspectFilter}
              onChange={(event) => {
                setAspectFilter(event.target.value as AspectKey | "ALL");
                resetReviewLimits();
              }}
            >
              <option value="ALL">Tất cả khía cạnh</option>
              {SMARTPHONE_ASPECTS.map((aspect) => (
                <option key={aspect} value={aspect}>{ASPECT_LABELS_VI[aspect]}</option>
              ))}
            </select>
          </label>
          <label>
            <span>Cảm xúc</span>
            <select
              value={sentimentFilter}
              onChange={(event) => {
                setSentimentFilter(event.target.value as SentimentFilter);
                resetReviewLimits();
              }}
            >
              <option value="ALL">Tất cả cảm xúc</option>
              <option value="Positive">Tích cực</option>
              <option value="Neutral">Trung tính</option>
              <option value="Negative">Tiêu cực</option>
            </select>
          </label>
          <label className="search-field">
            <span>Tìm nội dung</span>
            <input
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                resetReviewLimits();
              }}
              placeholder="Ví dụ: pin, camera, nóng…"
            />
          </label>
        </div>

        <div className="compare-review-columns">
          <div className="compare-review-col">
            <div className="compare-col-heading">
              <span className="compare-slot-badge slot-a">A</span>
              <strong title={left.scrape.productTitle}>{left.scrape.productTitle}</strong>
              <small>{leftFilteredReviews.length} review</small>
            </div>
            <div className="review-list">
              {leftFilteredReviews.slice(0, leftReviewLimit).map((review, index) => (
                <CompareReviewItem key={`left-${index}-${review.comment.slice(0, 24)}`} review={review} selectedAspect={aspectFilter} />
              ))}
              {leftFilteredReviews.length === 0 && (
                <div className="no-results">Không có review phù hợp ở Máy A.</div>
              )}
            </div>
            {leftFilteredReviews.length > leftReviewLimit && (
              <button
                type="button"
                className="load-more"
                onClick={() => setLeftReviewLimit((value) => value + 5)}
              >
                Xem thêm {Math.min(5, leftFilteredReviews.length - leftReviewLimit)} review
              </button>
            )}
          </div>

          <div className="compare-review-col">
            <div className="compare-col-heading">
              <span className="compare-slot-badge slot-b">B</span>
              <strong title={right.scrape.productTitle}>{right.scrape.productTitle}</strong>
              <small>{rightFilteredReviews.length} review</small>
            </div>
            <div className="review-list">
              {rightFilteredReviews.slice(0, rightReviewLimit).map((review, index) => (
                <CompareReviewItem key={`right-${index}-${review.comment.slice(0, 24)}`} review={review} selectedAspect={aspectFilter} />
              ))}
              {rightFilteredReviews.length === 0 && (
                <div className="no-results">Không có review phù hợp ở Máy B.</div>
              )}
            </div>
            {rightFilteredReviews.length > rightReviewLimit && (
              <button
                type="button"
                className="load-more"
                onClick={() => setRightReviewLimit((value) => value + 5)}
              >
                Xem thêm {Math.min(5, rightFilteredReviews.length - rightReviewLimit)} review
              </button>
            )}
          </div>
        </div>
      </section>
    </>
  );
}

function CompareReviewItem({
  review,
  selectedAspect,
}: {
  review: BatchCommentAnalysis;
  selectedAspect: AspectKey | "ALL";
}) {
  const focus = selectedAspect === "ALL"
    ? review.results.find((prediction) => prediction.aspect === "GENERAL")
    : review.results.find((prediction) => prediction.aspect === selectedAspect);

  return (
    <article className="review-card">
      <p>{review.comment}</p>
      {focus && (
        <span className={`sentiment-chip ${sentimentClass[focus.sentiment]}`}>
          {selectedAspect === "ALL" ? "Đánh giá chung" : ASPECT_LABELS_VI[selectedAspect]}: {SENTIMENT_LABELS_VI[focus.sentiment]}
          {typeof focus.confidence === "number" && <small>{formatPercent(focus.confidence * 100, 1)}</small>}
        </span>
      )}
    </article>
  );
}
