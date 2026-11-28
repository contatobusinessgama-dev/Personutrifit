import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  CircumferenceKey,
  CircumferenceTraceLine,
} from "../utils/weeklyPhotoStorage";

export function getCircumferenceColor(key: CircumferenceKey): string {
  switch (key) {
    case "abdomenCm":
    case "waistCm":
      return "#FF6B00"; // Core / Barriga & Cintura (Solar Orange)
    case "chestCm":
    case "neckCm":
      return "#38BDF8"; // Upper Torso / Peito & Pescoço (Sky Cyan)
    case "hipCm":
    case "thighRightCm":
    case "thighLeftCm":
    case "calfCm":
      return "#10B981"; // Lower Body / Quadril & Pernas (Emerald)
    case "armRightCm":
    case "armLeftCm":
      return "#F59E0B"; // Arms / Braços (Amber)
    default:
      return "#FF6B00";
  }
}

interface PositionedTrace {
  trace: CircumferenceTraceLine;
  color: string;
  sx1: number;
  sx2: number;
  sy: number;
  midX: number;
  spanW: number;
  arcDepth: number;
  labelSide: "left" | "right";
  labelX: number;
  labelY: number;
  anchorX: number;
}

function computeTraceLayout(
  traces: CircumferenceTraceLine[],
  vbW: number,
  vbH: number,
  compact: boolean
): PositionedTrace[] {
  if (!traces.length) return [];

  const sorted = [...traces].sort((a, b) => a.y - b.y);
  const badgeH = compact ? 38 : 34;
  const minGapY = compact ? 44 : 40;
  const edgePad = compact ? 18 : 22;

  let lastLeftY = -999;
  let lastRightY = -999;

  return sorted.map((trace, idx) => {
    const sx1 = (trace.x1 / 1000) * vbW;
    const sx2 = (trace.x2 / 1000) * vbW;
    const sy = (trace.y / 1000) * vbH;
    const midX = (sx1 + sx2) / 2;
    const spanW = Math.max(20, sx2 - sx1);
    const arcDepth = Math.min(28, Math.max(8, spanW * 0.12));

    // Prefer side with more room (or alternate to keep labels balanced)
    let labelSide: "left" | "right";
    if (trace.key === "armRightCm" || trace.key === "thighRightCm") {
      labelSide = "left";
    } else if (trace.key === "armLeftCm" || trace.key === "thighLeftCm") {
      labelSide = "right";
    } else {
      const spaceLeft = sx1;
      const spaceRight = vbW - sx2;
      if (Math.abs(spaceLeft - spaceRight) > 90) {
        labelSide = spaceRight >= spaceLeft ? "right" : "left";
      } else {
        labelSide = idx % 2 === 0 ? "right" : "left";
      }
    }

    // Vertical de-collision per side
    let labelY = sy;
    if (labelSide === "left") {
      if (labelY - lastLeftY < minGapY) {
        labelY = lastLeftY + minGapY;
      }
      labelY = Math.min(vbH - badgeH * 0.8, Math.max(badgeH * 0.8, labelY));
      lastLeftY = labelY;
    } else {
      if (labelY - lastRightY < minGapY) {
        labelY = lastRightY + minGapY;
      }
      labelY = Math.min(vbH - badgeH * 0.8, Math.max(badgeH * 0.8, labelY));
      lastRightY = labelY;
    }

    const labelX = labelSide === "left" ? edgePad : vbW - edgePad;
    const anchorX = labelSide === "left" ? sx1 : sx2;

    return {
      trace,
      color: getCircumferenceColor(trace.key),
      sx1,
      sx2,
      sy,
      midX,
      spanW,
      arcDepth,
      labelSide,
      labelX,
      labelY,
      anchorX,
    };
  });
}

interface AnnotatedProgressPhotoProps {
  src: string;
  alt: string;
  traces?: CircumferenceTraceLine[];
  showTraces: boolean;
  highlightedKey?: CircumferenceKey | null;
  onSelectTrace?: (key: CircumferenceKey) => void;
  onImageClick?: () => void;
  compact?: boolean;
  className?: string;
}

export const AnnotatedProgressPhoto: React.FC<AnnotatedProgressPhotoProps> = ({
  src,
  alt,
  traces = [],
  showTraces,
  highlightedKey = null,
  onSelectTrace,
  onImageClick,
  compact = false,
  className = "",
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [containerSize, setContainerSize] = useState<{ w: number; h: number }>({
    w: 0,
    h: 0,
  });
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number }>({
    w: 750,
    h: 1000,
  });

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setContainerSize({
          w: Math.round(rect.width),
          h: Math.round(rect.height),
        });
      }
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Compute pixel-exact fitted dimensions so normalized 0..1000 coordinates
  // map 1:1 onto the visible image pixels with zero crop drift or aspect stretch
  const fittedBox = useMemo(() => {
    if (
      containerSize.w <= 0 ||
      containerSize.h <= 0 ||
      naturalSize.w <= 0 ||
      naturalSize.h <= 0
    ) {
      return null;
    }
    const scale = Math.min(
      containerSize.w / naturalSize.w,
      containerSize.h / naturalSize.h
    );
    return {
      width: Math.max(1, Math.round(naturalSize.w * scale)),
      height: Math.max(1, Math.round(naturalSize.h * scale)),
    };
  }, [containerSize, naturalSize]);

  const vbW = 1000;
  const vbH = useMemo(() => {
    if (naturalSize.w <= 0 || naturalSize.h <= 0) return 1333;
    return Math.max(
      400,
      Math.min(2500, Math.round((naturalSize.h / naturalSize.w) * vbW))
    );
  }, [naturalSize]);

  const layout = useMemo(
    () => (showTraces ? computeTraceLayout(traces, vbW, vbH, compact) : []),
    [showTraces, traces, vbW, vbH, compact]
  );

  const hasVisibleTraces = showTraces && layout.length > 0;

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-full flex items-center justify-center bg-[#0B0B0D] overflow-hidden select-none ${className}`}
    >
      <div
        style={
          fittedBox
            ? { width: `${fittedBox.width}px`, height: `${fittedBox.height}px` }
            : undefined
        }
        className={`relative ${
          fittedBox ? "" : "w-full h-full"
        } flex items-center justify-center`}
      >
        <img
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          onLoad={(e) => {
            const img = e.currentTarget;
            if (img.naturalWidth > 0 && img.naturalHeight > 0) {
              setNaturalSize({
                w: img.naturalWidth,
                h: img.naturalHeight,
              });
            }
          }}
          onClick={onImageClick}
          className={`block w-full h-full object-contain ${
            onImageClick ? "cursor-pointer" : ""
          }`}
        />

        {hasVisibleTraces && (
          <svg
            viewBox={`0 0 ${vbW} ${vbH}`}
            preserveAspectRatio="xMidYMid meet"
            aria-label="Traços de circunferência medidos por IA"
            className="absolute inset-0 w-full h-full pointer-events-none"
          >
            {layout.map((item) => {
              const isHighlighted = highlightedKey === item.trace.key;
              const isDimmed =
                highlightedKey !== null && highlightedKey !== item.trace.key;

              const backPath = `M ${item.sx1} ${item.sy} Q ${item.midX} ${
                item.sy - item.arcDepth * 0.65
              } ${item.sx2} ${item.sy}`;
              const frontPath = `M ${item.sx1} ${item.sy} Q ${item.midX} ${
                item.sy + item.arcDepth
              } ${item.sx2} ${item.sy}`;

              const strokeW = isHighlighted
                ? compact
                  ? 8
                  : 6.5
                : compact
                ? 5.5
                : 4.5;
              const pinR = isHighlighted
                ? compact
                  ? 11
                  : 9
                : compact
                ? 8
                : 6.5;

              const tagText =
                !compact || isHighlighted
                  ? `${item.trace.label} ${item.trace.cm.toFixed(1)}cm`
                  : `${item.trace.cm.toFixed(0)}cm`;
              const fontSize = compact ? (isHighlighted ? 28 : 25) : 23;
              const charW = fontSize * 0.58;
              const pillW = Math.max(
                compact ? 84 : 112,
                tagText.length * charW + 24
              );
              const pillH = compact ? 36 : 32;
              const pillX =
                item.labelSide === "left"
                  ? item.labelX
                  : item.labelX - pillW;
              const pillY = item.labelY - pillH / 2;
              const leaderEndX =
                item.labelSide === "left" ? pillX + pillW : pillX;

              return (
                <g
                  key={item.trace.key}
                  style={{
                    opacity: isDimmed ? 0.24 : 1,
                    transition: "opacity 180ms ease",
                  }}
                >
                  {/* Back dashed circumference arc (gives 3D tape-measure depth) */}
                  <path
                    d={backPath}
                    fill="none"
                    stroke={item.color}
                    strokeWidth={strokeW * 0.65}
                    strokeDasharray="10 8"
                    strokeLinecap="round"
                    opacity={0.45}
                  />

                  {/* Dark contrast halo behind front arc so trace stays readable on bright or dark clothing */}
                  <path
                    d={frontPath}
                    fill="none"
                    stroke="rgba(11, 11, 13, 0.82)"
                    strokeWidth={strokeW + 4.5}
                    strokeLinecap="round"
                  />

                  {/* Front solid circumference arc */}
                  <path
                    d={frontPath}
                    fill="none"
                    stroke={item.color}
                    strokeWidth={strokeW}
                    strokeLinecap="round"
                  />

                  {/* Interactive hit target along the trace */}
                  {onSelectTrace && (
                    <path
                      d={frontPath}
                      fill="none"
                      stroke="transparent"
                      strokeWidth={34}
                      className="pointer-events-auto cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectTrace(item.trace.key);
                      }}
                    />
                  )}

                  {/* Endpoint anchor pins */}
                  <circle
                    cx={item.sx1}
                    cy={item.sy}
                    r={pinR + 2.5}
                    fill="#0B0B0D"
                  />
                  <circle
                    cx={item.sx1}
                    cy={item.sy}
                    r={pinR}
                    fill={item.color}
                  />
                  <circle
                    cx={item.sx2}
                    cy={item.sy}
                    r={pinR + 2.5}
                    fill="#0B0B0D"
                  />
                  <circle
                    cx={item.sx2}
                    cy={item.sy}
                    r={pinR}
                    fill={item.color}
                  />

                  {/* Leader connector from endpoint to measurement tag */}
                  <line
                    x1={item.anchorX}
                    y1={item.sy}
                    x2={leaderEndX}
                    y2={item.labelY}
                    stroke="rgba(11, 11, 13, 0.75)"
                    strokeWidth={4}
                  />
                  <line
                    x1={item.anchorX}
                    y1={item.sy}
                    x2={leaderEndX}
                    y2={item.labelY}
                    stroke={item.color}
                    strokeWidth={2.2}
                    strokeDasharray="5 4"
                  />

                  {/* Measurement tag box */}
                  <g
                    className={
                      onSelectTrace ? "pointer-events-auto cursor-pointer" : ""
                    }
                    onClick={
                      onSelectTrace
                        ? (e) => {
                            e.stopPropagation();
                            onSelectTrace(item.trace.key);
                          }
                        : undefined
                    }
                  >
                    <rect
                      x={pillX}
                      y={pillY}
                      width={pillW}
                      height={pillH}
                      rx={8}
                      fill="rgba(11, 11, 13, 0.88)"
                      stroke={item.color}
                      strokeWidth={isHighlighted ? 3.2 : 2}
                    />
                    <text
                      x={pillX + pillW / 2}
                      y={item.labelY + fontSize * 0.34}
                      textAnchor="middle"
                      fill="#FFFFFF"
                      fontSize={fontSize}
                      fontWeight={700}
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    >
                      {tagText}
                    </text>
                  </g>
                </g>
              );
            })}
          </svg>
        )}
      </div>
    </div>
  );
};

/**
 * Renders the progress photo + circumference trace overlay + footer stamp
 * onto an offscreen canvas and downloads it as a crisp PNG file.
 */
export async function downloadAnnotatedPhotoPng(params: {
  src: string;
  traces?: CircumferenceTraceLine[];
  angleLabel: string;
  weekLabel: string;
  dateLabel: string;
  weightLabel?: string;
  fileName?: string;
}): Promise<void> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = "anonymous";
    el.onload = () => resolve(el);
    el.onerror = () =>
      reject(new Error("Não foi possível carregar a foto para exportação."));
    el.src = params.src;
  });

  const w = Math.max(480, img.naturalWidth || 750);
  const h = Math.max(480, img.naturalHeight || 1000);
  const footerH = Math.round(Math.max(54, h * 0.065));

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h + footerH;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Navegador sem suporte para exportação PNG.");
  }

  // Background + photo
  ctx.fillStyle = "#0B0B0D";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, w, h);

  // Draw circumference traces scaled to native image pixels
  const vbW = 1000;
  const vbH = Math.round((h / w) * vbW);
  const layout = computeTraceLayout(params.traces || [], vbW, vbH, false);
  const scaleX = w / vbW;
  const scaleY = h / vbH;

  for (const item of layout) {
    const x1 = item.sx1 * scaleX;
    const x2 = item.sx2 * scaleX;
    const y = item.sy * scaleY;
    const midX = item.midX * scaleX;
    const arcD = item.arcDepth * scaleY;
    const strokeW = Math.max(2.5, w * 0.0045);

    // Back dashed arc
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x1, y);
    ctx.quadraticCurveTo(midX, y - arcD * 0.65, x2, y);
    ctx.strokeStyle = item.color;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = strokeW * 0.7;
    ctx.setLineDash([8 * scaleX, 6 * scaleX]);
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.restore();

    // Front contrast halo
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x1, y);
    ctx.quadraticCurveTo(midX, y + arcD, x2, y);
    ctx.strokeStyle = "rgba(11, 11, 13, 0.85)";
    ctx.lineWidth = strokeW + 4;
    ctx.lineCap = "round";
    ctx.stroke();

    // Front solid arc
    ctx.strokeStyle = item.color;
    ctx.lineWidth = strokeW;
    ctx.stroke();
    ctx.restore();

    // Endpoint pins
    const pinR = Math.max(4, w * 0.0065);
    for (const px of [x1, x2]) {
      ctx.beginPath();
      ctx.arc(px, y, pinR + 2, 0, Math.PI * 2);
      ctx.fillStyle = "#0B0B0D";
      ctx.fill();

      ctx.beginPath();
      ctx.arc(px, y, pinR, 0, Math.PI * 2);
      ctx.fillStyle = item.color;
      ctx.fill();
    }

    // Label tag + leader line
    const tagText = `${item.trace.label} ${item.trace.cm.toFixed(1)} cm`;
    const fontSize = Math.max(13, Math.round(w * 0.021));
    ctx.font = `700 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    const textMetrics = ctx.measureText(tagText);
    const padX = Math.round(fontSize * 0.6);
    const pillW = Math.round(textMetrics.width + padX * 2);
    const pillH = Math.round(fontSize * 1.65);

    const anchorX = item.anchorX * scaleX;
    const labelY = item.labelY * scaleY;
    const labelEdgeX = item.labelX * scaleX;
    const pillX =
      item.labelSide === "left"
        ? Math.max(10, labelEdgeX)
        : Math.min(w - pillW - 10, labelEdgeX - pillW);
    const pillY = Math.max(
      10,
      Math.min(h - pillH - 10, labelY - pillH / 2)
    );
    const leaderEndX = item.labelSide === "left" ? pillX + pillW : pillX;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(anchorX, y);
    ctx.lineTo(leaderEndX, pillY + pillH / 2);
    ctx.strokeStyle = item.color;
    ctx.lineWidth = Math.max(1.5, w * 0.0022);
    ctx.setLineDash([4, 4]);
    ctx.stroke();
    ctx.restore();

    // Rounded pill box
    const radius = 6;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(pillX, pillY, pillW, pillH, radius);
    ctx.fillStyle = "rgba(11, 11, 13, 0.88)";
    ctx.fill();
    ctx.strokeStyle = item.color;
    ctx.lineWidth = Math.max(1.5, w * 0.0022);
    ctx.stroke();

    ctx.fillStyle = "#FFFFFF";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(tagText, pillX + pillW / 2, pillY + pillH / 2 + 1);
    ctx.restore();
  }

  // Clean dark footer stamp
  ctx.fillStyle = "#151518";
  ctx.fillRect(0, h, w, footerH);
  ctx.strokeStyle = "#26262B";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, h + 0.5);
  ctx.lineTo(w, h + 0.5);
  ctx.stroke();

  const footerFont = Math.max(13, Math.round(footerH * 0.28));
  ctx.fillStyle = "#FF6B00";
  ctx.font = `800 ${footerFont}px system-ui, -apple-system, sans-serif`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(
    `Personal Nutri Fit · ${params.angleLabel}`,
    Math.round(w * 0.03),
    h + footerH / 2
  );

  const metaParts = [params.weekLabel, params.dateLabel, params.weightLabel]
    .filter(Boolean)
    .join(" · ");
  ctx.fillStyle = "#D4D4D8";
  ctx.font = `600 ${footerFont}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.textAlign = "right";
  ctx.fillText(metaParts, w - Math.round(w * 0.03), h + footerH / 2);

  const dataUrl = canvas.toDataURL("image/png");
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download =
    params.fileName ||
    `evolucao-${params.angleLabel.toLowerCase()}-${params.dateLabel.replace(
      /\//g,
      "-"
    )}.png`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
