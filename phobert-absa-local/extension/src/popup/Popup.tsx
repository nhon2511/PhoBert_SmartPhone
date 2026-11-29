import { useEffect, useState } from "react";
import type {
  AspectKey,
  BatchAnalyzeResponse,
  ExtensionMessage,
  ScrapeResult,
} from "../shared/types";
import { SMARTPHONE_ASPECTS } from "../shared/types";
import { createAnalysisSnapshot } from "../shared/analysis-history";
import { AspectBars } from "./AspectBars";
import { ReviewList } from "./ReviewList";

interface MessageResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

const DEFAULT_API_URL = "http://localhost:8000";

export function Popup() {
  const [loading, setLoading] = useState(false);
  const [statusText, setStatusText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [scrapeInfo, setScrapeInfo] = useState<ScrapeResult | null>(null);
  const [result, setResult] = useState<BatchAnalyzeResponse | null>(null);
  const [selectedAspect, setSelectedAspect] = useState<AspectKey | "ALL">("ALL");
  const [activeTab, setActiveTab] = useState<"aspects" | "reviews">("aspects");
  const [showSettings, setShowSettings] = useState(false);
  const [apiUrl, setApiUrl] = useState(DEFAULT_API_URL);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function restoreState() {
      const stored = await chrome.storage.local.get("apiBaseUrl");
      if (!cancelled && typeof stored.apiBaseUrl === "string") setApiUrl(stored.apiBaseUrl);

      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.url || !chrome.storage.session) return;

      const key = `analysis:${tab.url}`;
      const cached = await chrome.storage.session.get(key);
      const saved = cached[key] as { scrapeInfo?: ScrapeResult; result?: BatchAnalyzeResponse } | undefined;
      if (!cancelled && saved?.result && saved.scrapeInfo) {
        setScrapeInfo(saved.scrapeInfo);
        setResult(saved.result);
      }
    }

    restoreState().catch(() => {
      // The popup remains usable when session storage is unavailable.
    });
    return () => { cancelled = true; };
  }, []);

  async function saveApiUrl() {
    const normalized = (apiUrl.trim() || DEFAULT_API_URL).replace(/\/+$/, "");
    await chrome.storage.local.set({ apiBaseUrl: normalized });
    setApiUrl(normalized);
    setShowSettings(false);
  }

  async function analyzeCurrentPage() {
    setLoading(true);
    setError(null);
    setSaveNotice(null);
    setStatusText("Đang thu thập bình luận từ trang...");

    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) throw new Error("Không tìm thấy tab đang mở.");

      const scrapeMessage: ExtensionMessage = { type: "SCRAPE_REVIEWS", autoExpand: true };
      const scrapeResponse = await chrome.tabs.sendMessage(tab.id, scrapeMessage) as MessageResult<ScrapeResult>;
      if (!scrapeResponse?.ok || !scrapeResponse.data) {
        throw new Error(scrapeResponse?.error || "Không đọc được trang. Hãy tải lại trang rồi thử lại.");
      }

      const scraped = scrapeResponse.data;
      setScrapeInfo(scraped);
      if (scraped.comments.length === 0) {
        throw new Error("Không tìm thấy bình luận. Hãy mở trang sản phẩm có review hoặc bôi đen các bình luận trước khi bấm phân tích.");
      }

      setStatusText(`Đã quét ${scraped.comments.length} bình luận. Đang gửi tới PhoBERT...`);
      const analyzeMessage: ExtensionMessage = {
        type: "ANALYZE_BATCH",
        apiUrl,
        payload: { comments: scraped.comments, aspects: [...SMARTPHONE_ASPECTS] },
      };
      const analyzeResponse = await chrome.runtime.sendMessage(analyzeMessage) as MessageResult<BatchAnalyzeResponse>;
      if (!analyzeResponse?.ok || !analyzeResponse.data) {
        throw new Error(analyzeResponse?.error || "Backend không trả về kết quả phân tích.");
      }

      setResult(analyzeResponse.data);
      setSelectedAspect("ALL");
      setActiveTab("aspects");

      try {
        const saveResponse = await chrome.runtime.sendMessage({
          type: "SAVE_ANALYSIS",
          snapshot: createAnalysisSnapshot(scraped, analyzeResponse.data, "popup"),
        }) as MessageResult<never>;
        if (!saveResponse?.ok) {
          setSaveNotice("Đã có kết quả nhưng chưa lưu được vào Dashboard. Hãy thử lại sau.");
        }
      } catch {
        setSaveNotice("Đã có kết quả nhưng chưa lưu được vào Dashboard. Hãy thử lại sau.");
      }

      if (tab.url && chrome.storage.session) {
        await chrome.storage.session.set({
          [`analysis:${tab.url}`]: { scrapeInfo: scraped, result: analyzeResponse.data },
        });
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Đã xảy ra lỗi không xác định.");
    } finally {
      setLoading(false);
      setStatusText("");
    }
  }

  async function openDashboard() {
    try {
      const response = await chrome.runtime.sendMessage({ type: "OPEN_DASHBOARD" }) as MessageResult<never>;
      if (!response?.ok) throw new Error(response?.error || "Không thể mở dashboard.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Không thể mở dashboard.");
    }
  }

  function selectAspect(aspect: AspectKey | "ALL") {
    setSelectedAspect(aspect);
    if (aspect !== "ALL") setActiveTab("reviews");
  }

  const cleanCount = result?.results.length ?? 0;

  return (
    <main style={{ width: 400, minHeight: 480, boxSizing: "border-box", padding: 14, background: "#f8fafc", color: "#0f172a", fontFamily: "system-ui, sans-serif" }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
        <div>
          <div style={{ color: "#1d4ed8", fontSize: 14, fontWeight: 700 }}>Smartphone ABSA Analyzer</div>
          <div style={{ color: "#64748b", fontSize: 10.5 }}>PhoBERT · Phân tích review và lọc spam</div>
        </div>
        <button type="button" onClick={() => setShowSettings((visible) => !visible)} title="Cấu hình FastAPI" style={{ padding: "5px 8px", border: "1px solid #cbd5e1", borderRadius: 6, background: "#fff", cursor: "pointer", fontSize: 11 }}>
          ⚙ API
        </button>
      </header>

      {showSettings && (
        <section style={{ padding: 9, marginBottom: 9, border: "1px solid #cbd5e1", borderRadius: 8, background: "#fff" }}>
          <label htmlFor="api-url" style={{ display: "block", marginBottom: 5, fontSize: 11, fontWeight: 600 }}>FastAPI Backend URL</label>
          <div style={{ display: "flex", gap: 6 }}>
            <input id="api-url" value={apiUrl} onChange={(event) => setApiUrl(event.target.value)} style={{ minWidth: 0, flex: 1, padding: "6px 8px", border: "1px solid #cbd5e1", borderRadius: 6, fontSize: 11 }} />
            <button type="button" onClick={() => void saveApiUrl()} style={{ padding: "5px 10px", border: 0, borderRadius: 6, background: "#2563eb", color: "white", cursor: "pointer", fontSize: 11 }}>Lưu</button>
          </div>
        </section>
      )}

      <button type="button" onClick={() => void analyzeCurrentPage()} disabled={loading} style={{ width: "100%", padding: "10px 12px", marginBottom: 8, border: 0, borderRadius: 8, background: loading ? "#93c5fd" : "#2563eb", color: "white", fontSize: 12, fontWeight: 600, cursor: loading ? "wait" : "pointer" }}>
        {loading ? "Đang phân tích..." : "Quét & Phân tích đánh giá trang này"}
      </button>
      <button type="button" onClick={() => void openDashboard()} style={{ width: "100%", padding: "8px 12px", marginBottom: 8, border: "1px solid #93c5fd", borderRadius: 8, background: "#eff6ff", color: "#1d4ed8", fontSize: 11.5, fontWeight: 650, cursor: "pointer" }}>
        Mở Dashboard phân tích ↗
      </button>

      {loading && <div role="status" style={{ marginBottom: 8, color: "#1d4ed8", textAlign: "center", fontSize: 11 }}>{statusText}</div>}
      {error && <div role="alert" style={{ padding: 9, marginBottom: 9, border: "1px solid #fecaca", borderRadius: 8, background: "#fef2f2", color: "#b91c1c", fontSize: 11, lineHeight: 1.4 }}>{error}</div>}
      {saveNotice && <div role="status" style={{ padding: 8, marginBottom: 9, border: "1px solid #fde68a", borderRadius: 8, background: "#fffbeb", color: "#92400e", fontSize: 11, lineHeight: 1.4 }}>{saveNotice}</div>}

      {result && (
        <>
          {scrapeInfo && <div title={scrapeInfo.productTitle} style={{ overflow: "hidden", marginBottom: 7, color: "#334155", fontSize: 11, fontWeight: 600, textOverflow: "ellipsis", whiteSpace: "nowrap" }}>📱 {scrapeInfo.productTitle}</div>}
          <section aria-label="Thống kê phân tích" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6, marginBottom: 9 }}>
            <StatCard label="Tổng quét" value={result.total_comments} />
            <StatCard label="Review sạch" value={cleanCount} tone="green" />
            <StatCard label="Spam / Ảo" value={`${result.spam_count} (${Math.round(result.spam_ratio * 100)}%)`} tone="red" />
          </section>

          <nav aria-label="Kết quả" style={{ display: "flex", gap: 6, marginBottom: 8 }}>
            <TabButton active={activeTab === "aspects"} onClick={() => setActiveTab("aspects")}>10 khía cạnh</TabButton>
            <TabButton active={activeTab === "reviews"} onClick={() => setActiveTab("reviews")}>Bình luận ({cleanCount})</TabButton>
          </nav>

          {activeTab === "aspects" ? (
            <AspectBars analyses={result.results} selectedAspect={selectedAspect} onSelectAspect={selectAspect} />
          ) : (
            <ReviewList analyses={result.results} spamComments={result.spam_comments} selectedAspect={selectedAspect} onClearAspect={() => setSelectedAspect("ALL")} />
          )}
        </>
      )}

      {!result && !error && !loading && (
        <p style={{ margin: "8px 2px", color: "#64748b", fontSize: 11, lineHeight: 1.45 }}>
          Mở trang chi tiết sản phẩm trên TGDĐ hoặc CellphoneS, sau đó bấm nút để thu thập và phân tích review.
        </p>
      )}
    </main>
  );
}

function StatCard({ label, value, tone = "default" }: { label: string; value: string | number; tone?: "default" | "green" | "red" }) {
  const palette = tone === "green"
    ? { background: "#f0fdf4", border: "#bbf7d0", color: "#15803d" }
    : tone === "red"
      ? { background: "#fef2f2", border: "#fecaca", color: "#b91c1c" }
      : { background: "#fff", border: "#e2e8f0", color: "#0f172a" };
  return (
    <div style={{ padding: 7, border: `1px solid ${palette.border}`, borderRadius: 8, background: palette.background, textAlign: "center" }}>
      <div style={{ color: palette.color, fontSize: 9.5 }}>{label}</div>
      <div style={{ overflowWrap: "anywhere", color: palette.color, fontSize: 13, fontWeight: 700 }}>{value}</div>
    </div>
  );
}

function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} style={{ flex: 1, padding: "6px 8px", border: 0, borderRadius: 6, background: active ? "#1e293b" : "#e2e8f0", color: active ? "#fff" : "#334155", fontSize: 11, fontWeight: 600, cursor: "pointer" }}>
      {children}
    </button>
  );
}
