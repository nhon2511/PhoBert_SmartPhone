import type { ScrapeResult } from "../shared/types";

const MAX_COMMENTS = 200;
const MAX_EXPAND_CLICKS = 2;
const REVIEW_HEADING = /đánh giá|nhận xét|review/i;
const EXCLUDED_HEADING = /hỏi\s*(?:và|&)?\s*đáp|câu hỏi|thảo luận|bình luận|liên quan|tương tự|gợi ý/i;
const LOAD_MORE = /xem thêm|tải thêm/i;
const TIME_MARKER = /\d+\s*(?:giờ|ngày|tuần|tháng|năm)\s*trước|\d{1,2}\/\d{1,2}\/202\d/i;
const ADMIN_MARKER = /quản trị viên|\bqtv\b|phản hồi của|xin chào anh|xin chào chị|dạ em|dạ sản phẩm|cảm ơn anh|cảm ơn chị/i;
const METADATA_ONLY = /^(?:hữu ích(?:\s*(?:\(\d+\)|\d+))?|trả lời|phản hồi|xem thêm|xem tất cả|thu gọn|gửi đánh giá|đã mua tại.*|đã dùng khoảng.*|đánh giá này đã được chuyển tới bộ phận hỗ trợ|\d+(?:[.,]\d+)?\s*(?:sao|\/\s*5|\/5))$/i;

function cleanText(value: string): string {
  return value
    .replace(/\s+/g, " ")
    .replace(/^(?:đã mua tại .+?|chứng nhận đã mua hàng)\s*[:：-]?\s*/i, "")
    .trim();
}

function isReviewText(value: string): boolean {
  return value.length >= 4 && value.length <= 1500
    && !METADATA_ONLY.test(value)
    && !TIME_MARKER.test(value)
    && !ADMIN_MARKER.test(value)
    && !EXCLUDED_HEADING.test(value);
}

function deduplicateAndCap(values: string[], max = MAX_COMMENTS): string[] {
  const seen = new Set<string>();
  const reviews: string[] = [];

  for (const value of values) {
    const cleaned = cleanText(value);
    if (!isReviewText(cleaned)) continue;
    const key = cleaned.toLocaleLowerCase("vi");
    if (seen.has(key)) continue;
    seen.add(key);
    reviews.push(cleaned);
    if (reviews.length >= max) break;
  }

  return reviews;
}

function textOf(element: Element): string {
  return (element as HTMLElement).innerText || element.textContent || "";
}

function getProductTitle(): string {
  const heading = document.querySelector("h1")?.textContent?.trim();
  return heading || document.title.split(/[|–—-]/, 1)[0]?.trim() || document.title;
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

function isVisible(element: HTMLElement): boolean {
  return element.getClientRects().length > 0 && getComputedStyle(element).visibility !== "hidden";
}

function extractFromJsonLd(doc: Document): string[] {
  const reviews: string[] = [];

  const walk = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(walk);
      return;
    }
    if (!value || typeof value !== "object") return;

    const record = value as Record<string, unknown>;
    const types = Array.isArray(record["@type"]) ? record["@type"] : [record["@type"]];
    if (types.some((type) => String(type).toLowerCase() === "review")) {
      const body = record.reviewBody ?? record.description;
      if (typeof body === "string") reviews.push(body);
    }
    Object.values(record).forEach(walk);
  };

  for (const script of doc.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      walk(JSON.parse(script.textContent || "null"));
    } catch {
      // Ignore malformed structured data and continue with the rest of the page.
    }
  }

  return reviews;
}

function findReviewSection(doc: Document): HTMLElement | null {
  const headings = Array.from(doc.querySelectorAll<HTMLElement>('h1, h2, h3, h4, [role="heading"]'));
  const heading = headings.find((candidate) => {
    const text = cleanText(textOf(candidate));
    return REVIEW_HEADING.test(text) && !EXCLUDED_HEADING.test(text);
  });
  if (!heading) return null;

  let current: HTMLElement | null = heading.parentElement;
  for (let depth = 0; current && depth < 6; depth += 1, current = current.parentElement) {
    if (current === doc.body || current === doc.documentElement) break;
    const text = cleanText(textOf(current));
    const hasExcludedHeading = Array.from(
      current.querySelectorAll<HTMLElement>('h1, h2, h3, h4, [role="heading"]'),
    ).some((item) => item !== heading && EXCLUDED_HEADING.test(cleanText(textOf(item))));
    if (text.length >= 80 && !hasExcludedHeading) return current;
  }

  return heading.parentElement;
}

async function activateReviewSection(section: HTMLElement): Promise<void> {
  const previousScroll = window.scrollY;
  section.scrollIntoView({ block: "center", behavior: "auto" });
  await delay(500);
  window.scrollTo({ top: previousScroll, behavior: "auto" });

  for (let click = 0; click < MAX_EXPAND_CLICKS; click += 1) {
    const button = Array.from(section.querySelectorAll<HTMLButtonElement>("button"))
      .find((candidate) => isVisible(candidate) && !candidate.disabled && LOAD_MORE.test(cleanText(textOf(candidate))));
    if (!button) break;
    button.click();
    await delay(700);
  }
}

function hasReviewSignal(element: Element): boolean {
  const text = textOf(element);
  return /★|đã mua/i.test(text)
    || TIME_MARKER.test(text)
    || Boolean(element.querySelector("svg, [class*='star'], [class*='rate']"));
}

function isIgnoredByBottomUp(element: Element): boolean {
  return Boolean(element.closest("script, style, nav, header, footer, #absa-floating-root"));
}

function visualRatingCount(element: Element): number {
  const starsInText = (textOf(element).match(/★/g) || []).length;
  return starsInText + element.querySelectorAll("svg, [class*='star'], [class*='iconcmt-star']").length;
}

function isBottomUpSignal(element: Element): boolean {
  if (isIgnoredByBottomUp(element)) return false;
  const text = cleanText(textOf(element));
  const hasShortTextSignal = text.length <= 60
    && /đã mua|hữu ích|đã dùng khoảng|chứng nhận đã mua/i.test(text);
  return hasShortTextSignal || visualRatingCount(element) >= 3;
}

function containsBottomUpSignal(element: Element): boolean {
  return isBottomUpSignal(element)
    || Array.from(element.querySelectorAll("*"))
      .some((child) => isBottomUpSignal(child));
}

function findCardFromSignal(signal: Element): Element | null {
  let candidate: Element | null = signal;
  for (let depth = 0; candidate && depth < 5; depth += 1, candidate = candidate.parentElement) {
    const parent = candidate.parentElement;
    const textLength = cleanText(textOf(candidate)).length;
    if (!parent || textLength >= 3000) continue;
    const matchingSiblings = Array.from(parent.children).filter(
      (sibling) => sibling.tagName === candidate!.tagName && containsBottomUpSignal(sibling),
    );
    if (matchingSiblings.length >= 2) return candidate;
  }
  return null;
}

function isAdminReply(element: Element): boolean {
  const text = cleanText(textOf(element));
  return /^(?:quản trị viên|qtv|phản hồi của|xin chào anh|xin chào chị|dạ em|dạ sản phẩm|cảm ơn anh|cảm ơn chị)/i.test(text);
}

function hasAdminReplyAncestor(element: Element, card: Element): boolean {
  let parent = element.parentElement;
  while (parent && parent !== card) {
    if (isAdminReply(parent)) return true;
    parent = parent.parentElement;
  }
  return false;
}

function extractReviewFromCard(card: Element): string | null {
  if (isAdminReply(card)) return null;

  const fragments: string[] = [];
  const seen = new Set<string>();
  const leaves = Array.from(card.querySelectorAll<HTMLElement>("p, div, span"))
    .filter((element) => !element.querySelector("p, div"));

  for (const leaf of leaves) {
    if (hasAdminReplyAncestor(leaf, card)) continue;
    const fragment = cleanText(textOf(leaf));
    if (!isReviewText(fragment)) continue;
    if (/^\S+(?:\s+\S+)?$/u.test(fragment) && (TIME_MARKER.test(textOf(card)) || /đã mua/i.test(textOf(card)))) continue;
    const key = fragment.toLocaleLowerCase("vi");
    if (!seen.has(key)) {
      seen.add(key);
      fragments.push(fragment);
    }
  }

  const review = cleanText(fragments.join(". "));
  if (isReviewText(review)) return review;

  const fallback = cleanText(textOf(card));
  return isReviewText(fallback) ? fallback : null;
}

function extractReviewsBottomUp(doc: Document): string[] {
  const signals = Array.from(doc.querySelectorAll("body *"))
    .filter(isBottomUpSignal);
  const cards = signals
    .map(findCardFromSignal)
    .filter((card): card is Element => Boolean(card));
  const uniqueCards = Array.from(new Set(cards)).filter(
    (card) => !cards.some((other) => other !== card && card.contains(other)),
  );
  return uniqueCards
    .map(extractReviewFromCard)
    .filter((review): review is string => Boolean(review));
}

function extractCardsFromContainer(container: Element): string[] {
  const grouped = new Map<Element, Element[]>();
  for (const element of container.querySelectorAll("article, li, [role='listitem'], div")) {
    const parent = element.parentElement;
    if (!parent || parent === container.parentElement) continue;
    const siblings = Array.from(parent.children).filter(
      (sibling) => sibling.tagName === element.tagName && hasReviewSignal(sibling),
    );
    if (siblings.length >= 2) grouped.set(parent, siblings);
  }

  const cards = [...grouped.values()].flat();
  const uniqueCards = Array.from(new Set(cards)).filter(
    (card) => !cards.some((other) => other !== card && card.contains(other) && hasReviewSignal(other)),
  );
  return uniqueCards.map(extractReviewFromCard).filter((review): review is string => Boolean(review));
}

async function extractReviewsHeuristically(doc: Document, allowDomInteract: boolean): Promise<string[]> {
  const section = findReviewSection(doc);
  if (!section) return [];
  if (allowDomInteract && doc === document) await activateReviewSection(section);
  return extractCardsFromContainer(section);
}

function findReviewSubpage(doc: Document, section: Element | null): URL | null {
  const links = Array.from((section ?? doc).querySelectorAll<HTMLAnchorElement>("a[href]"));
  const link = links.find((candidate) => {
    const text = cleanText(textOf(candidate));
    const href = candidate.getAttribute("href") || "";
    if (!/\/danh-gia/i.test(href) && !/xem tất cả.*đánh giá|tất cả đánh giá/i.test(text)) return false;
    try {
      return new URL(candidate.href, window.location.href).origin === window.location.origin;
    } catch {
      return false;
    }
  });
  return link ? new URL(link.href, window.location.href) : null;
}

async function extractStaticReviews(doc: Document): Promise<string[]> {
  const [jsonLd, bottomUp, heuristic] = await Promise.all([
    Promise.resolve(extractFromJsonLd(doc)),
    Promise.resolve(extractReviewsBottomUp(doc)),
    extractReviewsHeuristically(doc, false),
  ]);
  return [...jsonLd, ...bottomUp, ...heuristic];
}

function scrapeFromSelection(): string[] {
  const selection = window.getSelection()?.toString().trim() || "";
  return selection ? deduplicateAndCap(selection.split(/\r?\n+/)) : [];
}

export async function scrapeReviewsFromPage(autoExpand = true): Promise<ScrapeResult> {
  const url = window.location.href;
  const productTitle = getProductTitle();
  const host = window.location.hostname.toLowerCase();
  const site = host.includes("thegioididong")
    ? "thegioididong"
    : host.includes("cellphones")
      ? "cellphones"
      : "generic";
  const selected = scrapeFromSelection();
  if (selected.length) {
    console.debug("[ABSA Scraper]", {
      site: "selection",
      selectionCount: selected.length,
      jsonLdCount: 0,
      bottomUpCount: 0,
      heuristicCount: 0,
      finalCount: selected.length,
    });
    return { site: "selection", productTitle, url, comments: selected };
  }

  const section = findReviewSection(document);
  const [jsonLd, bottomUp, heuristic] = await Promise.all([
    Promise.resolve(extractFromJsonLd(document)),
    Promise.resolve(extractReviewsBottomUp(document)),
    extractReviewsHeuristically(document, autoExpand),
  ]);
  const collected = [...jsonLd, ...bottomUp, ...heuristic];

  if (autoExpand && deduplicateAndCap(collected).length < 5) {
    const reviewSubpage = findReviewSubpage(document, section);
    if (reviewSubpage) {
      try {
        const response = await fetch(reviewSubpage.href, { credentials: "include" });
        if (response.ok && new URL(response.url).origin === window.location.origin) {
          const parsed = new DOMParser().parseFromString(await response.text(), "text/html");
          collected.push(...await extractStaticReviews(parsed));
        }
      } catch (error) {
        console.warn("Không tải được trang review nền; dùng dữ liệu đang có.", error);
      }
    }
  }

  const comments = deduplicateAndCap(collected);
  console.debug("[ABSA Scraper]", {
    site,
    selectionCount: 0,
    jsonLdCount: jsonLd.length,
    bottomUpCount: bottomUp.length,
    heuristicCount: heuristic.length,
    finalCount: comments.length,
  });
  return { site, productTitle, url, comments };
}
