import type { AspectKey, BatchAnalyzeResponse, ExtensionMessage } from "../shared/types";
import { scrapeReviewsFromPage } from "./scraper";

const WIDGET_HOST_ID = "absa-smartphone-inpage-widget";
const MAX_TOP_ITEMS = 3;
const SMARTPHONE_ASPECTS: AspectKey[] = [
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
];

const ASPECT_LABELS_VI: Record<AspectKey, string> = {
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

interface AspectSummary {
  aspect: AspectKey;
  positive: number;
  neutral: number;
  negative: number;
  total: number;
  positivePercent: number;
  negativePercent: number;
}

interface WidgetSummary {
  totalComments: number;
  cleanCount: number;
  spamCount: number;
  spamPercent: number;
  topPros: AspectSummary[];
  topCons: AspectSummary[];
}

interface AnalyzeReply {
  ok?: boolean;
  data?: BatchAnalyzeResponse;
  error?: string;
}

let widgetObserverStarted = false;
let reinsertTimer: number | undefined;

function isProductDetailPage(): boolean {
  const host = window.location.hostname.toLowerCase();
  const path = window.location.pathname.toLowerCase();

  if (host === "thegioididong.com" || host.endsWith(".thegioididong.com")) {
    return /^\/(?:dtdd|may-tinh-bang)\/[^/]+/.test(path);
  }
  if (host === "cellphones.com.vn" || host.endsWith(".cellphones.com.vn")) {
    return path.endsWith(".html") && path.length > 6;
  }
  return false;
}

function findInsertionTarget(): HTMLElement | null {
  const host = window.location.hostname.toLowerCase();
  const selectors = host.includes("thegioididong.com")
    ? [".box-main h1", "section.detail h1", "h1"]
    : [".box-product-name h1", ".box-product-name", "h1"];

  for (const selector of selectors) {
    const element = document.querySelector<HTMLElement>(selector);
    if (element && element.getClientRects().length > 0) return element;
  }
  return null;
}

function summarizeResponse(data: BatchAnalyzeResponse): WidgetSummary {
  const counters = new Map<AspectKey, { positive: number; neutral: number; negative: number }>(
    SMARTPHONE_ASPECTS.map((aspect) => [aspect, { positive: 0, neutral: 0, negative: 0 }]),
  );

  for (const analysis of data.results ?? []) {
    for (const result of analysis.results ?? []) {
      const counter = counters.get(result.aspect);
      if (!counter) continue;
      if (result.sentiment === "Positive") counter.positive += 1;
      else if (result.sentiment === "Neutral") counter.neutral += 1;
      else if (result.sentiment === "Negative") counter.negative += 1;
    }
  }

  const stats = SMARTPHONE_ASPECTS.map((aspect): AspectSummary => {
    const counter = counters.get(aspect)!;
    const total = counter.positive + counter.neutral + counter.negative;
    return {
      aspect,
      ...counter,
      total,
      positivePercent: total ? Math.round((counter.positive / total) * 100) : 0,
      negativePercent: total ? Math.round((counter.negative / total) * 100) : 0,
    };
  }).filter((item) => item.total > 0);

  const topPros = stats
    .filter((item) => item.positive > 0)
    .sort((a, b) => b.positivePercent - a.positivePercent || b.positive - a.positive)
    .slice(0, MAX_TOP_ITEMS);
  const topCons = stats
    .filter((item) => item.negative > 0)
    .sort((a, b) => b.negativePercent - a.negativePercent || b.negative - a.negative)
    .slice(0, MAX_TOP_ITEMS);

  const totalComments = Number(data.total_comments ?? data.results?.length ?? 0);
  const cleanCount = data.results?.length ?? 0;
  const spamCount = Number(data.spam_count ?? Math.max(0, totalComments - cleanCount));
  const rawSpamRatio = Number(data.spam_ratio ?? (totalComments ? spamCount / totalComments : 0));

  return {
    totalComments,
    cleanCount,
    spamCount,
    spamPercent: Math.round((rawSpamRatio <= 1 ? rawSpamRatio * 100 : rawSpamRatio) || 0),
    topPros,
    topCons,
  };
}

function buildStyles(): string {
  return `
    :host { display:block; margin:12px 0; font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif; }
    * { box-sizing:border-box; }
    .card { max-width:680px; padding:12px 14px; color:#0f172a; background:#f8fafc; border:1px solid #cbd5e1; border-radius:10px; box-shadow:0 2px 6px rgba(15,23,42,.06); }
    .header { display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; }
    .title { color:#1d4ed8; font-size:13.5px; font-weight:700; }
    .subtitle { margin-top:2px; color:#64748b; font-size:11.5px; }
    .btn { padding:7px 12px; color:#fff; background:#2563eb; border:0; border-radius:7px; font-size:12px; font-weight:600; cursor:pointer; }
    .btn:hover { background:#1d4ed8; }
    .btn:disabled { background:#93c5fd; cursor:wait; }
    .status,.error { margin-top:8px; font-size:12px; }
    .status { color:#1d4ed8; }
    .error { padding:8px 10px; color:#b91c1c; background:#fef2f2; border:1px solid #fecaca; border-radius:7px; }
    .meta { display:flex; gap:8px; flex-wrap:wrap; margin-top:10px; font-size:11.5px; }
    .pill { padding:3px 8px; color:#334155; background:#e2e8f0; border-radius:999px; font-weight:600; }
    .pill.clean { color:#15803d; background:#dcfce7; }
    .pill.spam { color:#b91c1c; background:#fee2e2; }
    .grid { display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-top:10px; }
    .col { padding:8px 10px; background:#fff; border:1px solid #e2e8f0; border-radius:8px; }
    .col-title { margin-bottom:6px; font-size:12px; font-weight:700; }
    .col-title.pro { color:#15803d; }
    .col-title.con { color:#b91c1c; }
    .row { display:flex; justify-content:space-between; gap:8px; padding:4px 0; border-bottom:1px dashed #f1f5f9; font-size:12px; }
    .row:last-child { border-bottom:0; }
    .empty { color:#64748b; font-size:11.5px; }
    @media (max-width:520px) { .grid { grid-template-columns:1fr; } }
  `;
}

function makeElement<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function renderAspectList(items: AspectSummary[], kind: "pro" | "con"): HTMLElement {
  const column = makeElement("section", "col");
  column.append(makeElement("div", `col-title ${kind}`, kind === "pro" ? "Top điểm được khen" : "Top điểm bị chê"));

  if (!items.length) {
    column.append(makeElement("div", "empty", "Chưa có dữ liệu nổi bật"));
    return column;
  }

  for (const item of items) {
    const count = kind === "pro" ? item.positive : item.negative;
    const percent = kind === "pro" ? item.positivePercent : item.negativePercent;
    const row = makeElement("div", "row");
    row.append(
      makeElement("span", "", ASPECT_LABELS_VI[item.aspect]),
      makeElement("strong", "", `${percent}% (${count}/${item.total})`),
    );
    column.append(row);
  }
  return column;
}

function renderSummary(body: HTMLElement, summary: WidgetSummary): void {
  body.replaceChildren();
  const meta = makeElement("div", "meta");
  meta.append(
    makeElement("span", "pill", `Tổng quét: ${summary.totalComments}`),
    makeElement("span", "pill clean", `Đánh giá sạch: ${summary.cleanCount}`),
    makeElement("span", "pill spam", `Spam/ảo: ${summary.spamCount} (${summary.spamPercent}%)`),
  );
  const grid = makeElement("div", "grid");
  grid.append(renderAspectList(summary.topPros, "pro"), renderAspectList(summary.topCons, "con"));
  body.append(meta, grid);
}

function renderWidgetInsideShadow(host: HTMLElement): void {
  const shadow = host.attachShadow({ mode: "open" });

  const style = document.createElement("style");
  style.textContent = buildStyles();
  const card = makeElement("section", "card");
  card.setAttribute("aria-label", "Tóm tắt đánh giá sản phẩm bằng AI");

  const header = makeElement("div", "header");
  const heading = document.createElement("div");
  heading.append(
    makeElement("div", "title", "Phân tích đánh giá AI (PhoBERT ABSA)"),
    makeElement("div", "subtitle", "Tóm tắt nhanh 10 khía cạnh và tỷ lệ bình luận spam/ảo"),
  );
  const button = makeElement("button", "btn", "Phân tích nhanh");
  button.type = "button";
  const body = makeElement("div", "");
  body.setAttribute("aria-live", "polite");
  body.setAttribute("aria-atomic", "true");
  header.append(heading, button);
  card.append(header, body);
  shadow.append(style, card);

  button.addEventListener("click", async () => {
    button.disabled = true;
    button.textContent = "Đang phân tích…";
    body.replaceChildren(makeElement("div", "status", "Đang thu thập bình luận và gửi tới FastAPI…"));

    try {
      const scraped = await scrapeReviewsFromPage(true);
      if (!scraped.comments.length) {
        throw new Error("Chưa tìm thấy review. Hãy cuộn tới khu vực đánh giá hoặc chọn văn bản review rồi thử lại.");
      }

      const message: ExtensionMessage = {
        type: "ANALYZE_BATCH",
        payload: { comments: scraped.comments, aspects: [...SMARTPHONE_ASPECTS] },
      };
      const response = await chrome.runtime.sendMessage(message) as AnalyzeReply;
      if (!response?.ok || !response.data) {
        throw new Error(response?.error || "Không nhận được kết quả từ FastAPI Backend.");
      }

      renderSummary(body, summarizeResponse(response.data));
      button.textContent = "Phân tích lại";
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : "Đã xảy ra lỗi khi phân tích.";
      body.replaceChildren(makeElement("div", "error", message));
      button.textContent = "Thử lại";
    } finally {
      button.disabled = false;
    }
  });
}

function tryInsertWidget(): void {
  if (!isProductDetailPage() || document.getElementById(WIDGET_HOST_ID)) return;
  const target = findInsertionTarget();
  if (!target || !target.parentElement) return;

  const anchor = target.tagName === "H1" && target.parentElement
    ? target.parentElement
    : target;
  const host = document.createElement("div");
  host.id = WIDGET_HOST_ID;
  anchor.insertAdjacentElement("afterend", host);
  renderWidgetInsideShadow(host);
}

export function mountInPageWidget(): void {
  if (!isProductDetailPage() || widgetObserverStarted || !document.body) return;
  widgetObserverStarted = true;

  window.setTimeout(() => {
    tryInsertWidget();

    const observer = new MutationObserver(() => {
      if (document.getElementById(WIDGET_HOST_ID)) return;
      window.clearTimeout(reinsertTimer);
      reinsertTimer = window.setTimeout(tryInsertWidget, 400);
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }, 800);
}
