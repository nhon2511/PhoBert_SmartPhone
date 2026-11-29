import type {
  AnalysisSnapshot,
  AspectKey,
  BatchAnalyzeResponse,
  BatchCommentAnalysis,
  ExtensionMessage,
  ScrapeResult,
} from "../shared/types";
import { scrapeReviewsFromPage } from "./scraper";

const FLOATING_ROOT_ID = "absa-floating-root";
const SMARTPHONE_ASPECTS: AspectKey[] = [
  "SCREEN", "CAMERA", "BATTERY", "PERFORMANCE", "STORAGE",
  "DESIGN", "PRICE", "FEATURES", "GENERAL", "SER&ACC",
];
const ASPECT_LABELS: Record<AspectKey, string> = {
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

interface AspectStats {
  aspect: AspectKey;
  positive: number;
  neutral: number;
  negative: number;
  total: number;
}

interface AnalyzeReply {
  ok?: boolean;
  data?: BatchAnalyzeResponse;
  error?: string;
}

let trackedUrl = window.location.href;
let urlTrackingStarted = false;

function getProductTitle(): string {
  const title = document.querySelector("h1")?.textContent?.trim();
  return title || document.title.split(/[|–—-]/, 1)[0]?.trim() || "Sản phẩm hiện tại";
}

function shouldShowDock(): boolean {
  return window.location.pathname !== "/";
}

function makeElement<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  text?: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function buildStyles(): string {
  return `
    :host, * { box-sizing: border-box; }
    .tab { position:fixed; top:38%; right:0; z-index:2147483647; padding:10px 9px 10px 12px; border:0; border-radius:10px 0 0 10px; background:#1d4ed8; color:#fff; font:700 12px/1 system-ui,-apple-system,"Segoe UI",sans-serif; box-shadow:0 3px 12px rgba(15,23,42,.24); cursor:pointer; letter-spacing:.2px; }
    .tab:hover { background:#1e40af; }
    .drawer { position:fixed; top:9vh; right:0; z-index:2147483647; width:min(380px,calc(100vw - 16px)); max-height:82vh; display:flex; flex-direction:column; color:#0f172a; background:#f8fafc; border:1px solid #cbd5e1; border-right:0; border-radius:12px 0 0 12px; box-shadow:0 12px 32px rgba(15,23,42,.22); font-family:system-ui,-apple-system,"Segoe UI",sans-serif; transform:translateX(calc(100% + 8px)); transition:transform .22s ease; overflow:hidden; }
    .drawer.open { transform:translateX(0); }
    .drawer-header { display:flex; gap:10px; align-items:flex-start; justify-content:space-between; padding:14px 14px 10px; background:#fff; border-bottom:1px solid #e2e8f0; }
    .title { color:#1d4ed8; font-size:14px; font-weight:750; }
    .product { max-width:280px; margin-top:4px; color:#64748b; font-size:11.5px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .close { flex:0 0 auto; width:27px; height:27px; border:0; border-radius:7px; background:#e2e8f0; color:#334155; cursor:pointer; font-size:20px; line-height:1; }
    .content { overflow-y:auto; padding:12px 14px 16px; }
    .primary { width:100%; padding:10px 12px; border:0; border-radius:8px; color:#fff; background:#2563eb; cursor:pointer; font-size:12.5px; font-weight:700; }
    .primary:hover { background:#1d4ed8; }
    .primary:disabled { background:#93c5fd; cursor:wait; }
    .message { margin:9px 0 0; padding:9px 10px; border-radius:8px; color:#1d4ed8; background:#eff6ff; font-size:12px; line-height:1.45; }
    .message.error { color:#b91c1c; background:#fef2f2; border:1px solid #fecaca; }
    .metrics { display:grid; grid-template-columns:repeat(3,1fr); gap:7px; margin-top:11px; }
    .metric { padding:8px 5px; border:1px solid #e2e8f0; border-radius:8px; background:#fff; text-align:center; }
    .metric.clean { background:#f0fdf4; border-color:#bbf7d0; }
    .metric.spam { background:#fef2f2; border-color:#fecaca; }
    .metric-label { color:#64748b; font-size:10px; }
    .metric-value { margin-top:3px; color:#0f172a; font-size:14px; font-weight:750; overflow-wrap:anywhere; }
    .columns { display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-top:10px; }
    .panel { min-width:0; padding:9px; border:1px solid #e2e8f0; border-radius:8px; background:#fff; }
    .panel-title { margin-bottom:5px; font-size:11.5px; font-weight:750; }
    .panel-title.pro { color:#15803d; } .panel-title.con { color:#b91c1c; }
    .item { display:flex; justify-content:space-between; gap:5px; padding:4px 0; border-bottom:1px dashed #e2e8f0; color:#334155; font-size:11px; }
    .item:last-child { border-bottom:0; } .item strong { color:#0f172a; white-space:nowrap; }
    .empty { color:#94a3b8; font-size:11px; }
    .details-toggle { width:100%; margin-top:10px; padding:7px 8px; border:1px solid #cbd5e1; border-radius:7px; color:#334155; background:#fff; cursor:pointer; font-size:11.5px; font-weight:650; }
    .dashboard-link { width:100%; margin-top:8px; padding:8px; border:1px solid #93c5fd; border-radius:7px; color:#1d4ed8; background:#eff6ff; cursor:pointer; font-size:11.5px; font-weight:700; }
    .dashboard-link:hover { background:#dbeafe; }
    .details { display:grid; gap:7px; margin-top:8px; } .details[hidden] { display:none; }
    .aspect { padding:8px 9px; border:1px solid #e2e8f0; border-radius:8px; background:#fff; }
    .aspect-line { display:flex; justify-content:space-between; gap:8px; margin-bottom:5px; color:#334155; font-size:11px; font-weight:650; }
    .aspect-line span:last-child { color:#64748b; font-weight:500; }
    .bar { display:flex; height:7px; overflow:hidden; border-radius:999px; background:#f1f5f9; } .pos { background:#16a34a; } .neu { background:#94a3b8; } .neg { background:#dc2626; }
    @media (max-width:410px) { .drawer { top:5vh; max-height:90vh; } }
  `;
}

function calculateStats(analyses: BatchCommentAnalysis[]): AspectStats[] {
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

function percent(count: number, total: number): number {
  return total ? Math.round((count / total) * 100) : 0;
}

function renderMetric(label: string, value: string, tone = ""): HTMLElement {
  const metric = makeElement("div", `metric ${tone}`);
  metric.append(makeElement("div", "metric-label", label), makeElement("div", "metric-value", value));
  return metric;
}

function renderHighlightColumn(stats: AspectStats[], type: "pro" | "con"): HTMLElement {
  const panel = makeElement("section", "panel");
  const isPro = type === "pro";
  panel.append(makeElement("div", `panel-title ${type}`, isPro ? "Top 3 điểm được khen" : "Top 3 điểm bị chê"));
  const items = stats
    .filter((item) => (isPro ? item.positive : item.negative) > 0)
    .sort((left, right) => {
      const leftRate = percent(isPro ? left.positive : left.negative, left.total);
      const rightRate = percent(isPro ? right.positive : right.negative, right.total);
      return rightRate - leftRate || (isPro ? right.positive - left.positive : right.negative - left.negative);
    })
    .slice(0, 3);

  if (!items.length) {
    panel.append(makeElement("div", "empty", "Chưa có dữ liệu nổi bật"));
    return panel;
  }
  for (const item of items) {
    const count = isPro ? item.positive : item.negative;
    const row = makeElement("div", "item");
    row.append(
      makeElement("span", "", ASPECT_LABELS[item.aspect]),
      makeElement("strong", "", `${percent(count, item.total)}% (${count}/${item.total})`),
    );
    panel.append(row);
  }
  return panel;
}

function renderDetails(stats: AspectStats[]): HTMLElement {
  const details = makeElement("section", "details");
  details.hidden = true;
  for (const item of stats) {
    const aspect = makeElement("div", "aspect");
    const line = makeElement("div", "aspect-line");
    line.append(
      makeElement("span", "", ASPECT_LABELS[item.aspect]),
      makeElement("span", "", item.total ? `${item.positive}+ / ${item.neutral}= / ${item.negative}- (${item.total})` : "Chưa có review sạch"),
    );
    const bar = makeElement("div", "bar");
    if (item.total) {
      const pos = makeElement("span", "pos");
      const neu = makeElement("span", "neu");
      const neg = makeElement("span", "neg");
      pos.style.width = `${(item.positive / item.total) * 100}%`;
      neu.style.width = `${(item.neutral / item.total) * 100}%`;
      neg.style.width = `${(item.negative / item.total) * 100}%`;
      bar.append(pos, neu, neg);
    }
    aspect.append(line, bar);
    details.append(aspect);
  }
  return details;
}

function renderResults(container: HTMLElement, result: BatchAnalyzeResponse): void {
  container.replaceChildren();
  const stats = calculateStats(result.results);
  const cleanCount = result.results.length;
  const spamPercent = Math.round((result.spam_ratio <= 1 ? result.spam_ratio * 100 : result.spam_ratio) || 0);
  const metrics = makeElement("div", "metrics");
  metrics.append(
    renderMetric("Tổng quét", String(result.total_comments)),
    renderMetric("Đánh giá thật", String(cleanCount), "clean"),
    renderMetric("Spam / Ảo", `${result.spam_count} (${spamPercent}%)`, "spam"),
  );
  const columns = makeElement("div", "columns");
  columns.append(renderHighlightColumn(stats, "pro"), renderHighlightColumn(stats, "con"));
  const toggle = makeElement("button", "details-toggle", "Xem chi tiết 10 khía cạnh");
  toggle.type = "button";
  const details = renderDetails(stats);
  toggle.addEventListener("click", () => {
    details.hidden = !details.hidden;
    toggle.textContent = details.hidden ? "Xem chi tiết 10 khía cạnh" : "Ẩn chi tiết 10 khía cạnh";
  });
  const dashboard = makeElement("button", "dashboard-link", "Mở Dashboard đầy đủ ↗");
  dashboard.type = "button";
  dashboard.addEventListener("click", () => {
    void chrome.runtime.sendMessage({ type: "OPEN_DASHBOARD" }).catch(() => {
      window.open(chrome.runtime.getURL("dashboard.html"), "_blank", "noopener");
    });
  });
  container.append(metrics, columns, toggle, details, dashboard);
}

async function saveForDashboard(scraped: ScrapeResult, result: BatchAnalyzeResponse): Promise<void> {
  try {
    // Keep this factory inside the content bundle. Content scripts declared in
    // manifest.json are classic scripts, so a runtime import here would make
    // Vite emit an ES-module import that Chrome cannot execute.
    const snapshot: AnalysisSnapshot = {
      id: crypto.randomUUID(),
      capturedAt: new Date().toISOString(),
      source: "in-page",
      scrape: scraped,
      result,
    };
    const reply = await chrome.runtime.sendMessage({
      type: "SAVE_ANALYSIS",
      snapshot,
    }) as { ok?: boolean; error?: string };
    if (!reply?.ok) console.warn("[ABSA Dashboard] Could not save analysis:", reply?.error);
  } catch (error) {
    console.warn("[ABSA Dashboard] Could not save analysis:", error);
  }
}

function createFloatingDock(): void {
  if (!shouldShowDock() || document.getElementById(FLOATING_ROOT_ID)) return;

  const host = document.createElement("div");
  host.id = FLOATING_ROOT_ID;
  document.documentElement.append(host);
  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = buildStyles();
  const tab = makeElement("button", "tab", "ABSA AI");
  tab.type = "button";
  tab.setAttribute("aria-expanded", "false");
  const drawer = makeElement("aside", "drawer");
  drawer.setAttribute("aria-label", "Phân tích đánh giá AI");
  const header = makeElement("header", "drawer-header");
  const heading = document.createElement("div");
  heading.append(
    makeElement("div", "title", "Phân tích đánh giá AI (PhoBERT ABSA)"),
    makeElement("div", "product", getProductTitle()),
  );
  const close = makeElement("button", "close", "×");
  close.type = "button";
  close.setAttribute("aria-label", "Đóng bảng phân tích");
  header.append(heading, close);
  const content = makeElement("div", "content");
  const analyze = makeElement("button", "primary", "Phân tích đánh giá trang này");
  analyze.type = "button";
  const output = document.createElement("div");
  output.setAttribute("aria-live", "polite");
  content.append(analyze, output);
  drawer.append(header, content);
  shadow.append(style, tab, drawer);

  const setOpen = (open: boolean): void => {
    drawer.classList.toggle("open", open);
    tab.hidden = open;
    tab.setAttribute("aria-expanded", String(open));
    if (open) heading.lastElementChild!.textContent = getProductTitle();
  };
  tab.addEventListener("click", () => setOpen(true));
  close.addEventListener("click", () => setOpen(false));

  analyze.addEventListener("click", async () => {
    analyze.disabled = true;
    analyze.textContent = "Đang phân tích…";
    output.replaceChildren(makeElement("div", "message", "Đang thu thập review và gửi tới FastAPI…"));
    try {
      const scraped = await scrapeReviewsFromPage(true);
      if (!scraped.comments.length) {
        throw new Error("Không tìm thấy review. Hãy bôi đen các bình luận cần phân tích rồi bấm Phân tích lại.");
      }
      const message: ExtensionMessage = {
        type: "ANALYZE_BATCH",
        payload: { comments: scraped.comments, aspects: SMARTPHONE_ASPECTS },
      };
      const reply = await chrome.runtime.sendMessage(message) as AnalyzeReply;
      if (!reply.ok || !reply.data) {
        throw new Error(reply.error || "Không kết nối được FastAPI Backend.");
      }
      renderResults(output, reply.data);
      void saveForDashboard(scraped, reply.data);
      analyze.textContent = "Phân tích lại";
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : "Đã xảy ra lỗi khi phân tích.";
      output.replaceChildren(makeElement("div", "message error", message));
      analyze.textContent = "Thử lại";
    } finally {
      analyze.disabled = false;
    }
  });
}

function resetForUrlChange(): void {
  if (window.location.href === trackedUrl) return;
  trackedUrl = window.location.href;
  document.getElementById(FLOATING_ROOT_ID)?.remove();
  createFloatingDock();
}

function startUrlTracking(): void {
  if (urlTrackingStarted) return;
  urlTrackingStarted = true;
  window.addEventListener("popstate", resetForUrlChange);
  window.setInterval(resetForUrlChange, 1000);
}

export function mountInPageWidget(): void {
  startUrlTracking();
  createFloatingDock();
}
