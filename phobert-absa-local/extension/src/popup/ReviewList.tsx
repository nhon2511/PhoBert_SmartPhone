import { useState } from "react";
import type { AspectKey, BatchCommentAnalysis, SpamComment } from "../shared/types";
import { ASPECT_LABELS_VI } from "./AspectBars";

interface Props {
  analyses: BatchCommentAnalysis[];
  spamComments: SpamComment[];
  selectedAspect: AspectKey | "ALL";
  onClearAspect: () => void;
}

const SENTIMENT_BADGES = {
  Positive: { background: "#dcfce7", color: "#15803d", label: "Tích cực" },
  Neutral: { background: "#f1f5f9", color: "#475569", label: "Trung lập" },
  Negative: { background: "#fee2e2", color: "#b91c1c", label: "Tiêu cực" },
} as const;

export function ReviewList({ analyses, spamComments, selectedAspect, onClearAspect }: Props) {
  const [showSpam, setShowSpam] = useState(false);
  // PhoBERT currently predicts every configured aspect for every clean review.
  // Selecting an aspect therefore changes the prediction being inspected; it
  // must not be presented as a filter for reviews that "mention" that aspect.
  const filtered = analyses;

  return (
    <div style={{ display: "grid", gap: 9 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <strong style={{ fontSize: 11, color: "#334155" }}>
          {selectedAspect === "ALL"
            ? `Bình luận sạch (${filtered.length})`
            : `Nhãn dự đoán: ${ASPECT_LABELS_VI[selectedAspect]} (${filtered.length})`}
        </strong>
        {selectedAspect !== "ALL" && (
          <button type="button" onClick={onClearAspect} style={{ border: 0, borderRadius: 6, padding: "3px 8px", cursor: "pointer" }}>
            Xem tất cả
          </button>
        )}
      </div>

      <div style={{ display: "grid", gap: 7, maxHeight: 280, overflowY: "auto" }}>
        {filtered.length === 0 ? (
          <div style={{ padding: 12, textAlign: "center", color: "#64748b", fontSize: 12 }}>Không có bình luận phù hợp.</div>
        ) : filtered.map((item, index) => (
          <article key={`${index}-${item.comment.slice(0, 24)}`} style={{ padding: 9, border: "1px solid #e2e8f0", borderRadius: 8, background: "#fff", fontSize: 11 }}>
            <div style={{ color: "#1e293b", lineHeight: 1.45, marginBottom: 6 }}>{item.comment}</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
              {(selectedAspect === "ALL"
                ? item.results
                : item.results.filter((result) => result.aspect === selectedAspect)
              ).map((result, resultIndex) => {
                const badge = SENTIMENT_BADGES[result.sentiment];
                return (
                  <span key={`${result.aspect}-${resultIndex}`} style={{ background: badge.background, color: badge.color, padding: "2px 6px", borderRadius: 999, fontSize: 10, fontWeight: 600 }}>
                    {ASPECT_LABELS_VI[result.aspect]}: {badge.label}
                  </span>
                );
              })}
            </div>
          </article>
        ))}
      </div>

      {spamComments.length > 0 && (
        <section style={{ borderTop: "1px solid #e2e8f0", paddingTop: 8 }}>
          <button type="button" onClick={() => setShowSpam((visible) => !visible)} aria-expanded={showSpam} style={{ width: "100%", textAlign: "left", border: "1px solid #fecaca", borderRadius: 6, padding: "6px 9px", background: "#fef2f2", color: "#b91c1c", fontSize: 11, fontWeight: 600, cursor: "pointer" }}>
            {showSpam ? "▼" : "▶"} {spamComments.length} bình luận bị bộ lọc đánh dấu spam
          </button>
          {showSpam && (
            <div style={{ display: "grid", gap: 5, marginTop: 6, maxHeight: 150, overflowY: "auto" }}>
              {spamComments.map((spam, index) => (
                <div key={`${index}-${spam.comment.slice(0, 24)}`} style={{ padding: "6px 8px", borderRadius: 6, background: "#fff1f2", color: "#7f1d1d", fontSize: 10.5 }}>
                  <div>{spam.comment}</div>
                  <div style={{ marginTop: 3, color: "#991b1b" }}>{spam.reason}</div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
