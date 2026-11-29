import React, { useId } from 'react';
import { AbsoluteFill, useVideoConfig } from 'remotion';
import type { ColorLookId, MaskType, TransitionType } from '../core/types';
import {
  buildColorLookCssFilter,
  getColorLookPreset,
  getStickerSpec,
  interpolateColorMatrix,
} from '../core/creativeCatalog';
import { resolveFontFamilyCss } from '../core/fonts';
import {
  RoughArrow,
  RoughCircle,
  RoughEllipse,
  RoughLine,
  RoughPath,
  RoughRect,
} from './RoughPrimitives';

const bounded = (n: number) => Math.max(0, Math.min(1, n));
const easeOutCubic = (v: number) => 1 - Math.pow(1 - bounded(v), 3);
const easeOutBack = (v: number) => {
  const t = bounded(v);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};

function sanitizeSvgId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_');
}

function formatTimecode(frame: number, fps: number): string {
  const safeFps = Math.max(1, Math.round(fps));
  const f = Math.max(0, Math.floor(frame));
  const ff = f % safeFps;
  const totalSec = Math.floor(f / safeFps);
  const ss = totalSec % 60;
  const mm = Math.floor(totalSec / 60) % 60;
  const hh = Math.floor(totalSec / 3600);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(hh)}:${pad(mm)}:${pad(ss)}:${pad(ff)}`;
}

// ────────────────────────────────────────────────────────────────────────────
// 1. 20 True A/B Cross-Transitions Renderer
// ────────────────────────────────────────────────────────────────────────────

export interface TransitionRenderResult {
  style: React.CSSProperties;
  overlay?: React.ReactNode;
}

/**
 * Computes deterministic incoming/outgoing styles and optional optical overlays
 * for all 20 TransitionType values.
 * Strictly preserves legacy A/B cross-dissolve and Dip-to-Black mathematics.
 */
export function renderTransitionStyles(
  type: TransitionType,
  raw: number,
  p: number,
  role: 'in' | 'out',
  hasOutgoing: boolean,
): TransitionRenderResult {
  const r = bounded(raw);
  const e = bounded(p);

  if (role === 'out') {
    switch (type) {
      case 'dissolve':
        return { style: {} };
      case 'fade':
        // Pro NLE Dip-to-Black: first half fades outgoing clip A smoothly to black
        return { style: { opacity: r < 0.5 ? Math.max(0, 1 - r * 2) : 0 } };
      case 'fade-white':
        return {
          style: {
            opacity: r < 0.5 ? Math.max(0, 1 - r * 2) : 0,
            filter: r < 0.5 ? `brightness(${(1 + r * 1.5).toFixed(2)})` : undefined,
          },
        };
      case 'slide-left':
        return { style: { transform: `translateX(${(-e * 100).toFixed(2)}%)` } };
      case 'slide-right':
        return { style: { transform: `translateX(${(e * 100).toFixed(2)}%)` } };
      case 'slide-up':
        return { style: { transform: `translateY(${(-e * 100).toFixed(2)}%)` } };
      case 'slide-down':
        return { style: { transform: `translateY(${(e * 100).toFixed(2)}%)` } };
      case 'zoom-in':
        return { style: { transform: `scale(${(1 + 0.08 * e).toFixed(4)})` } };
      case 'zoom-out':
        return {
          style: {
            transform: `scale(${(1 - 0.14 * e).toFixed(4)})`,
            opacity: Math.max(0, 1 - e * 0.4),
          },
        };
      case 'spin-zoom':
        return {
          style: {
            transform: `scale(${(1 + 0.32 * e).toFixed(4)}) rotate(${(e * 18).toFixed(2)}deg)`,
            filter: `blur(${(e * 8).toFixed(2)}px)`,
          },
        };
      case 'blur':
        return { style: { filter: `blur(${(e * 14).toFixed(2)}px)` } };
      case 'wipe':
      case 'wipe-up':
      case 'iris-circle':
      case 'diamond-wipe':
      case 'blinds':
      case 'split-open':
        return { style: {} };
      case 'glitch': {
        const peak = Math.sin(r * Math.PI);
        const step = Math.floor(r * 16);
        const jx = Math.sin(step * 12.9898) * 26 * peak;
        const jy = Math.cos(step * 78.233) * 8 * peak;
        return {
          style: {
            transform: `translate(${(-jx * 0.7).toFixed(1)}px, ${(-jy * 0.5).toFixed(1)}px)`,
            filter: `hue-rotate(${(peak * 65).toFixed(0)}deg) contrast(${(1 + peak * 0.4).toFixed(2)})`,
            opacity: r < 0.55 ? 1 : bounded(1 - (r - 0.55) / 0.25),
          },
        };
      }
      case 'film-burn': {
        const peak = Math.sin(r * Math.PI);
        return {
          style: {
            filter: `brightness(${(1 + peak * 0.65).toFixed(2)}) saturate(${(1 + peak * 0.55).toFixed(2)})`,
          },
        };
      }
      case 'light-flash': {
        const peak = Math.pow(Math.sin(r * Math.PI), 0.75);
        return {
          style: {
            filter: `brightness(${(1 + peak * 1.4).toFixed(2)})`,
            opacity: r < 0.52 ? 1 : 0,
          },
        };
      }
      default:
        return { style: {} };
    }
  }

  // role === 'in'
  switch (type) {
    case 'dissolve':
      return { style: { opacity: e } };
    case 'fade':
      if (hasOutgoing) {
        return { style: { opacity: r < 0.5 ? 0 : bounded((r - 0.5) * 2) } };
      }
      return {
        style: {},
        overlay: (
          <AbsoluteFill
            style={{
              background: `rgba(0, 0, 0, ${(1 - e).toFixed(4)})`,
              pointerEvents: 'none',
            }}
          />
        ),
      };
    case 'fade-white': {
      const flashAlpha = hasOutgoing ? Math.max(0, 1 - Math.abs(r - 0.5) * 2) : 1 - e;
      return {
        style: hasOutgoing
          ? { opacity: r < 0.5 ? 0 : bounded((r - 0.5) * 2) }
          : {},
        overlay: (
          <AbsoluteFill
            style={{
              background: `rgba(255, 255, 255, ${(flashAlpha * 0.96).toFixed(4)})`,
              pointerEvents: 'none',
            }}
          />
        ),
      };
    }
    case 'slide-left':
      return { style: { transform: `translateX(${((1 - e) * 100).toFixed(2)}%)` } };
    case 'slide-right':
      return { style: { transform: `translateX(${(-(1 - e) * 100).toFixed(2)}%)` } };
    case 'slide-up':
      return { style: { transform: `translateY(${((1 - e) * 100).toFixed(2)}%)` } };
    case 'slide-down':
      return { style: { transform: `translateY(${(-(1 - e) * 100).toFixed(2)}%)` } };
    case 'zoom-in':
      return { style: { transform: `scale(${(0.88 + 0.12 * e).toFixed(4)})`, opacity: e } };
    case 'zoom-out':
      return { style: { transform: `scale(${(1.22 - 0.22 * e).toFixed(4)})`, opacity: e } };
    case 'spin-zoom':
      return {
        style: {
          transform: `scale(${(0.72 + 0.28 * e).toFixed(4)}) rotate(${(-(1 - e) * 18).toFixed(2)}deg)`,
          opacity: e,
          filter: `blur(${((1 - e) * 8).toFixed(2)}px)`,
        },
      };
    case 'blur':
      return { style: { filter: `blur(${((1 - e) * 14).toFixed(2)}px)`, opacity: e } };
    case 'wipe':
      return { style: { clipPath: `inset(0 ${((1 - e) * 100).toFixed(2)}% 0 0)` } };
    case 'wipe-up':
      return { style: { clipPath: `inset(${((1 - e) * 100).toFixed(2)}% 0 0 0)` } };
    case 'iris-circle':
      return { style: { clipPath: `circle(${(e * 76).toFixed(2)}% at 50% 50%)` } };
    case 'diamond-wipe': {
      const rad = e * 106;
      return {
        style: {
          clipPath: `polygon(50% ${(50 - rad).toFixed(2)}%, ${(50 + rad).toFixed(2)}% 50%, 50% ${(50 + rad).toFixed(2)}%, ${(50 - rad).toFixed(2)}% 50%)`,
        },
      };
    }
    case 'blinds': {
      const slat = (e * 12.5).toFixed(3);
      const mask = `repeating-linear-gradient(90deg, #000 0%, #000 ${slat}%, transparent ${slat}%, transparent 12.5%)`;
      return {
        style: {
          WebkitMaskImage: mask,
          maskImage: mask,
        },
      };
    }
    case 'split-open': {
      const edge = ((1 - e) * 50).toFixed(2);
      return { style: { clipPath: `inset(0 ${edge}% 0 ${edge}%)` } };
    }
    case 'glitch': {
      const peak = Math.sin(r * Math.PI);
      const step = Math.floor(r * 16);
      const jx = Math.sin(step * 12.9898) * 26 * peak;
      const jy = Math.cos(step * 78.233) * 8 * peak;
      const skew = Math.sin(step * 5.7) * 5.5 * peak;
      const band1Y = ((step * 23) % 72) + 8;
      const band2Y = ((step * 41 + 31) % 72) + 12;
      const band3Y = ((step * 17 + 55) % 68) + 16;
      return {
        style: {
          opacity: hasOutgoing ? (r < 0.4 ? 0 : bounded((r - 0.4) / 0.24)) : bounded(r * 2.2),
          transform: `translate(${jx.toFixed(1)}px, ${jy.toFixed(1)}px) skewX(${skew.toFixed(2)}deg)`,
          filter: `saturate(${(1 + peak * 1.15).toFixed(2)}) contrast(${(1 + peak * 0.35).toFixed(2)})`,
        },
        overlay:
          peak > 0.05 ? (
            <AbsoluteFill style={{ pointerEvents: 'none', mixBlendMode: 'screen', opacity: Number((peak * 0.72).toFixed(3)) }}>
              <div
                style={{
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  top: `${band1Y}%`,
                  height: '5.5%',
                  background: 'rgba(34, 211, 238, 0.55)',
                  transform: `translateX(${(jx * 1.35).toFixed(1)}px)`,
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  top: `${band2Y}%`,
                  height: '3.5%',
                  background: 'rgba(244, 63, 94, 0.55)',
                  transform: `translateX(${(-jx * 1.5).toFixed(1)}px)`,
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  top: `${band3Y}%`,
                  height: '2%',
                  background: 'rgba(255, 255, 255, 0.45)',
                  transform: `translateX(${(jx * 0.8).toFixed(1)}px)`,
                }}
              />
            </AbsoluteFill>
          ) : undefined,
      };
    }
    case 'film-burn': {
      const peak = Math.sin(r * Math.PI);
      const cx = (25 + r * 50).toFixed(1);
      const cy = (48 + Math.sin(r * 4.5) * 14).toFixed(1);
      return {
        style: {
          opacity: hasOutgoing ? bounded((r - 0.16) / 0.66) : e,
          filter: `brightness(${(1 + peak * 0.52).toFixed(2)})`,
        },
        overlay:
          peak > 0.02 ? (
            <AbsoluteFill
              style={{
                pointerEvents: 'none',
                mixBlendMode: 'screen',
                opacity: Number((peak * 0.94).toFixed(3)),
                background: `radial-gradient(ellipse 85% 95% at ${cx}% ${cy}%, rgba(255,248,214,0.95) 0%, rgba(255,146,34,0.82) 34%, rgba(220,38,38,0.46) 66%, transparent 100%)`,
              }}
            />
          ) : undefined,
      };
    }
    case 'light-flash': {
      const peak = Math.pow(Math.sin(r * Math.PI), 0.72);
      return {
        style: {
          opacity: hasOutgoing ? (r < 0.48 ? 0 : 1) : bounded(r * 2),
          transform: `scale(${(1 + (1 - e) * 0.06).toFixed(4)})`,
          filter: `brightness(${(1 + peak * 1.15).toFixed(2)})`,
        },
        overlay:
          peak > 0.02 ? (
            <AbsoluteFill
              style={{
                pointerEvents: 'none',
                opacity: Number((peak * 0.96).toFixed(3)),
                background: `radial-gradient(ellipse 90% 75% at 50% 50%, rgba(255,255,255,0.98) 0%, rgba(224,242,254,0.82) 38%, rgba(255,255,255,0.28) 100%)`,
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  top: '46%',
                  height: '8%',
                  background: 'linear-gradient(90deg, transparent, rgba(255,255,255,0.95) 50%, transparent)',
                  filter: 'blur(8px)',
                }}
              />
            </AbsoluteFill>
          ) : undefined,
      };
    }
    default:
      return { style: { opacity: e } };
  }
}

// ────────────────────────────────────────────────────────────────────────────
// 2. Four-Sided Crop + 6-Shape Feathered SVG Mask Wrapper
// ────────────────────────────────────────────────────────────────────────────

function buildStarPolygonPoints(cx: number, cy: number, rx: number, ry: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const angle = (i * Math.PI) / 5 - Math.PI / 2;
    const scale = i % 2 === 0 ? 1 : 0.42;
    pts.push(`${(cx + Math.cos(angle) * rx * scale).toFixed(2)},${(cy + Math.sin(angle) * ry * scale).toFixed(2)}`);
  }
  return pts.join(' ');
}

export function ClipMaskWrapper({
  clipId,
  props,
  borderRadius = 0,
  children,
}: {
  clipId: string;
  props: Record<string, unknown>;
  borderRadius?: number;
  children: React.ReactNode;
}) {
  const reactId = useId();
  const { width: w, height: h } = useVideoConfig();

  const rawTop = Math.max(0, Math.min(48, Number(props.cropTop || 0)));
  const rawRight = Math.max(0, Math.min(48, Number(props.cropRight || 0)));
  const rawBottom = Math.max(0, Math.min(48, Number(props.cropBottom || 0)));
  const rawLeft = Math.max(0, Math.min(48, Number(props.cropLeft || 0)));
  const hasCrop = rawTop > 0 || rawRight > 0 || rawBottom > 0 || rawLeft > 0;

  const maskType = (props.maskType as MaskType) || 'none';
  const hasMask =
    maskType === 'rect' ||
    maskType === 'ellipse' ||
    maskType === 'linear' ||
    maskType === 'diamond' ||
    maskType === 'star';

  if (!hasCrop && !hasMask) {
    return <>{children}</>;
  }

  const ct = rawTop;
  const cb = Math.min(rawBottom, Math.max(0, 96 - ct));
  const cl = rawLeft;
  const cr = Math.min(rawRight, Math.max(0, 96 - cl));
  const cropClipPath = hasCrop
    ? `inset(${ct.toFixed(2)}% ${cr.toFixed(2)}% ${cb.toFixed(2)}% ${cl.toFixed(2)}%${borderRadius > 0 ? ` round ${borderRadius}px` : ''})`
    : undefined;

  const croppedContent = hasCrop ? (
    <div style={{ position: 'absolute', inset: 0, clipPath: cropClipPath }}>{children}</div>
  ) : (
    children
  );

  if (!hasMask) {
    return <>{croppedContent}</>;
  }

  const uid = `cm_${sanitizeSvgId(clipId)}_${sanitizeSvgId(reactId)}`;
  const maskId = `${uid}_mask`;
  const blurId = `${uid}_blur`;
  const gradId = `${uid}_grad`;

  const mx = Number(props.maskX ?? 50);
  const my = Number(props.maskY ?? 50);
  const mwPct = Math.max(2, Math.min(180, Number(props.maskWidth ?? 65)));
  const mhPct = Math.max(2, Math.min(180, Number(props.maskHeight ?? 65)));
  const rot = Number(props.maskRotation ?? 0);
  const radPct = Math.max(0, Math.min(50, Number(props.maskRadius ?? 8)));
  const feather = Math.max(0, Math.min(60, Number(props.maskFeather ?? 0)));
  const invert = Boolean(props.maskInvert);

  const cx = (mx / 100) * w;
  const cy = (my / 100) * h;
  const mw = (mwPct / 100) * w;
  const mh = (mhPct / 100) * h;
  const featherPx = (feather * Math.min(w, h)) / 420;
  const bgFill = invert ? '#ffffff' : '#000000';
  const shapeFill = invert ? '#000000' : '#ffffff';
  const transformAttr = rot !== 0 ? `rotate(${rot.toFixed(2)} ${cx.toFixed(2)} ${cy.toFixed(2)})` : undefined;

  let shapeNode: React.ReactNode = null;
  if (maskType === 'rect') {
    const rPx = (radPct / 100) * Math.min(mw, mh);
    shapeNode = (
      <rect
        x={cx - mw / 2}
        y={cy - mh / 2}
        width={mw}
        height={mh}
        rx={rPx}
        ry={rPx}
        fill={shapeFill}
        transform={transformAttr}
        filter={featherPx > 0.2 ? `url(#${blurId})` : undefined}
      />
    );
  } else if (maskType === 'ellipse') {
    shapeNode = (
      <ellipse
        cx={cx}
        cy={cy}
        rx={mw / 2}
        ry={mh / 2}
        fill={shapeFill}
        transform={transformAttr}
        filter={featherPx > 0.2 ? `url(#${blurId})` : undefined}
      />
    );
  } else if (maskType === 'diamond') {
    const pts = `${cx.toFixed(2)},${(cy - mh / 2).toFixed(2)} ${(cx + mw / 2).toFixed(2)},${cy.toFixed(2)} ${cx.toFixed(2)},${(cy + mh / 2).toFixed(2)} ${(cx - mw / 2).toFixed(2)},${cy.toFixed(2)}`;
    shapeNode = (
      <polygon
        points={pts}
        fill={shapeFill}
        transform={transformAttr}
        filter={featherPx > 0.2 ? `url(#${blurId})` : undefined}
      />
    );
  } else if (maskType === 'star') {
    shapeNode = (
      <polygon
        points={buildStarPolygonPoints(cx, cy, mw / 2, mh / 2)}
        fill={shapeFill}
        transform={transformAttr}
        filter={featherPx > 0.2 ? `url(#${blurId})` : undefined}
      />
    );
  } else if (maskType === 'linear') {
    // Linear half-plane wipe controlled by maskY (split line), maskRotation (angle), and maskFeather (gradient softness)
    const span = Math.max(w, h) * 1.8;
    const soft = Math.max(2, (feather / 100) * Math.min(w, h) * 0.9);
    const stopA = Math.max(0, 50 - (soft / span) * 50);
    const stopB = Math.min(100, 50 + (soft / span) * 50);
    shapeNode = (
      <g transform={transformAttr}>
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset={`${stopA.toFixed(2)}%`} stopColor={invert ? '#000000' : '#ffffff'} />
            <stop offset={`${stopB.toFixed(2)}%`} stopColor={invert ? '#ffffff' : '#000000'} />
          </linearGradient>
        </defs>
        <rect x={cx - span / 2} y={cy - span / 2} width={span} height={span} fill={`url(#${gradId})`} />
      </g>
    );
  }

  return (
    <div style={{ position: 'absolute', inset: 0 }}>
      <svg
        width={0}
        height={0}
        aria-hidden="true"
        style={{ position: 'absolute', width: 0, height: 0, pointerEvents: 'none' }}
      >
        <defs>
          {featherPx > 0.2 && (
            <filter id={blurId} x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation={featherPx.toFixed(2)} />
            </filter>
          )}
          <mask id={maskId} maskUnits="userSpaceOnUse" x="0" y="0" width={w} height={h}>
            {maskType !== 'linear' && <rect x="0" y="0" width={w} height={h} fill={bgFill} />}
            {shapeNode}
          </mask>
        </defs>
      </svg>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          WebkitMaskImage: `url(#${maskId})`,
          maskImage: `url(#${maskId})`,
          WebkitMaskRepeat: 'no-repeat',
          maskRepeat: 'no-repeat',
          WebkitMaskSize: '100% 100%',
          maskSize: '100% 100%',
        }}
      >
        {croppedContent}
      </div>
    </div>
  );
}

// ────────────────────────────────────────────────────────────────────────────
// 3. Deterministic 5x4 SVG feColorMatrix Color Grading & .cube LUT Filter
// ────────────────────────────────────────────────────────────────────────────

export function ColorGradeSvgFilter({
  clipId,
  colorLook,
  colorLookIntensity = 100,
  lutMatrix,
  children,
}: {
  clipId: string;
  colorLook?: ColorLookId | string;
  colorLookIntensity?: number;
  lutMatrix?: number[];
  children: React.ReactNode;
}) {
  const reactId = useId();
  const intensity = Math.max(0, Math.min(100, Number(colorLookIntensity ?? 100)));
  const hasCustomLut = Array.isArray(lutMatrix) && lutMatrix.length === 20;
  const preset = !hasCustomLut ? getColorLookPreset(colorLook) : undefined;
  const targetMatrix = hasCustomLut ? lutMatrix : preset?.colorMatrix;

  if (!targetMatrix || intensity <= 0.5) {
    return <>{children}</>;
  }

  const matrix = interpolateColorMatrix(targetMatrix, intensity);
  const filterId = `cg_${sanitizeSvgId(clipId)}_${sanitizeSvgId(reactId)}`;
  const tint = preset?.tintOverlay;

  return (
    <div style={{ position: 'absolute', inset: 0 }}>
      <svg
        width={0}
        height={0}
        aria-hidden="true"
        style={{ position: 'absolute', width: 0, height: 0, pointerEvents: 'none' }}
      >
        <defs>
          <filter id={filterId} colorInterpolationFilters="sRGB">
            <feColorMatrix type="matrix" values={matrix.map((v) => v.toFixed(5)).join(' ')} />
          </filter>
        </defs>
      </svg>
      <div style={{ position: 'absolute', inset: 0, filter: `url(#${filterId})` }}>{children}</div>
      {tint && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            background: tint.background,
            mixBlendMode: tint.mixBlendMode,
            opacity: Number(((tint.opacity * intensity) / 100).toFixed(3)),
          }}
        />
      )}
    </div>
  );
}

// ────────────────────────────────────────────────────────────────────────────
// 4. Deterministic Visual Finishing FX Overlay
//    (rgbSplit / bloom / letterbox / scanlines / lightLeak)
// ────────────────────────────────────────────────────────────────────────────

export function VisualEffectsOverlay({
  frame,
  fps,
  props,
}: {
  frame: number;
  fps: number;
  props: Record<string, unknown>;
}) {
  const rgbSplit = Math.max(0, Math.min(100, Number(props.rgbSplit || 0)));
  const bloom = Math.max(0, Math.min(100, Number(props.bloom || 0)));
  const letterbox = Math.max(0, Math.min(18, Number(props.letterbox || 0)));
  const scanlines = Math.max(0, Math.min(100, Number(props.scanlines || 0)));
  const lightLeak = Math.max(0, Math.min(100, Number(props.lightLeak || 0)));

  if (rgbSplit <= 0 && bloom <= 0 && letterbox <= 0 && scanlines <= 0 && lightLeak <= 0) {
    return null;
  }

  const t = frame / Math.max(1, fps);
  const rgbShiftPx = (rgbSplit / 100) * 14;
  const leakX1 = 16 + Math.sin(t * 0.65) * 12;
  const leakY1 = 28 + Math.cos(t * 0.5) * 18;
  const leakX2 = 84 + Math.cos(t * 0.58 + 1.1) * 10;
  const leakY2 = 72 + Math.sin(t * 0.45 + 0.7) * 16;
  const scanBarY = ((t * 28) % 120) - 10;

  return (
    <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden' }}>
      {rgbSplit > 0 && (
        <>
          <div
            style={{
              position: 'absolute',
              inset: 0,
              boxShadow: `inset ${rgbShiftPx.toFixed(1)}px 0 ${(rgbShiftPx * 2.2).toFixed(1)}px rgba(255, 40, 80, ${(0.38 * rgbSplit / 100).toFixed(3)}), inset ${(-rgbShiftPx).toFixed(1)}px 0 ${(rgbShiftPx * 2.2).toFixed(1)}px rgba(0, 232, 255, ${(0.38 * rgbSplit / 100).toFixed(3)})`,
              mixBlendMode: 'screen',
            }}
          />
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: `linear-gradient(90deg, rgba(255,30,86,${(0.18 * rgbSplit / 100).toFixed(3)}) 0%, transparent 14%, transparent 86%, rgba(0,225,255,${(0.18 * rgbSplit / 100).toFixed(3)}) 100%)`,
              mixBlendMode: 'screen',
            }}
          />
        </>
      )}

      {bloom > 0 && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            backdropFilter: `blur(${(2 + (bloom / 100) * 10).toFixed(1)}px) brightness(${(1 + (bloom / 100) * 0.25).toFixed(2)})`,
            WebkitBackdropFilter: `blur(${(2 + (bloom / 100) * 10).toFixed(1)}px) brightness(${(1 + (bloom / 100) * 0.25).toFixed(2)})`,
            mixBlendMode: 'screen',
            opacity: Number(((bloom / 100) * 0.42).toFixed(3)),
            background: `radial-gradient(ellipse at 50% 45%, rgba(255,250,240,${((bloom / 100) * 0.22).toFixed(3)}), transparent 75%)`,
          }}
        />
      )}

      {lightLeak > 0 && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            mixBlendMode: 'screen',
            opacity: Number(((lightLeak / 100) * (0.68 + 0.16 * Math.sin(t * 1.4))).toFixed(3)),
            background: `radial-gradient(ellipse 52% 68% at ${leakX1.toFixed(1)}% ${leakY1.toFixed(1)}%, rgba(255,168,54,0.68) 0%, rgba(244,63,94,0.34) 44%, transparent 78%), radial-gradient(ellipse 46% 60% at ${leakX2.toFixed(1)}% ${leakY2.toFixed(1)}%, rgba(254,240,138,0.52) 0%, rgba(249,115,22,0.28) 46%, transparent 78%)`,
          }}
        />
      )}

      {scanlines > 0 && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            opacity: Number(((scanlines / 100) * 0.72).toFixed(3)),
            backgroundImage:
              'repeating-linear-gradient(0deg, rgba(0,0,0,0.48) 0px, rgba(0,0,0,0.48) 1.5px, transparent 1.5px, transparent 4px)',
          }}
        >
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: `${scanBarY.toFixed(2)}%`,
              height: '9%',
              background: 'linear-gradient(180deg, transparent, rgba(255,255,255,0.12), transparent)',
            }}
          />
        </div>
      )}

      {letterbox > 0 && (
        <>
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: 0,
              height: `${letterbox.toFixed(2)}%`,
              background: '#000000',
            }}
          />
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              height: `${letterbox.toFixed(2)}%`,
              background: '#000000',
            }}
          />
        </>
      )}
    </div>
  );
}

// ────────────────────────────────────────────────────────────────────────────
// 5. Non-Destructive Multi-Track Adjustment Layer Renderer
// ────────────────────────────────────────────────────────────────────────────

export function AdjustmentLayerRenderer({
  frame,
  fps,
  props,
  standalone = false,
}: {
  frame: number;
  fps: number;
  props: Record<string, unknown>;
  standalone?: boolean;
}) {
  const opacity = bounded(Number(props.opacity ?? 1));
  const lookId = String(props.colorLook || 'none') as ColorLookId;
  const lookIntensity = Math.max(0, Math.min(100, Number(props.colorLookIntensity ?? 100))) * opacity;
  const preset = getColorLookPreset(lookId);

  const bright = Number(props.brightness || 0) * opacity;
  const contrast = Number(props.contrast || 0) * opacity;
  const sat = Number(props.saturation || 0) * opacity;
  const temp = Number(props.temperature || 0) * opacity;
  const blur = Math.max(0, Number(props.blur || 0)) * opacity;
  const vignette = Math.max(0, Math.min(100, Number(props.vignette || 0))) * opacity;
  const filmGrain = Math.max(0, Math.min(100, Number(props.filmGrain || 0))) * opacity;

  const filterParts: string[] = [];
  const lookCss = buildColorLookCssFilter(lookId, lookIntensity);
  if (lookCss) filterParts.push(lookCss);
  if (Math.abs(bright) > 0.1) filterParts.push(`brightness(${Math.max(0.2, 1 + bright / 100).toFixed(3)})`);
  if (Math.abs(contrast) > 0.1) filterParts.push(`contrast(${Math.max(0.2, 1 + contrast / 100).toFixed(3)})`);
  if (Math.abs(sat) > 0.1) filterParts.push(`saturate(${Math.max(0, 1 + sat / 100).toFixed(3)})`);
  if (Math.abs(temp) > 0.1) {
    if (temp > 0) filterParts.push(`sepia(${Math.min(0.45, temp / 220).toFixed(3)})`);
    else filterParts.push(`hue-rotate(${Math.round(temp * 0.25)}deg)`);
  }
  if (blur > 0.05) filterParts.push(`blur(${blur.toFixed(1)}px)`);
  const backdropCss = filterParts.length ? filterParts.join(' ') : undefined;

  const grainStep = Math.floor(frame / 2);
  const gx = (grainStep * 47) % 160;
  const gy = (grainStep * 73) % 160;
  const tint = preset?.tintOverlay;

  return (
    <div
      data-preset="adjustment-layer"
      style={{
        position: 'absolute',
        inset: 0,
        background: 'transparent',
        pointerEvents: 'none',
        overflow: 'hidden',
      }}
    >
      {standalone && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background:
              'radial-gradient(circle at 30% 35%, #3b556e 0%, #1d293a 52%, #0e131c 100%)',
          }}
        >
          <div
            style={{
              position: 'absolute',
              inset: '14% 12%',
              borderRadius: 16,
              background:
                'linear-gradient(125deg, #d97706 0%, #f59e0b 28%, #64748b 58%, #0ea5e9 100%)',
              opacity: 0.72,
            }}
          />
          <div
            style={{
              position: 'absolute',
              left: '14%',
              bottom: '18%',
              color: '#f8fafc',
              fontFamily: '-apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif',
              fontSize: 28,
              fontWeight: 700,
              letterSpacing: '0.06em',
              textShadow: '0 2px 12px rgba(0,0,0,0.6)',
            }}
          >
            ADJUSTMENT LAYER · {preset ? preset.name : '自定义调色'}
          </div>
        </div>
      )}

      {backdropCss && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            backdropFilter: backdropCss,
            WebkitBackdropFilter: backdropCss,
          }}
        />
      )}

      {tint && lookIntensity > 0.5 && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: tint.background,
            mixBlendMode: tint.mixBlendMode,
            opacity: Number(((tint.opacity * lookIntensity) / 100).toFixed(3)),
          }}
        />
      )}

      {filmGrain > 0.5 && (
        <div
          style={{
            position: 'absolute',
            inset: '-160px',
            backgroundImage:
              'url("data:image/svg+xml,%3Csvg viewBox=%270 0 160 160%27 xmlns=%27http://www.w3.org/2000/svg%27%3E%3Cfilter id=%27g%27%3E%3CfeTurbulence type=%27fractalNoise%27 baseFrequency=%270.85%27 numOctaves=%272%27 stitchTiles=%27stitch%27/%3E%3C/filter%3E%3Crect width=%27100%25%27 height=%27100%25%27 filter=%27url(%23g)%27/%3E%3C/svg%3E")',
            backgroundSize: '160px 160px',
            transform: `translate(${gx}px, ${gy}px)`,
            opacity: Number(((filmGrain / 100) * 0.34).toFixed(3)),
            mixBlendMode: 'overlay',
          }}
        />
      )}

      {vignette > 0.5 && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: `radial-gradient(circle, transparent ${Math.max(24, 72 - vignette * 0.45).toFixed(1)}%, rgba(0,0,0,${Math.min(0.88, vignette / 112).toFixed(2)}) 100%)`,
          }}
        />
      )}

      <VisualEffectsOverlay frame={frame} fps={fps} props={props} />
    </div>
  );
}

// ────────────────────────────────────────────────────────────────────────────
// 6. 18 Parametric Vector Stickers & Hand-Drawn RoughJS Annotations
// ────────────────────────────────────────────────────────────────────────────

export interface StickerOverlayRendererProps {
  stickerId: string;
  width: number;
  height: number;
  frame: number;
  fps: number;
  duration: number;
  props: Record<string, unknown>;
}

export function StickerOverlayRenderer({
  stickerId,
  width: w,
  height: h,
  frame,
  fps,
  duration,
  props,
}: StickerOverlayRendererProps) {
  const spec = getStickerSpec(stickerId) || getStickerSpec('arrow-sketch')!;
  const id = spec.id;
  const u = Math.min(w, h) / 1080;
  const t = frame / Math.max(1, fps);
  const animated = props.animated !== false;
  const enter = animated ? easeOutCubic(frame / Math.max(1, fps * 0.55)) : 1;
  const pop = animated ? easeOutBack(frame / Math.max(1, fps * 0.45)) : 1;
  const exitFade = animated ? bounded((duration - frame) / Math.max(1, fps * 0.22)) : 1;

  const color = String(props.color || spec.defaultColor);
  const accent = String(props.accent || spec.defaultAccent);
  const labelText =
    props.text !== undefined && props.text !== null
      ? String(props.text)
      : (spec.defaultText ?? '');
  const strokeW = Math.max(1, Number(props.strokeWidth ?? 4)) * u;
  const fontCss = resolveFontFamilyCss(props.fontFamily);
  const monoCss = '"SF Mono", Menlo, Monaco, Consolas, monospace';

  const cx = w * 0.5;
  const cy = h * 0.5;

  const wrapStyle: React.CSSProperties = {
    position: 'absolute',
    inset: 0,
    opacity: exitFade,
    fontFamily: fontCss,
    pointerEvents: 'none',
  };

  if (id === 'arrow-sketch') {
    const x1 = cx - 220 * u;
    const y1 = cy + 95 * u;
    const x2 = cx + 190 * u;
    const y2 = cy - 75 * u;
    return (
      <div style={wrapStyle}>
        <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ position: 'absolute', inset: 0 }}>
          <RoughArrow
            seed={107}
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            headSize={42 * u}
            stroke={color}
            strokeWidth={strokeW * 1.45}
            roughness={1.6}
            bowing={2.2}
            progress={enter}
          />
          {labelText.trim() && (
            <text
              x={x1 - 10 * u}
              y={y1 + 52 * u}
              fill={color}
              fontFamily={fontCss}
              fontSize={34 * u}
              fontWeight={700}
              opacity={enter}
              style={{ filter: 'drop-shadow(0 2px 6px rgba(0,0,0,0.65))' }}
            >
              {labelText}
            </text>
          )}
        </svg>
      </div>
    );
  }

  if (id === 'circle-highlight') {
    return (
      <div style={wrapStyle}>
        <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ position: 'absolute', inset: 0 }}>
          <RoughEllipse
            seed={211}
            cx={cx}
            cy={cy}
            width={420 * u}
            height={250 * u}
            stroke={color}
            strokeWidth={strokeW * 1.45}
            roughness={1.85}
            bowing={1.6}
            progress={enter}
          />
          <RoughEllipse
            seed={223}
            cx={cx + 5 * u}
            cy={cy - 4 * u}
            width={436 * u}
            height={264 * u}
            stroke={accent}
            strokeWidth={strokeW * 0.7}
            roughness={2.1}
            bowing={1.8}
            progress={bounded((enter - 0.15) / 0.85)}
            opacity={0.78}
          />
        </svg>
      </div>
    );
  }

  if (id === 'underline-marker') {
    const x1 = cx - 260 * u;
    const x2 = cx + 260 * u;
    const y = cy + 20 * u;
    return (
      <div style={wrapStyle}>
        <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ position: 'absolute', inset: 0 }}>
          <RoughLine
            seed={307}
            x1={x1}
            y1={y}
            x2={x2}
            y2={y - 6 * u}
            stroke={color}
            strokeWidth={strokeW * 2.1}
            roughness={1.5}
            bowing={1.7}
            progress={enter}
          />
          <RoughLine
            seed={313}
            x1={x1 + 24 * u}
            y1={y + 18 * u}
            x2={x2 - 18 * u}
            y2={y + 13 * u}
            stroke={accent}
            strokeWidth={strokeW * 1.15}
            roughness={1.7}
            bowing={1.4}
            progress={bounded((enter - 0.2) / 0.8)}
          />
        </svg>
      </div>
    );
  }

  if (id === 'highlighter-bar') {
    const barW = 540 * u;
    const barH = 66 * u;
    const revealW = barW * enter;
    return (
      <div style={wrapStyle}>
        <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ position: 'absolute', inset: 0 }}>
          <g transform={`translate(${cx - barW / 2}, ${cy - barH / 2}) skewX(-10)`}>
            <rect
              x={0}
              y={0}
              width={revealW}
              height={barH}
              rx={10 * u}
              fill={color}
              opacity={0.56}
            />
            <rect
              x={0}
              y={barH - 8 * u}
              width={revealW}
              height={8 * u}
              rx={4 * u}
              fill={accent}
              opacity={0.75}
            />
          </g>
          {labelText.trim() && (
            <text
              x={cx}
              y={cy + 12 * u}
              textAnchor="middle"
              fill="#0f172a"
              fontFamily={fontCss}
              fontSize={36 * u}
              fontWeight={800}
              opacity={enter}
            >
              {labelText}
            </text>
          )}
        </svg>
      </div>
    );
  }

  if (id === 'focus-bracket') {
    const spread = (1 - enter) * 44 * u;
    const bw = 420 * u + spread * 2;
    const bh = 280 * u + spread * 2;
    const x0 = cx - bw / 2;
    const y0 = cy - bh / 2;
    const arm = 54 * u;
    const sw = Math.max(2.5, strokeW);
    const pulse = 0.72 + 0.28 * Math.sin(t * 4);
    return (
      <div style={wrapStyle}>
        <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ position: 'absolute', inset: 0 }}>
          <g stroke={color} strokeWidth={sw} fill="none" strokeLinecap="round" opacity={enter}>
            <path d={`M ${x0} ${y0 + arm} L ${x0} ${y0} L ${x0 + arm} ${y0}`} />
            <path d={`M ${x0 + bw - arm} ${y0} L ${x0 + bw} ${y0} L ${x0 + bw} ${y0 + arm}`} />
            <path d={`M ${x0} ${y0 + bh - arm} L ${x0} ${y0 + bh} L ${x0 + arm} ${y0 + bh}`} />
            <path d={`M ${x0 + bw - arm} ${y0 + bh} L ${x0 + bw} ${y0 + bh} L ${x0 + bw} ${y0 + bh - arm}`} />
          </g>
          <g stroke={accent} strokeWidth={sw * 0.55} opacity={enter * pulse}>
            <line x1={cx - 16 * u} y1={cy} x2={cx + 16 * u} y2={cy} />
            <line x1={cx} y1={cy - 16 * u} x2={cx} y2={cy + 16 * u} />
            <circle cx={cx} cy={cy} r={24 * u} fill="none" strokeDasharray={`${6 * u} ${6 * u}`} />
          </g>
          {labelText.trim() && (
            <text
              x={x0 + 6 * u}
              y={y0 - 16 * u}
              fill={color}
              fontFamily={monoCss}
              fontSize={22 * u}
              fontWeight={600}
              letterSpacing={2 * u}
              opacity={enter}
            >
              {labelText}
            </text>
          )}
        </svg>
      </div>
    );
  }

  if (id === 'step-badge') {
    const r = 74 * u;
    return (
      <div style={wrapStyle}>
        <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ position: 'absolute', inset: 0 }}>
          <g transform={`translate(${cx}, ${cy}) scale(${pop.toFixed(4)}) translate(${-cx}, ${-cy})`}>
            <circle cx={cx} cy={cy} r={r} fill={color} opacity={0.95} />
            <RoughCircle
              seed={419}
              cx={cx}
              cy={cy}
              diameter={r * 2.26}
              stroke={accent}
              strokeWidth={strokeW * 0.9}
              roughness={1.5}
              progress={enter}
            />
            <text
              x={cx}
              y={cy + 20 * u}
              textAnchor="middle"
              fill={accent}
              fontFamily={fontCss}
              fontSize={58 * u}
              fontWeight={900}
              letterSpacing={-1 * u}
            >
              {labelText || '01'}
            </text>
          </g>
        </svg>
      </div>
    );
  }

  if (id === 'rec-hud') {
    const padX = w * 0.055;
    const padY = h * 0.065;
    const arm = 48 * u;
    const blink = animated ? Math.floor(frame / Math.max(1, fps * 0.45)) % 2 === 0 : true;
    const tc = formatTimecode(frame, fps);
    return (
      <div style={wrapStyle}>
        <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ position: 'absolute', inset: 0 }}>
          <g stroke={color} strokeWidth={3 * u} fill="none" opacity={0.85 * enter}>
            <path d={`M ${padX} ${padY + arm} L ${padX} ${padY} L ${padX + arm} ${padY}`} />
            <path d={`M ${w - padX - arm} ${padY} L ${w - padX} ${padY} L ${w - padX} ${padY + arm}`} />
            <path d={`M ${padX} ${h - padY - arm} L ${padX} ${h - padY} L ${padX + arm} ${h - padY}`} />
            <path d={`M ${w - padX - arm} ${h - padY} L ${w - padX} ${h - padY} L ${w - padX} ${h - padY - arm}`} />
            <line x1={cx - 18 * u} y1={cy} x2={cx + 18 * u} y2={cy} strokeWidth={2 * u} opacity={0.55} />
            <line x1={cx} y1={cy - 18 * u} x2={cx} y2={cy + 18 * u} strokeWidth={2 * u} opacity={0.55} />
          </g>
          <g opacity={enter}>
            <circle cx={padX + 26 * u} cy={padY + 34 * u} r={10 * u} fill={accent} opacity={blink ? 1 : 0.22} />
            <text
              x={padX + 48 * u}
              y={padY + 42 * u}
              fill={color}
              fontFamily={monoCss}
              fontSize={24 * u}
              fontWeight={700}
              letterSpacing={2 * u}
            >
              {labelText || 'REC · 4K 30FPS'}
            </text>
            <text
              x={w - padX - 18 * u}
              y={padY + 42 * u}
              textAnchor="end"
              fill={color}
              fontFamily={monoCss}
              fontSize={22 * u}
              opacity={0.85}
            >
              ISO 800 · 1/60
            </text>
            <text
              x={padX + 18 * u}
              y={h - padY - 22 * u}
              fill={color}
              fontFamily={monoCss}
              fontSize={26 * u}
              fontWeight={600}
              letterSpacing={2 * u}
            >
              TC {tc}
            </text>
            {/* Battery icon */}
            <g transform={`translate(${w - padX - 78 * u}, ${h - padY - 44 * u})`}>
              <rect x={0} y={0} width={54 * u} height={24 * u} rx={4 * u} fill="none" stroke={color} strokeWidth={2.2 * u} />
              <rect x={54 * u} y={7 * u} width={5 * u} height={10 * u} rx={1.5 * u} fill={color} />
              <rect x={5 * u} y={5 * u} width={38 * u} height={14 * u} rx={2 * u} fill="#4ade80" />
            </g>
          </g>
        </svg>
      </div>
    );
  }

  if (id === 'tc-stamp') {
    const tc = formatTimecode(frame, fps);
    return (
      <div
        style={{
          ...wrapStyle,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 14 * u,
            padding: `${12 * u}px ${22 * u}px`,
            borderRadius: 8 * u,
            background: 'rgba(9, 13, 22, 0.82)',
            border: `1.5px solid ${accent}88`,
            color,
            fontFamily: monoCss,
            fontSize: 26 * u,
            fontWeight: 600,
            letterSpacing: '0.08em',
            opacity: enter,
            transform: `translateY(${((1 - enter) * 10 * u).toFixed(1)}px)`,
          }}
        >
          <span
            style={{
              width: 10 * u,
              height: 10 * u,
              borderRadius: '50%',
              background: accent,
              boxShadow: `0 0 10px ${accent}`,
            }}
          />
          {labelText.trim() && <span style={{ color: accent }}>{labelText}</span>}
          <span>{tc}</span>
        </div>
      </div>
    );
  }

  if (id === 'film-frame') {
    const sideW = Math.max(54 * u, w * 0.055);
    const holeCount = 8;
    const gap = h / holeCount;
    return (
      <div style={wrapStyle}>
        <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ position: 'absolute', inset: 0 }}>
          <rect x={0} y={0} width={sideW} height={h} fill={accent} opacity={0.94} />
          <rect x={w - sideW} y={0} width={sideW} height={h} fill={accent} opacity={0.94} />
          <rect x={sideW} y={0} width={w - sideW * 2} height={14 * u} fill={accent} opacity={0.94} />
          <rect x={sideW} y={h - 14 * u} width={w - sideW * 2} height={14 * u} fill={accent} opacity={0.94} />
          {Array.from({ length: holeCount }, (_, i) => {
            const hy = i * gap + gap * 0.25;
            const hh = gap * 0.5;
            const hw = sideW * 0.44;
            return (
              <g key={i}>
                <rect x={sideW * 0.28} y={hy} width={hw} height={hh} rx={5 * u} fill="#1f242d" stroke="#ffffff24" strokeWidth={1 * u} />
                <rect x={w - sideW * 0.72} y={hy} width={hw} height={hh} rx={5 * u} fill="#1f242d" stroke="#ffffff24" strokeWidth={1 * u} />
              </g>
            );
          })}
          <text
            x={sideW + 24 * u}
            y={h - 28 * u}
            fill={color}
            fontFamily={monoCss}
            fontSize={20 * u}
            fontWeight={700}
            letterSpacing={3 * u}
            opacity={0.9}
          >
            {labelText || 'KODAK 5219 · 35MM'}
          </text>
          <text
            x={w - sideW - 24 * u}
            y={h - 28 * u}
            textAnchor="end"
            fill={color}
            fontFamily={monoCss}
            fontSize={20 * u}
            fontWeight={700}
            opacity={0.9}
          >
            35A · {String(Math.floor(frame / Math.max(1, fps)) + 1).padStart(2, '0')}
          </text>
        </svg>
      </div>
    );
  }

  if (id === 'progress-bar') {
    const pct = bounded(frame / Math.max(1, duration - 1));
    const padX = w * 0.06;
    const barW = w - padX * 2;
    return (
      <div style={wrapStyle}>
        <div
          style={{
            position: 'absolute',
            left: padX,
            right: padX,
            bottom: h * 0.055,
            opacity: enter,
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'baseline',
              marginBottom: 10 * u,
              color: accent,
              fontFamily: monoCss,
              fontSize: 20 * u,
              fontWeight: 600,
              letterSpacing: '0.1em',
              textShadow: '0 2px 8px rgba(0,0,0,0.75)',
            }}
          >
            <span>{labelText || 'CHAPTER 01'}</span>
            <span>{Math.round(pct * 100)}%</span>
          </div>
          <div
            style={{
              width: barW,
              height: 10 * u,
              borderRadius: 999,
              background: 'rgba(15, 23, 42, 0.68)',
              border: '1px solid rgba(255,255,255,0.2)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                width: `${(pct * 100).toFixed(2)}%`,
                height: '100%',
                borderRadius: 999,
                background: `linear-gradient(90deg, ${color}, ${accent})`,
              }}
            />
          </div>
        </div>
      </div>
    );
  }

  if (id === 'audio-bars') {
    const bars = 16;
    const barW = 14 * u;
    const gap = 10 * u;
    const totalW = bars * barW + (bars - 1) * gap;
    const maxH = 120 * u;
    return (
      <div style={wrapStyle}>
        <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ position: 'absolute', inset: 0 }}>
          <g opacity={enter}>
            {Array.from({ length: bars }, (_, i) => {
              const wave =
                0.22 +
                0.78 *
                  Math.abs(
                    Math.sin(t * (4.2 + (i % 4) * 1.1) + i * 0.72) *
                      Math.cos(t * 2.1 + i * 0.35),
                  );
              const bh = Math.max(12 * u, maxH * (animated ? wave : 0.4 + ((i * 37) % 60) / 100));
              const bx = cx - totalW / 2 + i * (barW + gap);
              const by = cy - bh / 2;
              return (
                <rect
                  key={i}
                  x={bx}
                  y={by}
                  width={barW}
                  height={bh}
                  rx={barW / 2}
                  fill={i % 2 === 0 ? color : accent}
                />
              );
            })}
            {labelText.trim() && (
              <text
                x={cx}
                y={cy + maxH * 0.72}
                textAnchor="middle"
                fill={color}
                fontFamily={monoCss}
                fontSize={22 * u}
                fontWeight={600}
                letterSpacing={4 * u}
              >
                {labelText}
              </text>
            )}
          </g>
        </svg>
      </div>
    );
  }

  if (id === 'divider-line') {
    const halfW = 360 * u * enter;
    return (
      <div style={wrapStyle}>
        <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ position: 'absolute', inset: 0 }}>
          <line x1={cx - halfW} y1={cy} x2={cx - 26 * u} y2={cy} stroke={color} strokeWidth={strokeW * 0.75} opacity={0.9} />
          <line x1={cx + 26 * u} y1={cy} x2={cx + halfW} y2={cy} stroke={color} strokeWidth={strokeW * 0.75} opacity={0.9} />
          <polygon
            points={`${cx},${cy - 12 * u} ${cx + 12 * u},${cy} ${cx},${cy + 12 * u} ${cx - 12 * u},${cy}`}
            fill={accent}
            opacity={enter}
          />
          {labelText.trim() && (
            <text
              x={cx}
              y={cy - 24 * u}
              textAnchor="middle"
              fill={color}
              fontFamily={monoCss}
              fontSize={22 * u}
              fontWeight={600}
              letterSpacing={6 * u}
              opacity={enter}
            >
              {labelText}
            </text>
          )}
        </svg>
      </div>
    );
  }

  if (id === 'speech-bubble') {
    const bw = 460 * u;
    const bh = 160 * u;
    const x0 = cx - bw / 2;
    const y0 = cy - bh / 2;
    const d = `M ${x0 + 26 * u} ${y0} L ${x0 + bw - 26 * u} ${y0} Q ${x0 + bw} ${y0} ${x0 + bw} ${y0 + 26 * u} L ${x0 + bw} ${y0 + bh - 26 * u} Q ${x0 + bw} ${y0 + bh} ${x0 + bw - 26 * u} ${y0 + bh} L ${x0 + 135 * u} ${y0 + bh} L ${x0 + 82 * u} ${y0 + bh + 44 * u} L ${x0 + 96 * u} ${y0 + bh} L ${x0 + 26 * u} ${y0 + bh} Q ${x0} ${y0 + bh} ${x0} ${y0 + bh - 26 * u} L ${x0} ${y0 + 26 * u} Q ${x0} ${y0} ${x0 + 26 * u} ${y0} Z`;
    return (
      <div style={wrapStyle}>
        <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ position: 'absolute', inset: 0 }}>
          <g transform={`translate(${cx}, ${cy}) scale(${pop.toFixed(4)}) translate(${-cx}, ${-cy})`}>
            <path d={d} fill={color} opacity={0.96} />
            <RoughPath
              seed={503}
              d={d}
              stroke={accent}
              strokeWidth={strokeW * 1.1}
              roughness={1.35}
              bowing={1.1}
              progress={enter}
            />
            <text
              x={cx}
              y={cy + 14 * u}
              textAnchor="middle"
              fill={accent}
              fontFamily={fontCss}
              fontSize={42 * u}
              fontWeight={800}
            >
              {labelText || '重点看这里！'}
            </text>
          </g>
        </svg>
      </div>
    );
  }

  if (id === 'sparkle-star') {
    const starPath = (sx: number, sy: number, r: number) =>
      `M ${sx} ${sy - r} Q ${sx} ${sy} ${sx + r} ${sy} Q ${sx} ${sy} ${sx} ${sy + r} Q ${sx} ${sy} ${sx - r} ${sy} Q ${sx} ${sy} ${sx} ${sy - r} Z`;
    const p1 = animated ? 0.8 + 0.25 * Math.sin(t * 5.2) : 1;
    const p2 = animated ? 0.72 + 0.32 * Math.sin(t * 5.2 + 1.8) : 0.9;
    const p3 = animated ? 0.68 + 0.32 * Math.sin(t * 5.2 + 3.4) : 0.85;
    return (
      <div style={wrapStyle}>
        <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ position: 'absolute', inset: 0 }}>
          <g opacity={enter}>
            <path
              d={starPath(cx, cy, 86 * u * p1)}
              fill={color}
              style={{ filter: `drop-shadow(0 0 ${16 * u}px ${color})` }}
            />
            <path
              d={starPath(cx + 92 * u, cy - 66 * u, 46 * u * p2)}
              fill={accent}
              style={{ filter: `drop-shadow(0 0 ${10 * u}px ${accent})` }}
            />
            <path
              d={starPath(cx - 86 * u, cy + 56 * u, 36 * u * p3)}
              fill={accent}
            />
          </g>
        </svg>
      </div>
    );
  }

  if (id === 'alert-tag') {
    return (
      <div
        style={{
          ...wrapStyle,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 18 * u,
            padding: `${18 * u}px ${32 * u}px`,
            borderRadius: 14 * u,
            background: color,
            color: accent,
            border: `${3 * u}px solid ${accent}`,
            boxShadow: `0 ${10 * u}px ${28 * u}px rgba(0,0,0,0.45)`,
            transform: `scale(${pop.toFixed(4)})`,
          }}
        >
          <svg width={44 * u} height={44 * u} viewBox="0 0 24 24" fill="none">
            <path
              d="M12 3L22 20H2L12 3Z"
              stroke={accent}
              strokeWidth="2.4"
              strokeLinejoin="round"
            />
            <line x1="12" y1="9.5" x2="12" y2="14" stroke={accent} strokeWidth="2.4" strokeLinecap="round" />
            <circle cx="12" cy="17" r="1.2" fill={accent} />
          </svg>
          <span style={{ fontSize: 38 * u, fontWeight: 900, letterSpacing: '0.04em' }}>
            {labelText || '注意细节'}
          </span>
        </div>
      </div>
    );
  }

  if (id === 'featured-pill') {
    const sheenX = ((t * 140) % 240) - 60;
    return (
      <div
        style={{
          ...wrapStyle,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <div
          style={{
            position: 'relative',
            overflow: 'hidden',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 12 * u,
            padding: `${16 * u}px ${36 * u}px`,
            borderRadius: 999,
            background: `linear-gradient(135deg, ${color}, ${color}cc)`,
            border: `${2 * u}px solid ${accent}`,
            color: '#ffffff',
            fontSize: 36 * u,
            fontWeight: 800,
            letterSpacing: '0.04em',
            boxShadow: `0 ${12 * u}px ${32 * u}px ${color}66`,
            transform: `scale(${pop.toFixed(4)})`,
          }}
        >
          <span>{labelText || '★ 强烈推荐'}</span>
          {animated && (
            <div
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                left: `${sheenX.toFixed(1)}%`,
                width: '32%',
                background: 'linear-gradient(90deg, transparent, rgba(255,255,255,0.45), transparent)',
                transform: 'skewX(-20deg)',
              }}
            />
          )}
        </div>
      </div>
    );
  }

  if (id === 'location-pin') {
    const dropY = (1 - pop) * -40 * u;
    const ripple = (t * 0.9) % 1;
    return (
      <div style={wrapStyle}>
        <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ position: 'absolute', inset: 0 }}>
          <g opacity={enter}>
            {/* Radar ripple */}
            <ellipse
              cx={cx}
              cy={cy + 34 * u}
              rx={(20 + ripple * 48) * u}
              ry={(8 + ripple * 18) * u}
              fill="none"
              stroke={color}
              strokeWidth={3 * u}
              opacity={Number((1 - ripple).toFixed(3))}
            />
            <g transform={`translate(0, ${dropY.toFixed(1)})`}>
              <path
                d={`M ${cx} ${cy + 32 * u} C ${cx - 42 * u} ${cy - 18 * u}, ${cx - 44 * u} ${cy - 68 * u}, ${cx} ${cy - 68 * u} C ${cx + 44 * u} ${cy - 68 * u}, ${cx + 42 * u} ${cy - 18 * u}, ${cx} ${cy + 32 * u} Z`}
                fill={color}
              />
              <circle cx={cx} cy={cy - 34 * u} r={14 * u} fill={accent} />
            </g>
            {labelText.trim() && (
              <g transform={`translate(${cx}, ${cy + 88 * u})`}>
                <rect
                  x={-190 * u}
                  y={-28 * u}
                  width={380 * u}
                  height={52 * u}
                  rx={26 * u}
                  fill="rgba(10, 14, 24, 0.84)"
                  stroke="rgba(255,255,255,0.22)"
                  strokeWidth={1.5 * u}
                />
                <text
                  x={0}
                  y={8 * u}
                  textAnchor="middle"
                  fill={accent}
                  fontFamily={monoCss}
                  fontSize={24 * u}
                  fontWeight={700}
                  letterSpacing={2 * u}
                >
                  {labelText}
                </text>
              </g>
            )}
          </g>
        </svg>
      </div>
    );
  }

  // countdown-ring (default / 18th)
  const totalCount = Math.max(1, Math.min(60, Math.round(Number(labelText) || 3)));
  const fracTotal = bounded(frame / Math.max(1, duration));
  const currentNum = Math.max(1, totalCount - Math.floor(fracTotal * totalCount));
  const stepFrac = (fracTotal * totalCount) % 1;
  const radius = 92 * u;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (animated ? stepFrac : 0.25);

  return (
    <div style={wrapStyle}>
      <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ position: 'absolute', inset: 0 }}>
        <g opacity={enter}>
          <circle cx={cx} cy={cy} r={radius + 14 * u} fill="rgba(9, 13, 22, 0.64)" />
          <circle
            cx={cx}
            cy={cy}
            r={radius}
            fill="none"
            stroke="rgba(255,255,255,0.18)"
            strokeWidth={10 * u}
          />
          <circle
            cx={cx}
            cy={cy}
            r={radius}
            fill="none"
            stroke={color}
            strokeWidth={10 * u}
            strokeLinecap="round"
            strokeDasharray={circumference.toFixed(2)}
            strokeDashoffset={dashOffset.toFixed(2)}
            transform={`rotate(-90 ${cx} ${cy})`}
          />
          <RoughRect
            seed={607}
            x={cx - 124 * u}
            y={cy - 124 * u}
            width={248 * u}
            height={248 * u}
            stroke={color}
            strokeWidth={1.6 * u}
            roughness={1.2}
            opacity={0.28}
          />
          <text
            x={cx}
            y={cy + 30 * u}
            textAnchor="middle"
            fill={accent}
            fontFamily={monoCss}
            fontSize={88 * u}
            fontWeight={800}
          >
            {currentNum}
          </text>
        </g>
      </svg>
    </div>
  );
}
