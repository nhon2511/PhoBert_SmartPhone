import type { ScrapeResult } from "../shared/types";

const MAX_COMMENTS = 200;
const MAX_EXPAND_CLICKS = 3;
const EXPAND_WAIT_MS = 900;

const REPLY_SELECTORS = [
  ".reply",
  ".cmt-reply",
  ".box-review-reply",
  ".admin-reply",
  ".comment-reply",
  "[class*='shop-reply']",
  "[class*='admin-reply']",
];

function cleanText(raw: string): string {
  return raw
    .replace(/\s+/g, " ")
    .replace(/^(?:Đã mua tại (?:TGDD|CellphoneS)|Chứng nhận đã mua hàng)\s*[:：-]?\s*/i, "")
    .trim();
}

function isValidReviewCandidate(text: string): boolean {
  if (text.length < 3 || text.length > 1500) return false;

  const metadataOnlyPatterns = [
    /^(?:hữu ích|trả lời|thảo luận|xem thêm|xem tất cả|thu gọn|đánh giá|gửi đánh giá)(?:\b|\s|$)/i,
    /^\d+\s*(?:giờ|ngày|tuần|tháng|năm)\s*trước$/i,
    /^(?:quản trị viên|qtv|cellphones|thế giới di động)$/i,
    /^\d+(?:[.,]\d+)?\s*(?:sao|\/\s*5|\/5)$/i,
  ];

  return !metadataOnlyPatterns.some((pattern) => pattern.test(text));
}

function deduplicateAndCap(items: string[], max = MAX_COMMENTS): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const item of items) {
    const cleaned = cleanText(item);
    if (!isValidReviewCandidate(cleaned)) continue;

    const key = cleaned.toLocaleLowerCase("vi");
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
    if (result.length >= max) break;
  }

  return result;
}

function getProductTitle(): string {
  const heading = document.querySelector("h1")?.textContent?.trim();
  if (heading) return heading;
  return document.title.split(/[|–—-]/, 1)[0]?.trim() ?? document.title;
}

function isVisible(element: HTMLElement): boolean {
  return element.getClientRects().length > 0 && getComputedStyle(element).visibility !== "hidden";
}

function isNavigationalAnchor(element: HTMLElement): boolean {
  if (element.tagName !== "A") return false;
  const href = element.getAttribute("href")?.trim() ?? "";
  return Boolean(href && !href.startsWith("#") && !/^javascript:/i.test(href));
}

async function tryExpandMoreReviews(
  selectors: string[],
  maxClicks = MAX_EXPAND_CLICKS,
): Promise<void> {
  for (let clickCount = 0; clickCount < maxClicks; clickCount += 1) {
    let button: HTMLElement | undefined;

    for (const selector of selectors) {
      const candidates = document.querySelectorAll<HTMLElement>(selector);
      button = Array.from(candidates).find((candidate) =>
        isVisible(candidate) && !candidate.matches(":disabled") && !isNavigationalAnchor(candidate),
      );
      if (button) {
        break;
      }
    }

    if (!button) {
      const reviewArea = document.querySelector(
        ".rt-list, .ratingLst, .boxReview, [class*='review'], [class*='comment']",
      );
      const textButtons = Array.from(
        (reviewArea ?? document).querySelectorAll<HTMLElement>("button, a, [role='button']"),
      );
      button = textButtons.find((candidate) =>
        isVisible(candidate) &&
        !isNavigationalAnchor(candidate) &&
        /xem\s+(?:thêm|tất cả).{0,30}(?:đánh giá|bình luận)|xem\s+thêm/i.test(
          candidate.innerText || candidate.textContent || "",
        ),
      );
    }

    if (!button) break;
    if (isNavigationalAnchor(button)) continue;
    button.click();
    await new Promise<void>((resolve) => window.setTimeout(resolve, EXPAND_WAIT_MS));
  }
}

function collectFromRoot(root: ParentNode, selectors: string[]): string[] {
  const collected: string[] = [];

  for (const selector of selectors) {
    const nodes = root.querySelectorAll<HTMLElement>(selector);
    for (const node of nodes) {
      if (node.closest(REPLY_SELECTORS.join(","))) continue;
      const text = node.innerText || node.textContent || "";
      if (text.trim()) collected.push(text);
    }

    // Prefer a specific selector when it identifies a useful review set.
    if (deduplicateAndCap(collected, 3).length >= 3) break;
  }

  return collected;
}

async function scrapeTheGioiDiDong(autoExpand: boolean): Promise<string[]> {
  const tgddSelectors = [
    ".rt-list .cmt-txt",
    ".comment-list .cmt-txt",
    ".ratingLst .cmt-txt",
    ".box-cmt .cmt-content p",
    "[class*='comment'] [class*='txt']",
  ];

  if (autoExpand) {
    await tryExpandMoreReviews([
      ".rt-list .see-more",
      ".btn-loadmore",
      ".rt-list button[class*='more']",
    ]);
  }

  const collected = collectFromRoot(document, tgddSelectors);
  const currentPath = window.location.pathname.toLowerCase();

  if (!currentPath.includes("/danh-gia")) {
    try {
      const reviewLink = Array.from(
        document.querySelectorAll<HTMLAnchorElement>("a[href*='/danh-gia']"),
      ).find((anchor) => {
        try {
          return new URL(anchor.href, window.location.href).origin === window.location.origin;
        } catch {
          return false;
        }
      });
      const targetUrl = reviewLink
        ? new URL(reviewLink.href, window.location.href)
        : new URL(
            `${window.location.origin}${window.location.pathname.replace(/\/$/, "")}/danh-gia`,
          );

      if (targetUrl.origin === window.location.origin) {
        const response = await fetch(targetUrl.href, { credentials: "include" });
        if (!response.ok) throw new Error(`Tải trang đánh giá thất bại (${response.status}).`);
        if (new URL(response.url).origin !== window.location.origin) {
          throw new Error("Trang đánh giá chuyển hướng sang domain khác.");
        }
        const html = await response.text();
        const reviewDocument = new DOMParser().parseFromString(html, "text/html");
        collected.push(...collectFromRoot(reviewDocument, tgddSelectors));
      }
    } catch (error) {
      console.warn("Không tải thêm được trang đánh giá TGDĐ; dùng review trên trang hiện tại.", error);
    }
  }

  return deduplicateAndCap(collected);
}

async function scrapeCellphoneS(autoExpand: boolean): Promise<string[]> {
  if (autoExpand) {
    await tryExpandMoreReviews([
      ".boxReview-see-more button",
      ".button__show-more-review",
      ".cps-review-more",
      "button[class*='show-more']",
    ]);
  }

  return deduplicateAndCap(collectFromRoot(document, [
    ".boxReview-comment-item-review .comment-content p",
    ".boxReview-comment-item-review .comment-content",
    ".item-review-box .comment-content",
    ".box-review .comment-content",
    "[class*='review'] [class*='comment-content']",
  ]));
}

function scrapeFromSelection(): string[] {
  const selectedText = window.getSelection()?.toString() ?? "";
  if (!selectedText.trim()) return [];

  return deduplicateAndCap(
    selectedText
      .split(/\r?\n+/)
      .map((line) => line.trim())
      .filter(Boolean),
  );
}

export async function scrapeReviewsFromPage(autoExpand = true): Promise<ScrapeResult> {
  const host = window.location.hostname.toLowerCase();
  const productTitle = getProductTitle();
  const url = window.location.href;

  // Selected text is useful on any site, so it takes precedence over page scraping.
  const selectedComments = scrapeFromSelection();
  if (selectedComments.length > 0) {
    return { site: "selection", productTitle, url, comments: selectedComments };
  }

  if (host === "thegioididong.com" || host.endsWith(".thegioididong.com")) {
    return {
      site: "thegioididong",
      productTitle,
      url,
      comments: await scrapeTheGioiDiDong(autoExpand),
    };
  }

  if (host === "cellphones.com.vn" || host.endsWith(".cellphones.com.vn")) {
    return {
      site: "cellphones",
      productTitle,
      url,
      comments: await scrapeCellphoneS(autoExpand),
    };
  }

  return {
    site: "generic",
    productTitle,
    url,
    comments: deduplicateAndCap(collectFromRoot(document, [
      "[class*='review-content']",
      "[class*='comment-content']",
      "[class*='cmt-txt']",
      "[itemprop='reviewBody']",
    ])),
  };
}
