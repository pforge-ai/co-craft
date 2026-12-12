import type { Clip, ClipKeyframe, ClipKeyframes, KeyframeEasing, KeyframeProperty, Sequence } from './types';

export const KEYFRAME_EASING_OPTIONS: { id: KeyframeEasing; label: string }[] = [
  { id: 'ease-in-out', label: '平滑缓入缓出' },
  { id: 'ease-out', label: '缓出收尾' },
  { id: 'ease-in', label: '缓入启动' },
  { id: 'linear', label: '匀速线性' },
  { id: 'bezier', label: '自定义贝塞尔' },
  { id: 'hold', label: '定格跳变' },
];

export const KEYFRAME_PROPERTY_RANGES: Record<
  KeyframeProperty,
  { min: number; max: number; step: number; unit: string; defaultVal: number }
> = {
  x: { min: -960, max: 960, step: 1, unit: 'px', defaultVal: 0 },
  y: { min: -540, max: 540, step: 1, unit: 'px', defaultVal: 0 },
  scale: { min: 0.1, max: 3, step: 0.01, unit: '×', defaultVal: 1 },
  rotation: { min: -180, max: 180, step: 1, unit: '°', defaultVal: 0 },
  opacity: { min: 0, max: 1, step: 0.01, unit: '', defaultVal: 1 },
  volume: { min: 0, max: 2, step: 0.01, unit: '', defaultVal: 1 },
  cameraYaw: { min: -180, max: 180, step: 1, unit: '°', defaultVal: 0 },
  cameraPitch: { min: -75, max: 80, step: 1, unit: '°', defaultVal: 0 },
  cameraDistance: { min: 0.35, max: 3.0, step: 0.02, unit: '×', defaultVal: 1.0 },
  cameraLens: { min: 18, max: 120, step: 1, unit: 'mm', defaultVal: 35 },
  cameraPanX: { min: -5, max: 5, step: 0.05, unit: '', defaultVal: 0 },
  cameraPanY: { min: -4, max: 4, step: 0.05, unit: '', defaultVal: 0 },
  explode: { min: 0, max: 1, step: 0.01, unit: '', defaultVal: 0 },
};

export function easingToDefaultBezier(
  easing: KeyframeEasing = 'ease-in-out',
): [number, number, number, number] {
  switch (easing) {
    case 'linear':
      return [0.25, 0.25, 0.75, 0.75];
    case 'ease-in':
      return [0.42, 0, 1, 1];
    case 'ease-out':
      return [0, 0, 0.58, 1];
    case 'ease-in-out':
    case 'bezier':
    default:
      return [0.42, 0, 0.58, 1];
  }
}

/**
 * Deterministic CSS-standard cubic-bezier solver for [x1, y1, x2, y2].
 * Solves X(u) = t via Newton-Raphson with bisection fallback, returning Y(u).
 */
export function solveCubicBezier(t: number, x1: number, y1: number, x2: number, y2: number): number {
  const clampedT = Math.max(0, Math.min(1, t));
  if (clampedT <= 0) return 0;
  if (clampedT >= 1) return 1;
  const cx1 = Math.max(0, Math.min(1, x1));
  const cx2 = Math.max(0, Math.min(1, x2));
  const sampleX = (u: number) => 3 * (1 - u) * (1 - u) * u * cx1 + 3 * (1 - u) * u * u * cx2 + u * u * u;
  const sampleDX = (u: number) =>
    3 * (1 - u) * (1 - u) * cx1 + 6 * (1 - u) * u * (cx2 - cx1) + 3 * u * u * (1 - cx2);
  const sampleY = (u: number) => 3 * (1 - u) * (1 - u) * u * y1 + 3 * (1 - u) * u * u * y2 + u * u * u;

  let u = clampedT;
  for (let i = 0; i < 8; i++) {
    const err = sampleX(u) - clampedT;
    if (Math.abs(err) < 1e-6) return sampleY(u);
    const dx = sampleDX(u);
    if (Math.abs(dx) < 1e-6) break;
    u = Math.max(0, Math.min(1, u - err / dx));
  }
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 16; i++) {
    const mid = (lo + hi) * 0.5;
    if (sampleX(mid) < clampedT) lo = mid;
    else hi = mid;
  }
  return sampleY((lo + hi) * 0.5);
}

export const KEYFRAME_PROPERTY_LABELS: Record<KeyframeProperty, string> = {
  x: '水平位置 X',
  y: '垂直位置 Y',
  scale: '缩放',
  rotation: '旋转',
  opacity: '不透明度',
  volume: '音量',
  cameraYaw: '3D 水平角',
  cameraPitch: '3D 俯仰角',
  cameraDistance: '3D 推拉距离',
  cameraLens: '镜头焦段 (mm)',
  cameraPanX: '3D 水平平移',
  cameraPanY: '3D 垂直平移',
  explode: '3D 爆炸拆解',
};

export function applyKeyframeEasing(
  t: number,
  easing: KeyframeEasing = 'ease-in-out',
  bezier?: [number, number, number, number],
): number {
  const clamped = Math.max(0, Math.min(1, t));
  switch (easing) {
    case 'linear':
      return clamped;
    case 'hold':
      return clamped >= 1 ? 1 : 0;
    case 'ease-in':
      return clamped * clamped * clamped;
    case 'ease-out':
      return 1 - Math.pow(1 - clamped, 3);
    case 'bezier': {
      const [x1, y1, x2, y2] = bezier || [0.42, 0, 0.58, 1];
      return solveCubicBezier(clamped, x1, y1, x2, y2);
    }
    case 'ease-in-out':
    default:
      return clamped < 0.5 ? 4 * clamped * clamped * clamped : 1 - Math.pow(-2 * clamped + 2, 3) / 2;
  }
}

export function normalizeKeyframeTrack(points: readonly ClipKeyframe[] | undefined): ClipKeyframe[] {
  if (!points?.length) return [];
  const byFrame = new Map<number, ClipKeyframe>();
  for (const pt of points) {
    if (!Number.isFinite(pt.frame) || !Number.isFinite(pt.value)) continue;
    const frame = Math.max(0, Math.round(pt.frame));
    const validBezier =
      Array.isArray(pt.bezier) && pt.bezier.length === 4 && pt.bezier.every((n) => Number.isFinite(n))
        ? ([
            Math.max(0, Math.min(1, pt.bezier[0])),
            Math.max(-1.5, Math.min(2.5, pt.bezier[1])),
            Math.max(0, Math.min(1, pt.bezier[2])),
            Math.max(-1.5, Math.min(2.5, pt.bezier[3])),
          ] as [number, number, number, number])
        : undefined;
    byFrame.set(frame, {
      frame,
      value: pt.value,
      easing: pt.easing || 'ease-in-out',
      ...(validBezier ? { bezier: validBezier } : {}),
      ...(Array.isArray(pt.easingRange) &&
      pt.easingRange.length === 2 &&
      pt.easingRange.every(Number.isFinite) &&
      pt.easingRange[0] >= 0 &&
      pt.easingRange[1] <= 1 &&
      pt.easingRange[1] > pt.easingRange[0]
        ? { easingRange: pt.easingRange }
        : {}),
    });
  }
  return [...byFrame.values()].sort((a, b) => a.frame - b.frame);
}

/**
 * Evaluates a single keyframe property curve at `localFrame` (relative to clip.start).
 * Clamps flat before the first keyframe and after the last keyframe (standard NLE behavior).
 */
export function evaluateKeyframeTrack(
  points: readonly ClipKeyframe[] | undefined,
  localFrame: number,
  fallback: number,
): number {
  if (!points || points.length === 0) return fallback;
  const sorted =
    points.length > 1 && points.some((p, i) => i > 0 && p.frame < points[i - 1].frame)
      ? normalizeKeyframeTrack(points)
      : points;
  if (sorted.length === 0) return fallback;
  if (sorted.length === 1 || localFrame <= sorted[0].frame) return sorted[0].value;
  const last = sorted[sorted.length - 1];
  if (localFrame >= last.frame) return last.value;

  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (localFrame >= a.frame && localFrame <= b.frame) {
      if (b.frame <= a.frame) return b.value;
      const rawT = (localFrame - a.frame) / (b.frame - a.frame);
      const ease = (t: number) => applyKeyframeEasing(t, a.easing || 'ease-in-out', a.bezier);
      let eased = ease(rawT);
      if (a.easingRange) {
        const [start, end] = a.easingRange;
        const lo = ease(start),
          span = ease(end) - lo;
        if (Math.abs(span) > 1e-10) eased = (ease(start + rawT * (end - start)) - lo) / span;
      }
      return a.value + (b.value - a.value) * eased;
    }
  }
  return last.value;
}

export function hasAnyKeyframes(clip: Clip | undefined | null): boolean {
  if (!clip?.keyframes) return false;
  return Object.values(clip.keyframes).some((arr) => Array.isArray(arr) && arr.length > 0);
}

export function listAllKeyframeFrames(clip: Clip | undefined | null): number[] {
  if (!clip?.keyframes) return [];
  const frames = new Set<number>();
  for (const arr of Object.values(clip.keyframes)) {
    if (!arr) continue;
    for (const pt of arr) {
      if (Number.isFinite(pt.frame)) frames.add(Math.max(0, Math.round(pt.frame)));
    }
  }
  return [...frames].sort((a, b) => a - b);
}

/**
 * Resolves `clip.props` at `localFrame` by applying all keyframe curves.
 * Returns the original `clip.props` reference untouched when no keyframes exist (zero allocation).
 */
export function resolveClipPropsAtFrame(clip: Clip, localFrame: number): Clip['props'] {
  if (!clip.keyframes) return clip.props;
  const keys = Object.keys(clip.keyframes) as KeyframeProperty[];
  let changed = false;
  let nextProps: Clip['props'] | null = null;
  for (const prop of keys) {
    const track = clip.keyframes[prop];
    if (!track || track.length === 0) continue;
    const baseDefault = prop === 'scale' || prop === 'opacity' || prop === 'volume' ? 1 : 0;
    const fallback = clip.props[prop] !== undefined ? Number(clip.props[prop]) : baseDefault;
    const val = evaluateKeyframeTrack(track, localFrame, fallback);
    if (!nextProps) nextProps = { ...clip.props };
    nextProps[prop] = val;
    changed = true;
  }
  return changed && nextProps ? nextProps : clip.props;
}

export function upsertClipKeyframe(
  keyframes: ClipKeyframes | undefined,
  prop: KeyframeProperty,
  frame: number,
  value: number,
  easing: KeyframeEasing = 'ease-in-out',
  bezier?: [number, number, number, number],
): ClipKeyframes {
  const f = Math.max(0, Math.round(frame));
  const next: ClipKeyframes = { ...(keyframes || {}) };
  const existing = normalizeKeyframeTrack(next[prop]).filter((p) => p.frame !== f);
  existing.push({ frame: f, value, easing, ...(bezier ? { bezier } : {}) });
  existing.sort((a, b) => a.frame - b.frame);
  next[prop] = existing;
  return next;
}

export function removeClipKeyframe(
  keyframes: ClipKeyframes | undefined,
  prop: KeyframeProperty,
  frame: number,
): ClipKeyframes | undefined {
  if (!keyframes?.[prop]) return keyframes;
  const f = Math.max(0, Math.round(frame));
  const next: ClipKeyframes = { ...keyframes };
  const filtered = normalizeKeyframeTrack(next[prop]).filter((p) => p.frame !== f);
  if (filtered.length === 0) delete next[prop];
  else next[prop] = filtered;
  return Object.keys(next).length > 0 ? next : undefined;
}

/**
 * Moves every keyframe sitting at `fromFrame` to `toFrame` (used when dragging a keyframe diamond on the Timeline).
 */
export function moveClipKeyframeFrame(
  keyframes: ClipKeyframes | undefined,
  fromFrame: number,
  toFrame: number,
  maxFrame = Number.MAX_SAFE_INTEGER,
): ClipKeyframes | undefined {
  if (!keyframes) return undefined;
  const src = Math.max(0, Math.round(fromFrame));
  const limit = Number.isFinite(maxFrame) ? Math.max(0, Math.round(maxFrame)) : Number.MAX_SAFE_INTEGER;
  const dst = Math.max(0, Math.min(limit, Math.round(toFrame)));
  if (src === dst) return keyframes;
  const next: ClipKeyframes = {};
  for (const [prop, arr] of Object.entries(keyframes) as [KeyframeProperty, ClipKeyframe[] | undefined][]) {
    if (!arr?.length) continue;
    const cleaned = normalizeKeyframeTrack(arr);
    const moving = cleaned.find((p) => p.frame === src);
    if (!moving) {
      next[prop] = cleaned;
      continue;
    }
    const rest = cleaned.filter((p) => p.frame !== src && p.frame !== dst);
    rest.push({ ...moving, frame: dst });
    rest.sort((a, b) => a.frame - b.frame);
    next[prop] = rest;
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

/**
 * Seamlessly splits keyframe curves when a clip is cut by the Razor blade at `splitOffset`:
 * evaluates boundary values at `splitOffset` so left and right halves preserve exact motion continuity.
 */
export function splitKeyframesForSplit(
  keyframes: ClipKeyframes | undefined,
  splitOffset: number,
): { left?: ClipKeyframes; right?: ClipKeyframes } {
  if (!keyframes) return {};
  const left: ClipKeyframes = {};
  const right: ClipKeyframes = {};
  for (const [prop, arr] of Object.entries(keyframes) as [KeyframeProperty, ClipKeyframe[] | undefined][]) {
    if (!arr?.length) continue;
    const sorted = normalizeKeyframeTrack(arr);
    if (!sorted.length) continue;
    const boundaryVal = evaluateKeyframeTrack(sorted, splitOffset, sorted[0].value);
    const leftPts = sorted.filter((p) => p.frame < splitOffset);
    const rightPts = sorted
      .filter((p) => p.frame > splitOffset)
      .map((p) => ({ ...p, frame: p.frame - splitOffset }));
    const exactPt = sorted.find((p) => p.frame === splitOffset);

    const prev = leftPts.at(-1);
    const next = sorted.find((p) => p.frame > splitOffset);
    const boundary: ClipKeyframe = { ...(exactPt || prev || sorted[0]), frame: 0, value: boundaryVal };
    // A cut must not restart the easing function or lose the held value outside the keyed span.
    if (!exactPt && prev && next && prev.easing !== 'linear' && prev.easing !== 'hold') {
      const [start, end] = prev.easingRange || [0, 1];
      const mid = start + ((end - start) * (splitOffset - prev.frame)) / (next.frame - prev.frame);
      leftPts[leftPts.length - 1] = { ...prev, easingRange: [start, mid] };
      boundary.easingRange = [mid, end];
    }
    left[prop] = normalizeKeyframeTrack([
      ...leftPts,
      { frame: splitOffset, value: boundaryVal, easing: 'linear' },
    ]);
    right[prop] = normalizeKeyframeTrack([boundary, ...rightPts]);
  }
  return {
    left: Object.keys(left).length > 0 ? left : undefined,
    right: Object.keys(right).length > 0 ? right : undefined,
  };
}

export function scaleKeyframesForFps(
  keyframes: ClipKeyframes | undefined,
  scale: number,
  duration = Infinity,
): ClipKeyframes | undefined {
  if (!keyframes || Math.abs(scale - 1) < 1e-4) return keyframes;
  const out: ClipKeyframes = {};
  for (const [prop, arr] of Object.entries(keyframes) as [KeyframeProperty, ClipKeyframe[] | undefined][]) {
    if (!arr?.length) continue;
    out[prop] = normalizeKeyframeTrack(
      arr.map((p) => ({ ...p, frame: Math.min(duration - 1, Math.max(0, Math.round(p.frame * scale))) })),
    );
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** 1-click cinematic Ken Burns / motion presets on visual clips. */
export function buildKenBurnsKeyframes(
  clip: Clip,
  style: 'zoom-in' | 'zoom-out' | 'pan-right' = 'zoom-in',
): ClipKeyframes {
  const end = Math.max(1, clip.duration - 1);
  const existing: ClipKeyframes = { ...(clip.keyframes || {}) };
  const baseScale = Number(clip.props.scale ?? 1);
  const baseX = Number(clip.props.x ?? 0);
  if (style === 'zoom-in') {
    existing.scale = [
      { frame: 0, value: Number(baseScale.toFixed(3)), easing: 'ease-in-out' },
      { frame: end, value: Number((baseScale * 1.12).toFixed(3)), easing: 'ease-in-out' },
    ];
  } else if (style === 'zoom-out') {
    existing.scale = [
      { frame: 0, value: Number((baseScale * 1.14).toFixed(3)), easing: 'ease-in-out' },
      { frame: end, value: Number(baseScale.toFixed(3)), easing: 'ease-in-out' },
    ];
  } else {
    existing.scale = [
      { frame: 0, value: Number(Math.max(1.08, baseScale).toFixed(3)), easing: 'ease-in-out' },
      { frame: end, value: Number(Math.max(1.08, baseScale).toFixed(3)), easing: 'ease-in-out' },
    ];
    existing.x = [
      { frame: 0, value: Math.round(baseX - 36), easing: 'ease-in-out' },
      { frame: end, value: Math.round(baseX + 36), easing: 'ease-in-out' },
    ];
  }
  return existing;
}

/**
 * Pro NLE Auto-Ducking: generates smooth `volume` keyframes on `bgmClip` that duck down
 * whenever voice/dialogue clips (other audio clips, unmuted V1 videos, or captions) play.
 */
export function buildAudioDuckingKeyframes(
  sequence: Sequence,
  bgmClip: Clip,
  opts?: { duckVolume?: number; rampFrames?: number },
): ClipKeyframes {
  const baseVol = Math.max(0.05, Number(bgmClip.props.volume ?? 1));
  const duckVol = Number(Math.min(baseVol, opts?.duckVolume ?? Math.min(0.24, baseVol * 0.28)).toFixed(3));
  const ramp = Math.max(2, Math.round(opts?.rampFrames ?? Math.round(sequence.fps * 0.25)));
  const bgmStart = bgmClip.start;
  const bgmEnd = bgmClip.start + bgmClip.duration;

  // Prefer real dialogue/narration audio clips; fall back to captions or unmuted videos if none
  const voiceAudioIntervals = sequence.clips
    .filter((c) => c.id !== bgmClip.id && c.track === 'audio' && !c.muted)
    .map((c) => ({ start: Math.max(bgmStart, c.start), end: Math.min(bgmEnd, c.start + c.duration) }))
    .filter((iv) => iv.end > iv.start);

  const fallbackIntervals =
    voiceAudioIntervals.length > 0
      ? voiceAudioIntervals
      : sequence.clips
          .filter(
            (c) =>
              c.id !== bgmClip.id &&
              (c.kind === 'caption' || (c.kind === 'video' && !c.muted && !sequence.mutedVideoAudio)),
          )
          .map((c) => ({ start: Math.max(bgmStart, c.start), end: Math.min(bgmEnd, c.start + c.duration) }))
          .filter((iv) => iv.end > iv.start);

  // Merge overlapping or closely adjacent speech windows (within 2 * ramp frames)
  fallbackIntervals.sort((a, b) => a.start - b.start);
  const merged: { start: number; end: number }[] = [];
  for (const iv of fallbackIntervals) {
    const prev = merged[merged.length - 1];
    if (prev && iv.start <= prev.end + ramp * 2) {
      prev.end = Math.max(prev.end, iv.end);
    } else {
      merged.push({ ...iv });
    }
  }

  const next: ClipKeyframes = { ...(bgmClip.keyframes || {}) };
  if (merged.length === 0) return next;

  const pts: ClipKeyframe[] = [];
  const maxLocal = Math.max(1, bgmClip.duration - 1);
  if (merged[0].start > bgmStart + ramp) {
    pts.push({ frame: 0, value: baseVol, easing: 'ease-in-out' });
  }
  for (const iv of merged) {
    const localStart = Math.max(0, iv.start - bgmStart);
    const localEnd = Math.min(maxLocal, iv.end - bgmStart);
    const preFrame = Math.max(0, localStart - ramp);
    const postFrame = Math.min(maxLocal, localEnd + ramp);
    if (preFrame < localStart) {
      pts.push({ frame: preFrame, value: baseVol, easing: 'ease-in-out' });
    }
    pts.push({ frame: localStart, value: duckVol, easing: 'linear' });
    pts.push({ frame: localEnd, value: duckVol, easing: 'ease-in-out' });
    if (postFrame > localEnd) {
      pts.push({ frame: postFrame, value: baseVol, easing: 'ease-in-out' });
    }
  }
  if (pts.length > 0 && pts[pts.length - 1].frame < maxLocal) {
    pts.push({ frame: maxLocal, value: baseVol, easing: 'ease-in-out' });
  }
  next.volume = normalizeKeyframeTrack(pts);
  return next;
}
