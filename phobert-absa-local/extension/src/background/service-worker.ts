import type {
  BatchAnalyzeRequest,
  BatchAnalyzeResponse,
  ExtensionMessage,
} from "../shared/types";
import { saveAnalysisSnapshot } from "../shared/analysis-history";

const DEFAULT_API_BASE = "http://localhost:8000";

async function getApiBaseUrl(overrideUrl?: string): Promise<string> {
  if (overrideUrl?.trim()) return overrideUrl.trim().replace(/\/+$/, "");

  const stored = await chrome.storage.local.get("apiBaseUrl");
  const configured = typeof stored.apiBaseUrl === "string" ? stored.apiBaseUrl : DEFAULT_API_BASE;
  return (configured || DEFAULT_API_BASE).trim().replace(/\/+$/, "");
}

async function analyzeBatch(
  payload: BatchAnalyzeRequest,
  overrideUrl?: string,
): Promise<BatchAnalyzeResponse> {
  const baseUrl = await getApiBaseUrl(overrideUrl);
  let response: Response;

  try {
    response = await fetch(`${baseUrl}/api/analyze/batch`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch (error) {
    const detail = error instanceof Error ? `: ${error.message}` : "";
    throw new Error(`Không kết nối được FastAPI tại ${baseUrl}${detail}`);
  }

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`API lỗi (${response.status}): ${detail || response.statusText}`);
  }

  return (await response.json()) as BatchAnalyzeResponse;
}

chrome.runtime.onInstalled.addListener(() => {
  console.log("VN Smartphone ABSA Extension initialized.");
});

chrome.runtime.onMessage.addListener(
  (message: ExtensionMessage, _sender, sendResponse) => {
    if (message.type === "ANALYZE_BATCH") {
      analyzeBatch(message.payload, message.apiUrl)
        .then((data) => sendResponse({ ok: true, data }))
        .catch((error: unknown) =>
          sendResponse({
            ok: false,
            error: error instanceof Error
              ? error.message
              : "Không thể kết nối tới FastAPI Backend (kiểm tra cổng 8000).",
          }),
        );

      return true;
    }

    if (message.type === "SAVE_ANALYSIS") {
      saveAnalysisSnapshot(message.snapshot)
        .then(() => sendResponse({ ok: true }))
        .catch((error: unknown) =>
          sendResponse({
            ok: false,
            error: error instanceof Error ? error.message : "Không thể lưu lịch sử phân tích.",
          }),
        );

      return true;
    }

    if (message.type === "OPEN_DASHBOARD") {
      chrome.tabs.create({ url: chrome.runtime.getURL("dashboard.html") })
        .then(() => sendResponse({ ok: true }))
        .catch((error: unknown) =>
          sendResponse({
            ok: false,
            error: error instanceof Error ? error.message : "Không thể mở dashboard.",
          }),
        );

      return true;
    }

    return false;
  },
);
