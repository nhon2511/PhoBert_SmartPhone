import type { AspectKey, BatchCommentAnalysis } from "../shared/types";
import { SMARTPHONE_ASPECTS } from "../shared/types";

export const ASPECT_LABELS_VI: Record<AspectKey, string> = {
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

interface Props {
  analyses: BatchCommentAnalysis[];
  selectedAspect: AspectKey | "ALL";
  onSelectAspect: (aspect: AspectKey | "ALL") => void;
}

export function computeAspectStats(analyses: BatchCommentAnalysis[]): AspectStats[] {
  return SMARTPHONE_ASPECTS.map((aspect) => {
    let positive = 0;
    let neutral = 0;
    let negative = 0;

    for (const analysis of analyses) {
      const result = analysis.results.find((item) => item.aspect === aspect);
      if (result?.sentiment === "Positive") positive += 1;
      else if (result?.sentiment === "Neutral") neutral += 1;
      else if (result?.sentiment === "Negative") negative += 1;
    }

    return { aspect, positive, neutral, negative, total: positive + neutral + negative };
  }).sort((left, right) => right.total - left.total);
}

export function AspectBars({ analyses, selectedAspect, onSelectAspect }: Props) {
  const stats = computeAspectStats(analyses);

  return (
    <section aria-label="Thống kê cảm xúc theo khía cạnh" style={{ display: "grid", gap: 7 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 6, color: "#64748b", fontSize: 10 }}>
        <span>Chọn khía cạnh để lọc review</span>
        <span aria-label="Chú giải">
          <b style={{ color: "#16a34a" }}>● Tích cực </b>
          <b style={{ color: "#94a3b8" }}>● Trung lập </b>
          <b style={{ color: "#dc2626" }}>● Tiêu cực</b>
        </span>
      </div>
      {stats.map((stat) => {
        const selected = selectedAspect === stat.aspect;
        const positivePct = stat.total ? (stat.positive / stat.total) * 100 : 0;
        const neutralPct = stat.total ? (stat.neutral / stat.total) * 100 : 0;
        const negativePct = stat.total ? (stat.negative / stat.total) * 100 : 0;

        return (
          <button
            type="button"
            key={stat.aspect}
            onClick={() => onSelectAspect(selected ? "ALL" : stat.aspect)}
            aria-pressed={selected}
            style={{
              padding: "7px 9px",
              borderRadius: 8,
              border: selected ? "1.5px solid #2563eb" : "1px solid #e2e8f0",
              background: selected ? "#eff6ff" : "#fff",
              cursor: "pointer",
              textAlign: "left",
            }}
          >
            <span style={{ display: "flex", justifyContent: "space-between", gap: 8, marginBottom: 5, fontSize: 11, fontWeight: 600, color: "#1e293b" }}>
              <span>{ASPECT_LABELS_VI[stat.aspect]}</span>
              <span style={{ color: "#64748b", fontWeight: 500 }}>
                {stat.total ? `${stat.positive}+ / ${stat.neutral}= / ${stat.negative}- (${stat.total})` : "Chưa có kết quả"}
              </span>
            </span>
            <span style={{ height: 7, width: "100%", background: "#f1f5f9", borderRadius: 999, overflow: "hidden", display: "flex" }}>
              {stat.total > 0 && (
                <>
                  <span style={{ width: `${positivePct}%`, background: "#16a34a" }} />
                  <span style={{ width: `${neutralPct}%`, background: "#94a3b8" }} />
                  <span style={{ width: `${negativePct}%`, background: "#dc2626" }} />
                </>
              )}
            </span>
          </button>
        );
      })}
    </section>
  );
}
