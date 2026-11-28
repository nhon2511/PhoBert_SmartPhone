import type { ExtensionMessage } from "../shared/types";
import { mountInPageWidget } from "./injector";
import { scrapeReviewsFromPage } from "./scraper";

console.log("ABSA Content Script loaded on:", window.location.href);

chrome.runtime.onMessage.addListener(
  (message: ExtensionMessage, _sender, sendResponse) => {
    if (message.type !== "SCRAPE_REVIEWS") return;

    scrapeReviewsFromPage(message.autoExpand ?? true)
      .then((data) => sendResponse({ ok: true, data }))
      .catch((error: unknown) =>
        sendResponse({
          ok: false,
          error: error instanceof Error ? error.message : "Lỗi thu thập bình luận",
        }),
      );

    return true;
  },
);

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", mountInPageWidget, { once: true });
} else {
  mountInPageWidget();
}
