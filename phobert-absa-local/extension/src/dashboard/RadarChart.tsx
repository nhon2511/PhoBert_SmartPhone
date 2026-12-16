import { useState } from "react";
import type { AspectKey } from "../shared/types";
import { ASPECT_LABELS_VI, type AspectComparisonRow } from "../shared/analysis";
import { formatPercent, formatSignedPoints } from "./format";

export interface RadarChartProps {
  rows: AspectComparisonRow[];
  leftLabel: string;
  rightLabel: string;
  activeAspect: AspectKey | "ALL";
  onSelectAspect: (aspect: AspectKey) => void;
}

type RadarMetricMode = "net" | "positive";

const SVG_WIDTH = 520;
const SVG_HEIGHT = 390;
const CENTER_X = 260;
const CENTER_Y = 195;
const MAX_RADIUS = 124;
const RING_FRACTIONS = [0.25, 0.5, 0.75, 1] as const;

function polarPoint(angle: number, radius: number): { x: number; y: number } {
  return {
    x: CENTER_X + radius * Math.cos(angle),
    y: CENTER_Y + radius * Math.sin(angle),
  };
}

function normalizeValue(row: AspectComparisonRow, side: "left" | "right", mode: RadarMetricMode): number {
  if (mode === "net") {
    const score = side === "left" ? row.leftNetScore : row.rightNetScore;
    return Math.max(0, Math.min(1, (score + 100) / 200));
  }
  const rate = side === "left" ? row.leftPositiveRate : row.rightPositiveRate;
  return Math.max(0, Math.min(1, rate / 100));
}

function toPolygonPoints(coords: Array<{ x: number; y: number }>): string {
  return coords.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(" ");
}

export function RadarChart({
  rows,
  leftLabel,
  rightLabel,
  activeAspect,
  onSelectAspect,
}: RadarChartProps) {
  const [metricMode, setMetricMode] = useState<RadarMetricMode>("net");
  const [hoveredAspect, setHoveredAspect] = useState<AspectKey | null>(null);

  const count = rows.length || 10;
  const angles = rows.map((_, index) => -Math.PI / 2 + (index * 2 * Math.PI) / count);

  const leftPoints = rows.map((row, index) => (
    polarPoint(angles[index], MAX_RADIUS * normalizeValue(row, "left", metricMode))
  ));
  const rightPoints = rows.map((row, index) => (
    polarPoint(angles[index], MAX_RADIUS * normalizeValue(row, "right", metricMode))
  ));

  const inspectedAspect = hoveredAspect ?? (activeAspect !== "ALL" ? activeAspect : null);
  const inspectedRow = inspectedAspect ? rows.find((row) => row.aspect === inspectedAspect) ?? null : null;

  const ringLabels = metricMode === "net"
    ? ["-50", "0", "+50", "+100"]
    : ["25%", "50%", "75%", "100%"];

  return (
    <section className="card radar-card">
      <div className="card-heading stacked-heading">
        <div>
          <p className="section-kicker">BIỂU ĐỒ RADAR</p>
          <h3>Phủ 10 khía cạnh A vs B</h3>
        </div>
        <div className="radar-mode-tabs" role="group" aria-label="Thang đo biểu đồ Radar">
          <button
            type="button"
            className={metricMode === "net" ? "active" : ""}
            onClick={() => setMetricMode("net")}
          >
            Cảm nhận ròng
          </button>
          <button
            type="button"
            className={metricMode === "positive" ? "active" : ""}
            onClick={() => setMetricMode("positive")}
          >
            Tỷ lệ tích cực
          </button>
        </div>
      </div>

      <div className="legend radar-legend">
        <span><i className="legend-dot slot-a" />Máy A: {leftLabel}</span>
        <span><i className="legend-dot slot-b" />Máy B: {rightLabel}</span>
      </div>

      <div className="radar-wrap">
        <svg
          className="radar-svg"
          viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
          role="img"
          aria-label="Biểu đồ Radar so sánh 10 khía cạnh giữa Máy A và Máy B"
        >
          {RING_FRACTIONS.map((fraction, idx) => {
            const radius = MAX_RADIUS * fraction;
            const ringCoords = angles.map((angle) => polarPoint(angle, radius));
            const isNeutralBoundary = metricMode === "net" && fraction === 0.5;
            return (
              <g key={fraction}>
                <polygon
                  points={toPolygonPoints(ringCoords)}
                  fill="none"
                  stroke={isNeutralBoundary ? "#94a3b8" : "#e2e8f0"}
                  strokeWidth={isNeutralBoundary ? 1.2 : 1}
                  strokeDasharray={isNeutralBoundary ? "4 3" : undefined}
                />
                <text
                  x={CENTER_X + 4}
                  y={CENTER_Y - radius + 10}
                  fill="#8a97ad"
                  fontSize="9.5"
                  fontWeight="650"
                >
                  {ringLabels[idx]}
                </text>
              </g>
            );
          })}

          {angles.map((angle, index) => {
            const end = polarPoint(angle, MAX_RADIUS);
            const row = rows[index];
            const isFocused = row.aspect === hoveredAspect || row.aspect === activeAspect;
            return (
              <line
                key={row.aspect}
                x1={CENTER_X}
                y1={CENTER_Y}
                x2={end.x}
                y2={end.y}
                stroke={isFocused ? "#64748b" : "#e2e8f0"}
                strokeWidth={isFocused ? 1.3 : 1}
              />
            );
          })}

          {rows.length > 0 && (
            <>
              <polygon
                points={toPolygonPoints(leftPoints)}
                fill="rgba(37, 99, 235, 0.22)"
                stroke="#2563eb"
                strokeWidth={2.2}
                strokeLinejoin="round"
              />
              <polygon
                points={toPolygonPoints(rightPoints)}
                fill="rgba(124, 58, 237, 0.20)"
                stroke="#7c3aed"
                strokeWidth={2.2}
                strokeLinejoin="round"
              />
            </>
          )}

          {leftPoints.map((point, index) => {
            const row = rows[index];
            const isFocused = row.aspect === hoveredAspect || row.aspect === activeAspect;
            return (
              <circle
                key={`a-${row.aspect}`}
                cx={point.x}
                cy={point.y}
                r={isFocused ? 4.5 : 3.2}
                fill="#2563eb"
                stroke="#fff"
                strokeWidth={1.3}
              />
            );
          })}

          {rightPoints.map((point, index) => {
            const row = rows[index];
            const isFocused = row.aspect === hoveredAspect || row.aspect === activeAspect;
            return (
              <circle
                key={`b-${row.aspect}`}
                cx={point.x}
                cy={point.y}
                r={isFocused ? 4.5 : 3.2}
                fill="#7c3aed"
                stroke="#fff"
                strokeWidth={1.3}
              />
            );
          })}

          {rows.map((row, index) => {
            const angle = angles[index];
            const cos = Math.cos(angle);
            const pos = polarPoint(angle, MAX_RADIUS + 24);
            const textAnchor = Math.abs(cos) < 0.2 ? "middle" : cos > 0 ? "start" : "end";
            const isFocused = row.aspect === hoveredAspect || row.aspect === activeAspect;
            return (
              <text
                key={`label-${row.aspect}`}
                x={pos.x}
                y={pos.y}
                textAnchor={textAnchor}
                dominantBaseline="central"
                className={`radar-axis-label ${isFocused ? "focused" : ""}`}
                onMouseEnter={() => setHoveredAspect(row.aspect)}
                onMouseLeave={() => setHoveredAspect(null)}
                onClick={() => onSelectAspect(row.aspect)}
              >
                {ASPECT_LABELS_VI[row.aspect]}
              </text>
            );
          })}
        </svg>
      </div>

      <div className="radar-readout">
        {inspectedRow ? (
          <>
            <strong>{ASPECT_LABELS_VI[inspectedRow.aspect]}</strong>
            <span>
              Máy A: <b>{formatSignedPoints(inspectedRow.leftNetScore)}</b> ròng ({formatPercent(inspectedRow.leftPositiveRate, 1)} tích cực)
            </span>
            <span>·</span>
            <span>
              Máy B: <b>{formatSignedPoints(inspectedRow.rightNetScore)}</b> ròng ({formatPercent(inspectedRow.rightPositiveRate, 1)} tích cực)
            </span>
          </>
        ) : (
          <span>Di chuột hoặc bấm vào một khía cạnh trên biểu đồ để đối chiếu chi tiết</span>
        )}
      </div>
    </section>
  );
}
