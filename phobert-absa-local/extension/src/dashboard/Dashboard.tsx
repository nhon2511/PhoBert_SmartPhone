import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  AnalysisSnapshot,
  AspectKey,
  AspectSentimentResult,
  BatchCommentAnalysis,
} from "../shared/types";
import { SMARTPHONE_ASPECTS } from "../shared/types";
import {
  ASPECT_LABELS_VI,
  calculateAspectStats,
  calculateSentimentSummary,
  CONFIDENCE_THRESHOLDS,
  meetsConfidence,
  netSentimentScore,
  percent,
  SENTIMENT_LABELS_VI,
  type AspectStats,
} from "../shared/analysis";
import {
  ANALYSIS_HISTORY_STORAGE_KEY,
  clearAnalysisHistory,
  deleteAnalysisSnapshot,
  getAnalysisHistory,
  importAnalysisSnapshots,
  parseImportedSnapshots,
} from "../shared/analysis-history";
import { CompareView } from "./CompareView";
import {
  csvCell,
  downloadFile,
  fileName,
  formatDate,
  formatPercent,
  hostFromUrl,
  numberFormatter,
  printReport,
  sentimentClass,
} from "./format";

type SentimentFilter = "ALL" | AspectSentimentResult["sentiment"];
type DashboardViewMode = "single" | "compare";
type ReviewSortMode = "default" | "confidence-desc" | "confidence-asc" | "most-negative";

function buildCsv(snapshot: AnalysisSnapshot): string {
  const headers = [
    "Loại dữ liệu",
    "Sản phẩm",
    "URL",
    "Thời điểm quét",
    "Bình luận",
    "Lý do lọc spam",
    ...SMARTPHONE_ASPECTS.flatMap((aspect) => [
      `${ASPECT_LABELS_VI[aspect]} - Nhãn`,
      `${ASPECT_LABELS_VI[aspect]} - Độ tin cậy`,
    ]),
  ];
  const common = [snapshot.scrape.productTitle, snapshot.scrape.url, snapshot.capturedAt];
  const rows = snapshot.result.results.map((analysis) => {
    const byAspect = new Map(analysis.results.map((entry) => [entry.aspect, entry]));
    return [
      "Review sạch",
      ...common,
      analysis.comment,
      "",
      ...SMARTPHONE_ASPECTS.flatMap((aspect) => {
        const prediction = byAspect.get(aspect);
        return [
          prediction ? SENTIMENT_LABELS_VI[prediction.sentiment] : "",
          prediction?.confidence === undefined ? "" : `${(prediction.confidence * 100).toFixed(1)}%`,
        ];
      }),
    ];
  });
  for (const spam of snapshot.result.spam_comments) {
    rows.push([
      "Spam / nghi ngờ",
      ...common,
      spam.comment,
      spam.reason,
      ...SMARTPHONE_ASPECTS.flatMap(() => ["", ""]),
    ]);
  }
  return `\ufeff${[headers, ...rows].map((row) => row.map((value) => csvCell(value)).join(",")).join("\n")}`;
}

function countHistory(history: AnalysisSnapshot[]) {
  return history.reduce((total, item) => ({
    scanned: total.scanned + item.result.total_comments,
    clean: total.clean + item.result.results.length,
    spam: total.spam + item.result.spam_count,
  }), { scanned: 0, clean: 0, spam: 0 });
}

function pickDefaultCounterpart(
  history: AnalysisSnapshot[],
  primary: AnalysisSnapshot | null,
): AnalysisSnapshot | null {
  if (!primary) return null;
  const distinctTitle = history.find(
    (item) => item.id !== primary.id && item.scrape.productTitle.trim() !== primary.scrape.productTitle.trim(),
  );
  return distinctTitle ?? history.find((item) => item.id !== primary.id) ?? null;
}

function getReviewConfidence(
  analysis: BatchCommentAnalysis,
  aspectFilter: AspectKey | "ALL",
  minConfidence: number,
): number {
  const aspectPrediction = aspectFilter === "ALL"
    ? undefined
    : analysis.results.find((prediction) => prediction.aspect === aspectFilter);
  if (aspectPrediction) {
    return typeof aspectPrediction.confidence === "number" ? aspectPrediction.confidence : 0;
  }
  const qualified = analysis.results.filter((prediction) => meetsConfidence(prediction, minConfidence));
  const confidences = qualified
    .map((prediction) => prediction.confidence)
    .filter((value): value is number => typeof value === "number");
  if (confidences.length === 0) return 0;
  return confidences.reduce((sum, value) => sum + value, 0) / confidences.length;
}

function countNegativePredictions(analysis: BatchCommentAnalysis, minConfidence: number): number {
  return analysis.results.filter(
    (prediction) => meetsConfidence(prediction, minConfidence) && prediction.sentiment === "Negative",
  ).length;
}

export function Dashboard() {
  const [history, setHistory] = useState<AnalysisSnapshot[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<DashboardViewMode>("single");
  const [compareLeftId, setCompareLeftId] = useState<string | null>(null);
  const [compareRightId, setCompareRightId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [minConfidence, setMinConfidence] = useState<number>(0);
  const [aspectFilter, setAspectFilter] = useState<AspectKey | "ALL">("ALL");
  const [sentimentFilter, setSentimentFilter] = useState<SentimentFilter>("ALL");
  const [reviewSort, setReviewSort] = useState<ReviewSortMode>("default");
  const [query, setQuery] = useState("");
  const [reviewLimit, setReviewLimit] = useState(20);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadHistory = useCallback(async () => {
    try {
      const snapshots = await getAnalysisHistory();
      setHistory(snapshots);
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Không thể đọc lịch sử phân tích.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHistory();
    const listener = (changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
      if (areaName === "local" && changes[ANALYSIS_HISTORY_STORAGE_KEY]) void loadHistory();
    };
    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
  }, [loadHistory]);

  const selected = useMemo(
    () => history.find((item) => item.id === selectedId) ?? history[0] ?? null,
    [history, selectedId],
  );
  const compareLeft = useMemo(
    () => history.find((item) => item.id === compareLeftId) ?? selected ?? history[0] ?? null,
    [compareLeftId, history, selected],
  );
  const compareRight = useMemo(() => {
    const candidate = history.find((item) => item.id === compareRightId && item.id !== compareLeft?.id);
    return candidate ?? pickDefaultCounterpart(history, compareLeft);
  }, [compareLeft, compareRightId, history]);
  const historyTotals = useMemo(() => countHistory(history), [history]);
  const totalPredictions = useMemo(
    () => (selected ? selected.result.results.reduce((sum, item) => sum + item.results.length, 0) : 0),
    [selected],
  );
  const aspectStats = useMemo(
    () => selected ? calculateAspectStats(selected.result.results, minConfidence) : [],
    [minConfidence, selected],
  );
  const sentimentSummary = useMemo(
    () => selected ? calculateSentimentSummary(selected.result.results, minConfidence) : null,
    [minConfidence, selected],
  );
  const strongAspects = useMemo(
    () => [...aspectStats]
      .sort((left, right) => netSentimentScore(right) - netSentimentScore(left) || right.positive - left.positive)
      .slice(0, 3),
    [aspectStats],
  );
  const concernAspects = useMemo(
    () => [...aspectStats]
      .sort((left, right) => netSentimentScore(left) - netSentimentScore(right) || right.negative - left.negative)
      .slice(0, 3),
    [aspectStats],
  );
  const filteredReviews = useMemo(() => {
    if (!selected) return [];
    const normalizedQuery = query.trim().toLocaleLowerCase("vi");
    const matching = selected.result.results.filter((analysis) => {
      const aspectPrediction = aspectFilter === "ALL"
        ? undefined
        : analysis.results.find((prediction) => prediction.aspect === aspectFilter);
      const applicablePredictions = (aspectPrediction ? [aspectPrediction] : analysis.results)
        .filter((prediction) => meetsConfidence(prediction, minConfidence));
      if (applicablePredictions.length === 0) return false;
      const matchesSentiment = sentimentFilter === "ALL"
        || applicablePredictions.some((prediction) => prediction.sentiment === sentimentFilter);
      const matchesQuery = !normalizedQuery || analysis.comment.toLocaleLowerCase("vi").includes(normalizedQuery);
      return matchesSentiment && matchesQuery;
    });

    if (reviewSort === "confidence-desc") {
      return [...matching].sort(
        (a, b) => getReviewConfidence(b, aspectFilter, minConfidence) - getReviewConfidence(a, aspectFilter, minConfidence),
      );
    }
    if (reviewSort === "confidence-asc") {
      return [...matching].sort(
        (a, b) => getReviewConfidence(a, aspectFilter, minConfidence) - getReviewConfidence(b, aspectFilter, minConfidence),
      );
    }
    if (reviewSort === "most-negative") {
      return [...matching].sort(
        (a, b) => countNegativePredictions(b, minConfidence) - countNegativePredictions(a, minConfidence),
      );
    }
    return matching;
  }, [aspectFilter, minConfidence, query, reviewSort, selected, sentimentFilter]);

  function resetReviewLimit() {
    setReviewLimit(20);
  }

  async function removeSnapshot(id: string) {
    if (!window.confirm("Xóa lần quét này khỏi lịch sử Dashboard?")) return;
    const next = await deleteAnalysisSnapshot(id);
    setHistory(next);
    if (selectedId === id) setSelectedId(next[0]?.id ?? null);
    if (compareLeftId === id) setCompareLeftId(null);
    if (compareRightId === id) setCompareRightId(null);
  }

  async function clearHistory() {
    if (!window.confirm("Xóa toàn bộ lịch sử phân tích đã lưu trên trình duyệt này?")) return;
    await clearAnalysisHistory();
    setHistory([]);
    setSelectedId(null);
    setCompareLeftId(null);
    setCompareRightId(null);
  }

  function selectSnapshot(id: string) {
    setSelectedId(id);
    setMinConfidence(0);
    setAspectFilter("ALL");
    setSentimentFilter("ALL");
    setReviewSort("default");
    setQuery("");
    resetReviewLimit();
  }

  function triggerImport() {
    fileInputRef.current?.click();
  }

  async function handleImportFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    try {
      const imported: AnalysisSnapshot[] = [];
      for (const file of Array.from(files)) {
        const text = await file.text();
        imported.push(...parseImportedSnapshots(text));
      }
      const next = await importAnalysisSnapshots(imported);
      setHistory(next);
      setError(null);
      setNotice(`Đã nhập thành công ${imported.length} phiên phân tích từ tệp JSON.`);
      if (viewMode === "single" && imported[0]) {
        selectSnapshot(imported[0].id);
      }
    } catch (caught) {
      setNotice(null);
      setError(caught instanceof Error ? caught.message : "Không thể nhập tệp JSON.");
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  function openCompareWith(primaryId?: string) {
    const leftSnapshot = history.find((item) => item.id === (primaryId ?? selected?.id)) ?? history[0] ?? null;
    const currentRight = history.find((item) => item.id === compareRightId && item.id !== leftSnapshot?.id);
    const rightSnapshot = currentRight ?? pickDefaultCounterpart(history, leftSnapshot);
    setCompareLeftId(leftSnapshot?.id ?? null);
    setCompareRightId(rightSnapshot?.id ?? null);
    setViewMode("compare");
  }

  function handleSelectCompareLeft(id: string) {
    if (id === compareRight?.id) {
      setCompareLeftId(id);
      setCompareRightId(compareLeft?.id ?? null);
      return;
    }
    setCompareLeftId(id);
  }

  function handleSelectCompareRight(id: string) {
    if (id === compareLeft?.id) {
      setCompareRightId(id);
      setCompareLeftId(compareRight?.id ?? null);
      return;
    }
    setCompareRightId(id);
  }

  function handleSwapCompare() {
    if (!compareLeft || !compareRight) return;
    setCompareLeftId(compareRight.id);
    setCompareRightId(compareLeft.id);
  }

  function openSingleFromCompare(id: string) {
    selectSnapshot(id);
    setViewMode("single");
  }

  if (loading) {
    return <main className="dashboard-loading">Đang tải Dashboard…</main>;
  }

  return (
    <main className="dashboard-shell">
      <aside className="history-sidebar">
        <div className="brand">
          <span className="brand-mark">AI</span>
          <div>
            <p>PHOBERT ABSA</p>
            <h1>Review Dashboard</h1>
          </div>
        </div>

        <section className="history-summary" aria-label="Tổng quan lịch sử">
          <span>LỊCH SỬ CỤC BỘ</span>
          <strong>{history.length} lần quét</strong>
          <small>{numberFormatter.format(historyTotals.clean)} review sạch · {numberFormatter.format(historyTotals.spam)} spam đã lọc</small>
        </section>

        <div className="mode-switch" role="tablist" aria-label="Chế độ Dashboard">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "single"}
            className={viewMode === "single" ? "active" : ""}
            onClick={() => setViewMode("single")}
          >
            Chi tiết 1 máy
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "compare"}
            className={viewMode === "compare" ? "active" : ""}
            onClick={() => openCompareWith()}
          >
            So sánh 2 máy
            <span className="mode-badge">{history.length < 2 ? `${history.length}/2` : "⇄"}</span>
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          multiple
          hidden
          onChange={(event) => void handleImportFiles(event.target.files)}
        />
        <button type="button" className="sidebar-import-button" onClick={triggerImport}>
          ↑ Nhập JSON
        </button>

        <div className="history-heading">
          <h2>Phiên phân tích</h2>
          {history.length > 0 && (
            <button className="text-button danger" type="button" onClick={() => void clearHistory()}>
              Xóa tất cả
            </button>
          )}
        </div>
        {viewMode === "compare" && history.length >= 2 && (
          <p className="sidebar-compare-hint">Bấm một phiên để gán nhanh làm Máy B</p>
        )}

        <div className="history-list">
          {history.length === 0 ? (
            <div className="history-empty">Chưa có phiên phân tích. Hãy mở extension trên một trang sản phẩm và bấm quét.</div>
          ) : history.map((snapshot) => {
            const isSingleActive = viewMode === "single" && snapshot.id === selected?.id;
            const isCompareLeft = viewMode === "compare" && snapshot.id === compareLeft?.id;
            const isCompareRight = viewMode === "compare" && snapshot.id === compareRight?.id;
            const itemClasses = [
              "history-item",
              isSingleActive ? "active" : "",
              isCompareLeft ? "compare-a" : "",
              isCompareRight ? "compare-b" : "",
            ].filter(Boolean).join(" ");

            return (
              <button
                type="button"
                className={itemClasses}
                onClick={() => {
                  if (viewMode === "compare") {
                    if (snapshot.id === compareLeft?.id || snapshot.id === compareRight?.id) return;
                    if (compareLeft) setCompareLeftId(compareLeft.id);
                    setCompareRightId(snapshot.id);
                    return;
                  }
                  selectSnapshot(snapshot.id);
                }}
                key={snapshot.id}
              >
                <div className="history-item-top">
                  <span className="history-source">{hostFromUrl(snapshot.scrape.url)}</span>
                  {isCompareLeft && <span className="compare-slot-badge slot-a">Máy A</span>}
                  {isCompareRight && <span className="compare-slot-badge slot-b">Máy B</span>}
                </div>
                <strong>{snapshot.scrape.productTitle}</strong>
                <span>{formatDate(snapshot.capturedAt)}</span>
                <small>{snapshot.result.results.length} sạch · {snapshot.result.spam_count} spam</small>
              </button>
            );
          })}
        </div>

        <p className="local-note">Dữ liệu chỉ được giữ trong bộ nhớ cục bộ của extension (tối đa 10 phiên gần nhất).</p>
      </aside>

      <section className="dashboard-content">
        {error && <div className="error-banner" role="alert">Không thể thực hiện: {error}</div>}
        {notice && (
          <div className="success-banner" role="status">
            <span>{notice}</span>
            <button type="button" aria-label="Đóng thông báo" onClick={() => setNotice(null)}>×</button>
          </div>
        )}

        {viewMode === "compare" ? (
          <CompareView
            history={history}
            left={compareLeft}
            right={compareRight}
            onSelectLeft={handleSelectCompareLeft}
            onSelectRight={handleSelectCompareRight}
            onSwap={handleSwapCompare}
            onOpenSingle={openSingleFromCompare}
            onBackToSingle={() => setViewMode("single")}
            onImportClick={triggerImport}
          />
        ) : !selected ? (
          <EmptyDashboard onImportClick={triggerImport} />
        ) : (
          <>
            <div className="print-report-meta">
              <span><strong>Báo cáo phân tích PhoBERT ABSA</strong> · Xuất lúc {formatDate(new Date().toISOString())}</span>
              <span>
                Ngưỡng tin cậy: {minConfidence > 0 ? `≥ ${Math.round(minConfidence * 100)}%` : "Tất cả dự đoán"}
              </span>
            </div>

            <header className="dashboard-header">
              <div>
                <p className="eyebrow">PHIÊN ĐANG XEM · {hostFromUrl(selected.scrape.url)}</p>
                <h2>{selected.scrape.productTitle}</h2>
                <div className="metadata">
                  <span>Quét lúc {formatDate(selected.capturedAt)}</span>
                  <span>•</span>
                  <a href={selected.scrape.url} target="_blank" rel="noreferrer">Mở trang nguồn ↗</a>
                  <span>•</span>
                  <span>{selected.source === "in-page" ? "Từ bảng nhanh trên trang" : "Từ popup extension"}</span>
                </div>
              </div>
              <div className="header-actions">
                {history.length >= 2 && (
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => openCompareWith(selected.id)}
                  >
                    So sánh máy này
                  </button>
                )}
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => printReport(`Bao-cao-ABSA-${fileName(selected.scrape.productTitle)}`)}
                >
                  Xuất PDF
                </button>
                <button type="button" className="secondary-button" onClick={() => downloadFile(
                  `${fileName(selected.scrape.productTitle)}-absa.json`,
                  JSON.stringify({ exportedAt: new Date().toISOString(), snapshot: selected }, null, 2),
                  "application/json;charset=utf-8",
                )}>Xuất JSON</button>
                <button type="button" className="primary-button" onClick={() => downloadFile(
                  `${fileName(selected.scrape.productTitle)}-absa.csv`,
                  buildCsv(selected),
                  "text/csv;charset=utf-8",
                )}>Xuất CSV</button>
                <button type="button" className="icon-button" title="Xóa phiên này" aria-label="Xóa phiên này" onClick={() => void removeSnapshot(selected.id)}>×</button>
              </div>
            </header>

            <section className="metric-grid" aria-label="Chỉ số tổng quan">
              <MetricCard label="Tổng bình luận quét" value={numberFormatter.format(selected.result.total_comments)} caption="Trước khi lọc spam" icon="◫" />
              <MetricCard label="Review sạch" value={numberFormatter.format(selected.result.results.length)} caption={`${formatPercent(percent(selected.result.results.length, selected.result.total_comments))} dữ liệu đầu vào`} tone="green" icon="✓" />
              <MetricCard label="Spam / nghi ngờ" value={numberFormatter.format(selected.result.spam_count)} caption={`${formatPercent(percent(selected.result.spam_count, selected.result.total_comments), 1)} đã tách riêng`} tone="red" icon="!" />
              <MetricCard label="Độ tin cậy TB" value={formatPercent((sentimentSummary?.averageConfidence ?? 0) * 100, 1)} caption="Trên các dự đoán đang giữ" tone="blue" icon="◎" />
            </section>

            <section className="card confidence-bar" aria-label="Bộ lọc độ tin cậy dự đoán">
              <div className="confidence-bar-info">
                <strong>Lọc ngưỡng độ tin cậy PhoBERT</strong>
                <span>
                  Đang giữ {numberFormatter.format(sentimentSummary?.total ?? 0)} / {numberFormatter.format(totalPredictions)} dự đoán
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
                      resetReviewLimit();
                    }}
                  >
                    {threshold === 0 ? "Tất cả" : `≥ ${Math.round(threshold * 100)}%`}
                  </button>
                ))}
              </div>
            </section>

            <section className="dashboard-grid overview-grid">
              {sentimentSummary && <SentimentDonut summary={sentimentSummary} />}
              <section className="card score-card">
                <div className="card-heading">
                  <div>
                    <p className="section-kicker">CHỈ SỐ CẢM NHẬN RÒNG</p>
                    <h3>{formatPercent(netSentimentScore(sentimentSummary!), 1)}</h3>
                  </div>
                  <span className={netSentimentScore(sentimentSummary!) >= 0 ? "score-badge positive" : "score-badge negative"}>
                    {netSentimentScore(sentimentSummary!) >= 0 ? "Nghiêng tích cực" : "Cần lưu ý"}
                  </span>
                </div>
                <p className="muted">Tính bằng tỷ lệ dự đoán tích cực trừ tỷ lệ tiêu cực; không phải điểm đánh giá sao của sàn.</p>
                <div className="score-scale" aria-label="Thang cảm nhận ròng">
                  <span className="score-negative" />
                  <span className="score-neutral" />
                  <span className="score-positive" />
                  <i style={{ left: `${Math.max(2, Math.min(98, (netSentimentScore(sentimentSummary!) + 100) / 2))}%` }} />
                </div>
                <div className="score-labels"><span>-100</span><span>0</span><span>+100</span></div>
              </section>
            </section>

            <section className="insight-grid">
              <AspectHighlight title="Điểm có tín hiệu tích cực" subtitle="Xếp theo cảm nhận ròng" stats={strongAspects} variant="positive" />
              <AspectHighlight title="Điểm cần xem kỹ" subtitle="Xếp theo cảm nhận ròng thấp" stats={concernAspects} variant="negative" />
              <section className="card data-note">
                <p className="section-kicker">CÁCH ĐỌC DỮ LIỆU</p>
                <h3>Phân bố dự đoán, không phải lượt đề cập</h3>
                <p>PhoBERT hiện dự đoán cả 10 khía cạnh cho mỗi review sạch. Vì vậy, biểu đồ cho biết cảm xúc mô hình dự đoán theo từng khía cạnh, chưa chứng minh khía cạnh đó thực sự xuất hiện trong câu.</p>
              </section>
            </section>

            <section className="card aspect-card">
              <div className="card-heading stacked-heading">
                <div>
                  <p className="section-kicker">10 KHÍA CẠNH</p>
                  <h3>Phân bố cảm xúc dự đoán</h3>
                </div>
                <div className="legend" aria-label="Chú giải biểu đồ">
                  <span><i className="legend-dot positive" />Tích cực</span>
                  <span><i className="legend-dot neutral" />Trung tính</span>
                  <span><i className="legend-dot negative" />Tiêu cực</span>
                </div>
              </div>
              <p className="muted">Bấm một hàng để lọc danh sách review theo nhãn dự đoán của khía cạnh đó.</p>
              <AspectBars stats={aspectStats} activeAspect={aspectFilter} onSelect={(aspect) => {
                setAspectFilter(aspect);
                resetReviewLimit();
              }} />
            </section>

            <section className="card explorer-card">
              <div className="card-heading stacked-heading">
                <div>
                  <p className="section-kicker">KIỂM CHỨNG DỮ LIỆU</p>
                  <h3>Khám phá review sạch</h3>
                </div>
                <span className="count-pill">{numberFormatter.format(filteredReviews.length)} / {numberFormatter.format(selected.result.results.length)} review</span>
              </div>
              <div className="filter-row">
                <label>
                  <span>Khía cạnh</span>
                  <select value={aspectFilter} onChange={(event) => {
                    setAspectFilter(event.target.value as AspectKey | "ALL");
                    resetReviewLimit();
                  }}>
                    <option value="ALL">Tất cả khía cạnh</option>
                    {SMARTPHONE_ASPECTS.map((aspect) => <option key={aspect} value={aspect}>{ASPECT_LABELS_VI[aspect]}</option>)}
                  </select>
                </label>
                <label>
                  <span>Cảm xúc</span>
                  <select value={sentimentFilter} onChange={(event) => {
                    setSentimentFilter(event.target.value as SentimentFilter);
                    resetReviewLimit();
                  }}>
                    <option value="ALL">Tất cả cảm xúc</option>
                    <option value="Positive">Tích cực</option>
                    <option value="Neutral">Trung tính</option>
                    <option value="Negative">Tiêu cực</option>
                  </select>
                </label>
                <label>
                  <span>Sắp xếp</span>
                  <select value={reviewSort} onChange={(event) => {
                    setReviewSort(event.target.value as ReviewSortMode);
                    resetReviewLimit();
                  }}>
                    <option value="default">Thứ tự quét</option>
                    <option value="confidence-desc">Độ tin cậy cao nhất</option>
                    <option value="confidence-asc">Độ tin cậy thấp nhất</option>
                    <option value="most-negative">Nhiều khía cạnh tiêu cực</option>
                  </select>
                </label>
                <label className="search-field">
                  <span>Tìm nội dung</span>
                  <input value={query} onChange={(event) => {
                    setQuery(event.target.value);
                    resetReviewLimit();
                  }} placeholder="Ví dụ: pin, camera…" />
                </label>
              </div>
              <p className="filter-note">
                {aspectFilter === "ALL"
                  ? "Khi chưa chọn khía cạnh, bộ lọc cảm xúc giữ review có ít nhất một dự đoán phù hợp."
                  : `Đang xem nhãn dự đoán cho “${ASPECT_LABELS_VI[aspectFilter]}”.`}
              </p>
              <div className="review-list">
                {filteredReviews.slice(0, reviewLimit).map((review, index) => (
                  <ReviewCard key={`${review.comment}-${index}`} review={review} selectedAspect={aspectFilter} />
                ))}
                {filteredReviews.length === 0 && <div className="no-results">Không có review phù hợp với bộ lọc hiện tại.</div>}
              </div>
              {filteredReviews.length > reviewLimit && (
                <button className="load-more" type="button" onClick={() => setReviewLimit((value) => value + 20)}>
                  Xem thêm {Math.min(20, filteredReviews.length - reviewLimit)} review
                </button>
              )}
            </section>

            <SpamEvidence snapshot={selected} />
          </>
        )}
      </section>
    </main>
  );
}

function EmptyDashboard({ onImportClick }: { onImportClick: () => void }) {
  return (
    <section className="empty-dashboard">
      <div className="empty-icon">◌</div>
      <p className="eyebrow">CHƯA CÓ DỮ LIỆU</p>
      <h2>Dashboard sẽ tự nhận kết quả từ extension</h2>
      <p>Trên trang sản phẩm, mở popup hoặc bảng ABSA bên phải rồi chọn “Phân tích”. Kết quả sẽ xuất hiện tại đây và được lưu cục bộ để bạn đối chiếu, lọc review và xuất báo cáo.</p>
      <ol>
        <li>Mở một trang sản phẩm smartphone có review.</li>
        <li>Bấm <strong>Quét &amp; Phân tích</strong> trong extension.</li>
        <li>Quay lại Dashboard để xem chi tiết.</li>
      </ol>
      <div className="empty-actions">
        <button type="button" className="primary-button" onClick={onImportClick}>
          ↑ Nhập tệp JSON đã lưu
        </button>
      </div>
    </section>
  );
}

function MetricCard({ label, value, caption, tone = "default", icon }: {
  label: string;
  value: string;
  caption: string;
  tone?: "default" | "green" | "red" | "blue";
  icon: string;
}) {
  return (
    <section className={`metric-card ${tone}`}>
      <div className="metric-icon">{icon}</div>
      <p>{label}</p>
      <strong>{value}</strong>
      <small>{caption}</small>
    </section>
  );
}

function SentimentDonut({ summary }: { summary: ReturnType<typeof calculateSentimentSummary> }) {
  const positive = percent(summary.positive, summary.total, 2);
  const neutral = percent(summary.neutral, summary.total, 2);
  const negative = percent(summary.negative, summary.total, 2);
  const positiveEnd = positive;
  const neutralEnd = positive + neutral;
  const conic = `conic-gradient(#16a34a 0 ${positiveEnd}%, #94a3b8 ${positiveEnd}% ${neutralEnd}%, #dc2626 ${neutralEnd}% 100%)`;
  return (
    <section className="card donut-card">
      <div>
        <p className="section-kicker">TOÀN BỘ DỰ ĐOÁN</p>
        <h3>Cán cân cảm xúc</h3>
        <p className="muted">{numberFormatter.format(summary.total)} dự đoán trên review sạch</p>
      </div>
      <div className="donut-area">
        <div className="donut" style={{ background: conic }} aria-label="Biểu đồ tròn cảm xúc">
          <div><strong>{formatPercent(positive)}</strong><span>tích cực</span></div>
        </div>
        <dl className="sentiment-list">
          <div><dt><i className="legend-dot positive" />Tích cực</dt><dd>{formatPercent(positive, 1)}</dd></div>
          <div><dt><i className="legend-dot neutral" />Trung tính</dt><dd>{formatPercent(neutral, 1)}</dd></div>
          <div><dt><i className="legend-dot negative" />Tiêu cực</dt><dd>{formatPercent(negative, 1)}</dd></div>
        </dl>
      </div>
    </section>
  );
}

function AspectHighlight({ title, subtitle, stats, variant }: {
  title: string;
  subtitle: string;
  stats: AspectStats[];
  variant: "positive" | "negative";
}) {
  return (
    <section className={`card highlight-card ${variant}`}>
      <p className="section-kicker">{subtitle}</p>
      <h3>{title}</h3>
      <ol>
        {stats.map((stat, index) => {
          const rate = variant === "positive" ? percent(stat.positive, stat.total, 1) : percent(stat.negative, stat.total, 1);
          return (
            <li key={stat.aspect}>
              <span className="rank">0{index + 1}</span>
              <span className="highlight-label">{ASPECT_LABELS_VI[stat.aspect]}<small>{formatPercent(netSentimentScore(stat), 1)} ròng</small></span>
              <strong>{formatPercent(rate, 1)}</strong>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function AspectBars({ stats, activeAspect, onSelect }: {
  stats: AspectStats[];
  activeAspect: AspectKey | "ALL";
  onSelect: (aspect: AspectKey | "ALL") => void;
}) {
  return (
    <div className="aspect-bars">
      {stats.map((stat) => {
        const isActive = activeAspect === stat.aspect;
        const positive = percent(stat.positive, stat.total, 2);
        const neutral = percent(stat.neutral, stat.total, 2);
        const negative = percent(stat.negative, stat.total, 2);
        return (
          <button type="button" key={stat.aspect} className={`aspect-bar-row ${isActive ? "active" : ""}`} onClick={() => onSelect(isActive ? "ALL" : stat.aspect)}>
            <span className="aspect-name">{ASPECT_LABELS_VI[stat.aspect]}</span>
            <span className="stacked-bar" aria-label={`${positive}% tích cực, ${neutral}% trung tính, ${negative}% tiêu cực`}>
              <i className="positive" style={{ width: `${positive}%` }} />
              <i className="neutral" style={{ width: `${neutral}%` }} />
              <i className="negative" style={{ width: `${negative}%` }} />
            </span>
            <span className="aspect-values"><b>{formatPercent(positive)}</b><span>{formatPercent(neutral)}</span><em>{formatPercent(negative)}</em></span>
          </button>
        );
      })}
    </div>
  );
}

function ReviewCard({ review, selectedAspect }: { review: BatchCommentAnalysis; selectedAspect: AspectKey | "ALL" }) {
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
      <details>
        <summary>Xem 10 nhãn dự đoán</summary>
        <div className="prediction-chips">
          {review.results.map((prediction) => (
            <span key={prediction.aspect} className={`prediction-chip ${sentimentClass[prediction.sentiment]}`}>
              {ASPECT_LABELS_VI[prediction.aspect]} · {SENTIMENT_LABELS_VI[prediction.sentiment]}
              {typeof prediction.confidence === "number" ? ` (${formatPercent(prediction.confidence * 100, 0)})` : ""}
            </span>
          ))}
        </div>
      </details>
    </article>
  );
}

function SpamEvidence({ snapshot }: { snapshot: AnalysisSnapshot }) {
  const spam = snapshot.result.spam_comments;
  return (
    <section className="card spam-card">
      <div className="card-heading stacked-heading">
        <div>
          <p className="section-kicker">MINH CHỨNG LỌC NHIỄU</p>
          <h3>Spam / review nghi ngờ</h3>
        </div>
        <span className="spam-count">{spam.length} đã tách</span>
      </div>
      {spam.length === 0 ? (
        <p className="muted">Không có bình luận nào bị bộ lọc spam đánh dấu trong phiên quét này.</p>
      ) : (
        <div className="spam-list">
          {spam.map((item, index) => (
            <article key={`${item.comment}-${index}`}>
              <p>{item.comment}</p>
              <small>{item.reason}</small>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
