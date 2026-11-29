import type {
  Clip,
  ClipTransition,
  EditOperation,
  Sequence,
  TimelineMarker,
  TimelineTrackDef,
} from './types';
import {
  evaluateKeyframeTrack,
  normalizeKeyframeTrack,
  resolveClipPropsAtFrame,
  scaleKeyframesForFps,
  splitKeyframesForSplit,
} from './keyframes';
import { clone, uid } from './project';
import { findTrackForClip, isTrackCompatibleWithClip, resolveSequenceTracks } from './tracks';

export type ClipAttributeCategory =
  | 'transform'
  | 'color'
  | 'cropMask'
  | 'textStyle'
  | 'audio'
  | 'transition';

export interface CopiedClipAttributes {
  sourceClipId: string;
  sourceClipName: string;
  sourceKind: Clip['kind'];
  transform?: Record<string, unknown>;
  color?: Record<string, unknown>;
  cropMask?: Record<string, unknown>;
  textStyle?: Record<string, unknown>;
  audio?: Record<string, unknown>;
  transition?: ClipTransition | null;
}

const TRANSFORM_PROP_KEYS = [
  'x',
  'y',
  'scale',
  'rotation',
  'opacity',
  'fit',
  'focalX',
  'focalY',
  'borderRadius',
  'blendMode',
  'cameraBreath',
] as const;

const COLOR_PROP_KEYS = [
  'colorLook',
  'colorLookIntensity',
  'lutName',
  'lutMatrix',
  'brightness',
  'contrast',
  'saturation',
  'temperature',
  'blur',
  'vignette',
  'filmGrain',
  'overlayEffect',
  'rgbSplit',
  'bloom',
  'letterbox',
  'scanlines',
  'lightLeak',
] as const;

const CROP_MASK_PROP_KEYS = [
  'cropTop',
  'cropRight',
  'cropBottom',
  'cropLeft',
  'maskType',
  'maskX',
  'maskY',
  'maskWidth',
  'maskHeight',
  'maskRotation',
  'maskRadius',
  'maskFeather',
  'maskInvert',
] as const;

const TEXT_STYLE_PROP_KEYS = [
  'fontFamily',
  'fontSize',
  'fontWeight',
  'italic',
  'underline',
  'lineHeight',
  'letterSpacing',
  'color',
  'align',
  'position',
  'template',
  'textStylePreset',
  'strokeEnabled',
  'strokeColor',
  'strokeWidth',
  'shadowEnabled',
  'shadowColor',
  'shadowBlur',
  'shadowOffsetY',
  'bgEnabled',
  'background',
  'bgOpacity',
  'bgRadius',
  'bgPaddingX',
  'bgPaddingY',
  'wordHighlight',
  'wordHighlightColor',
  'animation',
  'outAnimation',
  'animDuration',
] as const;

const AUDIO_PROP_KEYS = ['volume', 'pan', 'fadeIn', 'fadeOut'] as const;

function resolveTrackIdForClip(clip: Clip, tracks: readonly TimelineTrackDef[]): string {
  return findTrackForClip(clip, tracks)?.id || clip.track;
}

function getEffectivePlaybackRate(clip: Clip): number {
  const raw = Number(clip.props.playbackRate ?? 1);
  return Number.isFinite(raw) && raw > 0 ? Math.max(0.25, Math.min(4, raw)) : 1;
}

function pickDefinedProps(
  source: Record<string, unknown>,
  keys: readonly string[],
): Record<string, unknown> | undefined {
  const out: Record<string, unknown> = {};
  let count = 0;
  for (const key of keys) {
    if (source[key] !== undefined) {
      out[key] = clone(source[key]);
      count++;
    }
  }
  return count > 0 ? out : undefined;
}

function clampKeyframesToDuration(
  keyframes: Clip['keyframes'],
  duration: number,
): Clip['keyframes'] {
  if (!keyframes) return undefined;
  const maxLocal = Math.max(0, duration - 1);
  const out: NonNullable<Clip['keyframes']> = {};
  for (const [prop, pts] of Object.entries(keyframes) as [
    keyof NonNullable<Clip['keyframes']>,
    NonNullable<Clip['keyframes']>[keyof NonNullable<Clip['keyframes']>],
  ][]) {
    if (!pts?.length) continue;
    const clamped = normalizeKeyframeTrack(
      pts.map((pt) => ({ ...pt, frame: Math.max(0, Math.min(maxLocal, Math.round(pt.frame))) })),
    );
    if (clamped.length) out[prop] = clamped;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Classic NLE Q / W Ripple Trim to Playhead:
 * - `direction === 'start'` (Q): trims content before `playheadFrame`, shifts keyframes,
 *   and ripples the clip plus all downstream unlocked clips on the same track left by `delta`.
 * - `direction === 'end'` (W): trims content after `playheadFrame` and ripples downstream
 *   unlocked clips on the same track left by the trimmed frame count.
 */
export function rippleTrimToPlayheadOperations(
  sequence: Sequence,
  clip: Clip,
  playheadFrame: number,
  direction: 'start' | 'end',
): EditOperation[] {
  if (clip.locked) return [];
  const targetFrame = Math.round(playheadFrame);
  const clipEnd = clip.start + clip.duration;
  if (targetFrame <= clip.start || targetFrame >= clipEnd) return [];

  const tracks = resolveSequenceTracks(sequence);
  const clipTrackKey = resolveTrackIdForClip(clip, tracks);
  const rate = getEffectivePlaybackRate(clip);
  const ops: EditOperation[] = [];

  if (direction === 'start') {
    const delta = targetFrame - clip.start;
    const nextDuration = clip.duration - delta;
    if (nextDuration < 1) return [];

    const isFrozen = clip.props.freezeFrame !== undefined;
    const nextSourceIn =
      clip.kind === 'image' || !clip.assetId
        ? 0
        : isFrozen
          ? clip.sourceIn
          : Math.max(0, clip.sourceIn + Math.round(delta * rate));

    const clipChanges: Partial<Clip> = {
      start: Math.max(0, clip.start),
      duration: nextDuration,
      sourceIn: nextSourceIn,
    };

    if (clip.keyframes) {
      const splitKf = splitKeyframesForSplit(clip.keyframes, delta);
      clipChanges.keyframes = clampKeyframesToDuration(splitKf.right, nextDuration);
    }

    if (clip.transitionIn && clip.transitionIn.durationFrames > nextDuration) {
      clipChanges.transitionIn = {
        ...clip.transitionIn,
        durationFrames: Math.max(1, nextDuration),
      };
    }

    ops.push({
      type: 'updateClip',
      sequenceId: sequence.id,
      clipId: clip.id,
      changes: clipChanges,
    });

    const downstream = sequence.clips
      .filter(
        (other) =>
          other.id !== clip.id &&
          !other.locked &&
          resolveTrackIdForClip(other, tracks) === clipTrackKey &&
          other.start >= clipEnd,
      )
      .sort((a, b) => a.start - b.start);

    const lockedBlockers = sequence.clips.filter(
      (other) =>
        other.id !== clip.id &&
        other.locked &&
        resolveTrackIdForClip(other, tracks) === clipTrackKey &&
        other.start >= clipEnd,
    );

    for (const other of downstream) {
      const nearestLockedEnd = lockedBlockers.reduce((maxEnd, locked) => {
        const lEnd = locked.start + locked.duration;
        return lEnd <= other.start ? Math.max(maxEnd, lEnd) : maxEnd;
      }, clip.start + nextDuration);
      const nextStart = Math.max(nearestLockedEnd, other.start - delta);
      if (nextStart !== other.start) {
        ops.push({
          type: 'updateClip',
          sequenceId: sequence.id,
          clipId: other.id,
          changes: { start: nextStart },
        });
      }
    }

    return ops;
  }

  // direction === 'end' (W)
  const nextDuration = targetFrame - clip.start;
  const delta = clip.duration - nextDuration;
  if (nextDuration < 1 || delta < 1) return [];

  const clipChanges: Partial<Clip> = {
    duration: nextDuration,
  };

  if (clip.keyframes) {
    const splitKf = splitKeyframesForSplit(clip.keyframes, nextDuration);
    clipChanges.keyframes = clampKeyframesToDuration(splitKf.left, nextDuration);
  }

  if (clip.transitionIn && clip.transitionIn.durationFrames > nextDuration) {
    clipChanges.transitionIn = {
      ...clip.transitionIn,
      durationFrames: Math.max(1, nextDuration),
    };
  }

  ops.push({
    type: 'updateClip',
    sequenceId: sequence.id,
    clipId: clip.id,
    changes: clipChanges,
  });

  const downstream = sequence.clips
    .filter(
      (other) =>
        other.id !== clip.id &&
        !other.locked &&
        resolveTrackIdForClip(other, tracks) === clipTrackKey &&
        other.start >= clipEnd,
    )
    .sort((a, b) => a.start - b.start);

  const lockedBlockers = sequence.clips.filter(
    (other) =>
      other.id !== clip.id &&
      other.locked &&
      resolveTrackIdForClip(other, tracks) === clipTrackKey &&
      other.start >= clipEnd,
  );

  for (const other of downstream) {
    const nearestLockedEnd = lockedBlockers.reduce((maxEnd, locked) => {
      const lEnd = locked.start + locked.duration;
      return lEnd <= other.start ? Math.max(maxEnd, lEnd) : maxEnd;
    }, clip.start + nextDuration);
    const nextStart = Math.max(nearestLockedEnd, other.start - delta);
    if (nextStart !== other.start) {
      ops.push({
        type: 'updateClip',
        sequenceId: sequence.id,
        clipId: other.id,
        changes: { start: nextStart },
      });
    }
  }

  return ops;
}

/**
 * One-click Freeze Frame (F) on a video clip:
 * Splits the video at `playheadFrame` into leading segment + muted still hold segment
 * (`props.freezeFrame`, `holdSeconds * fps`) + trailing segment, rippling downstream unlocked
 * clips on the same track so nothing overlaps.
 */
export function freezeFrameOperations(
  sequence: Sequence,
  clip: Clip,
  playheadFrame: number,
  holdSeconds = 2,
): { operations: EditOperation[]; freezeClipId: string } {
  if (clip.locked) throw new Error('片段已锁定，请先解锁再创建定格帧');
  if (clip.kind !== 'video' || !clip.assetId) throw new Error('仅支持对包含素材的视频片段创建定格帧');

  const fps = Math.max(1, sequence.fps || 30);
  const holdFrames = Math.max(1, Math.round(Math.max(0.1, holdSeconds) * fps));
  const clipEnd = clip.start + clip.duration;
  const cutFrame = Math.max(clip.start, Math.min(clipEnd, Math.round(playheadFrame)));
  const offset = cutFrame - clip.start;
  const rate = getEffectivePlaybackRate(clip);
  const freezeSourceFrame =
    clip.props.freezeFrame !== undefined
      ? Math.max(0, Math.round(Number(clip.props.freezeFrame)))
      : Math.max(0, clip.sourceIn + Math.round(offset * rate));

  const freezeClipId = uid('clip');
  const resolvedAtCut = resolveClipPropsAtFrame(clip, Math.min(Math.max(0, clip.duration - 1), offset));
  const freezeProps: Clip['props'] = {
    ...clone(resolvedAtCut),
    freezeFrame: freezeSourceFrame,
  };
  delete freezeProps.playbackRate;

  const freezeClip: Clip = {
    ...clone(clip),
    id: freezeClipId,
    name: `${clip.name} · 定格`,
    start: cutFrame,
    duration: holdFrames,
    sourceIn: 0,
    muted: true,
    locked: false,
    props: freezeProps,
  };
  delete freezeClip.transitionIn;
  delete freezeClip.keyframes;
  delete freezeClip.takes;
  delete freezeClip.activeTakeId;

  const tracks = resolveSequenceTracks(sequence);
  const clipTrackKey = resolveTrackIdForClip(clip, tracks);
  const ops: EditOperation[] = [];

  if (offset > 0 && offset < clip.duration) {
    // Split into [lead] + [freeze] + [tail]
    const splitKf = splitKeyframesForSplit(clip.keyframes, offset);
    const leadChanges: Partial<Clip> = { duration: offset };
    if (clip.keyframes) leadChanges.keyframes = clampKeyframesToDuration(splitKf.left, offset);
    if (clip.transitionIn && clip.transitionIn.durationFrames > offset) {
      leadChanges.transitionIn = {
        ...clip.transitionIn,
        durationFrames: Math.max(1, offset),
      };
    }

    const tailDuration = clip.duration - offset;
    const tailClip: Clip = {
      ...clone(clip),
      id: uid('clip'),
      name: `${clip.name} · 2`,
      start: cutFrame + holdFrames,
      duration: tailDuration,
      sourceIn:
        clip.props.freezeFrame !== undefined
          ? clip.sourceIn
          : Math.max(0, clip.sourceIn + Math.round(offset * rate)),
      locked: false,
    };
    delete tailClip.transitionIn;
    if (splitKf.right) tailClip.keyframes = clampKeyframesToDuration(splitKf.right, tailDuration);
    else delete tailClip.keyframes;

    ops.push(
      { type: 'updateClip', sequenceId: sequence.id, clipId: clip.id, changes: leadChanges },
      { type: 'addClip', sequenceId: sequence.id, clip: freezeClip },
      { type: 'addClip', sequenceId: sequence.id, clip: tailClip },
    );
  } else if (offset <= 0) {
    // Insert freeze frame immediately before the clip and shift clip right
    freezeClip.start = clip.start;
    ops.push(
      {
        type: 'updateClip',
        sequenceId: sequence.id,
        clipId: clip.id,
        changes: { start: clip.start + holdFrames },
      },
      { type: 'addClip', sequenceId: sequence.id, clip: freezeClip },
    );
  } else {
    // Append freeze frame at the tail of the clip
    freezeClip.start = clipEnd;
    ops.push({ type: 'addClip', sequenceId: sequence.id, clip: freezeClip });
  }

  // Shift downstream unlocked clips on the same track to prevent overlap
  const downstream = sequence.clips
    .filter(
      (other) =>
        other.id !== clip.id &&
        !other.locked &&
        resolveTrackIdForClip(other, tracks) === clipTrackKey &&
        other.start >= clipEnd,
    )
    .sort((a, b) => a.start - b.start);

  for (const other of downstream) {
    ops.push({
      type: 'updateClip',
      sequenceId: sequence.id,
      clipId: other.id,
      changes: { start: other.start + holdFrames },
    });
  }

  return { operations: ops, freezeClipId };
}

/**
 * Synchronized multi-clip translation:
 * Preserves relative spacing between all selected unlocked clips, clamps minimum start >= 0,
 * skips locked clips, and optionally updates target tracks or ripples downstream clips.
 */
export function moveSelectedClipsOperations(
  sequence: Sequence,
  clipIds: string[],
  deltaFrames: number,
  opts?: { targetTrackByClipId?: Record<string, TimelineTrackDef>; autoRipple?: boolean },
): EditOperation[] {
  const idSet = new Set(clipIds);
  const targets = sequence.clips.filter((c) => idSet.has(c.id) && !c.locked);
  if (!targets.length) return [];

  const minStart = Math.min(...targets.map((c) => c.start));
  const clampedDelta = Math.max(-minStart, Math.round(deltaFrames));
  const tracks = resolveSequenceTracks(sequence);
  const ops: EditOperation[] = [];
  const movedIds = new Set(targets.map((t) => t.id));
  const targetTrackMap = opts?.targetTrackByClipId;

  for (const clip of targets) {
    const nextStart = clip.start + clampedDelta;
    const origTrack = findTrackForClip(clip, tracks);
    const requestedTrack = targetTrackMap?.[clip.id];
    const trackChanged = Boolean(
      requestedTrack &&
        isTrackCompatibleWithClip(requestedTrack, clip.kind) &&
        requestedTrack.id !== origTrack?.id,
    );

    if (nextStart === clip.start && !trackChanged) continue;

    const changes: Partial<Clip> = {};
    if (nextStart !== clip.start) changes.start = nextStart;
    if (trackChanged && requestedTrack) {
      changes.track = requestedTrack.kind;
      changes.trackId = requestedTrack.id;
      changes.layer = requestedTrack.layer;
    }

    ops.push({
      type: 'updateClip',
      sequenceId: sequence.id,
      clipId: clip.id,
      changes,
    });
  }

  if (opts?.autoRipple && clampedDelta !== 0) {
    const byTrack = new Map<string, Clip[]>();
    for (const clip of targets) {
      const requestedTrack = targetTrackMap?.[clip.id];
      const effectiveTrackId =
        requestedTrack && isTrackCompatibleWithClip(requestedTrack, clip.kind)
          ? requestedTrack.id
          : resolveTrackIdForClip(clip, tracks);
      const list = byTrack.get(effectiveTrackId) || [];
      list.push(clip);
      byTrack.set(effectiveTrackId, list);
    }

    for (const [trackKey, group] of byTrack.entries()) {
      const groupOldEnd = Math.max(...group.map((c) => c.start + c.duration));
      const groupNewEnd = groupOldEnd + clampedDelta;
      const downstream = sequence.clips
        .filter(
          (other) =>
            !movedIds.has(other.id) &&
            !other.locked &&
            resolveTrackIdForClip(other, tracks) === trackKey &&
            other.start >= groupOldEnd,
        )
        .sort((a, b) => a.start - b.start);

      const lockedBlockers = sequence.clips.filter(
        (other) =>
          !movedIds.has(other.id) &&
          other.locked &&
          resolveTrackIdForClip(other, tracks) === trackKey &&
          other.start >= groupOldEnd,
      );

      for (const other of downstream) {
        const minBound =
          clampedDelta < 0
            ? lockedBlockers.reduce((maxEnd, locked) => {
                const lEnd = locked.start + locked.duration;
                return lEnd <= other.start ? Math.max(maxEnd, lEnd) : maxEnd;
              }, groupNewEnd)
            : 0;
        const nextStart = Math.max(minBound, other.start + clampedDelta);
        if (nextStart !== other.start) {
          ops.push({
            type: 'updateClip',
            sequenceId: sequence.id,
            clipId: other.id,
            changes: { start: nextStart },
          });
        }
      }
    }
  }

  return ops;
}

/**
 * Extracts categorized attributes from a clip for Copy/Paste Attributes workflows.
 */
export function extractClipAttributes(clip: Clip): CopiedClipAttributes {
  const props = clip.props || {};
  const isAudioOnly = clip.kind === 'audio';
  const isTextLike = clip.kind === 'title' || clip.kind === 'caption';
  const hasAudio = clip.kind === 'audio' || clip.kind === 'video';

  return {
    sourceClipId: clip.id,
    sourceClipName: clip.name,
    sourceKind: clip.kind,
    ...(isAudioOnly ? {} : { transform: pickDefinedProps(props, TRANSFORM_PROP_KEYS) }),
    ...(isAudioOnly ? {} : { color: pickDefinedProps(props, COLOR_PROP_KEYS) }),
    ...(isAudioOnly ? {} : { cropMask: pickDefinedProps(props, CROP_MASK_PROP_KEYS) }),
    ...(isTextLike ? { textStyle: pickDefinedProps(props, TEXT_STYLE_PROP_KEYS) } : {}),
    ...(hasAudio ? { audio: pickDefinedProps(props, AUDIO_PROP_KEYS) } : {}),
    ...(isAudioOnly ? {} : { transition: clip.transitionIn ? clone(clip.transitionIn) : null }),
  };
}

/**
 * Pastes selected attribute categories onto one or more unlocked target clips.
 */
export function pasteClipAttributesOperations(
  sequence: Sequence,
  targetClipIds: string[],
  attrs: CopiedClipAttributes,
  categories: ClipAttributeCategory[],
): EditOperation[] {
  if (!targetClipIds.length || !categories.length) return [];
  const catSet = new Set(categories);
  const seen = new Set<string>();
  const ops: EditOperation[] = [];

  for (const clipId of targetClipIds) {
    if (seen.has(clipId)) continue;
    seen.add(clipId);
    const target = sequence.clips.find((c) => c.id === clipId);
    if (!target || target.locked) continue;

    const isAudioOnly = target.kind === 'audio';
    const isTextLike = target.kind === 'title' || target.kind === 'caption';
    const hasAudio = target.kind === 'audio' || target.kind === 'video';

    const nextProps: Record<string, unknown> = {};
    if (catSet.has('transform') && !isAudioOnly && attrs.transform) {
      Object.assign(nextProps, clone(attrs.transform));
    }
    if (catSet.has('color') && !isAudioOnly && attrs.color) {
      Object.assign(nextProps, clone(attrs.color));
    }
    if (catSet.has('cropMask') && !isAudioOnly && attrs.cropMask) {
      Object.assign(nextProps, clone(attrs.cropMask));
    }
    if (catSet.has('textStyle') && isTextLike && attrs.textStyle) {
      Object.assign(nextProps, clone(attrs.textStyle));
    }
    if (catSet.has('audio') && hasAudio && attrs.audio) {
      Object.assign(nextProps, clone(attrs.audio));
    }

    const changes: Partial<Clip> = {};
    if (Object.keys(nextProps).length > 0) {
      changes.props = nextProps;
    }

    if (catSet.has('transition') && !isAudioOnly && 'transition' in attrs) {
      if (attrs.transition) {
        changes.transitionIn = {
          type: attrs.transition.type,
          durationFrames: Math.max(1, Math.min(target.duration, attrs.transition.durationFrames)),
        };
      } else {
        changes.transitionIn = null;
      }
    }

    if (Object.keys(changes).length > 0) {
      ops.push({
        type: 'updateClip',
        sequenceId: sequence.id,
        clipId: target.id,
        changes,
      });
    }
  }

  return ops;
}

/**
 * Applies the full typography, stroke, shadow, background, positioning, preset and
 * word-highlight styling from `sourceClip` to every other unlocked caption on the same track,
 * while preserving each caption's text and word timings.
 */
export function applyCaptionStyleToTrackOperations(
  sequence: Sequence,
  sourceClip: Clip,
): EditOperation[] {
  const tracks = resolveSequenceTracks(sequence);
  const trackKey = resolveTrackIdForClip(sourceClip, tracks);
  const srcProps = sourceClip.props || {};

  const stylePayload: Record<string, unknown> = {};
  const styleKeys: readonly string[] = [
    ...TEXT_STYLE_PROP_KEYS,
    'x',
    'y',
    'scale',
    'rotation',
    'opacity',
    'blendMode',
  ];

  for (const key of styleKeys) {
    if (srcProps[key] !== undefined) {
      stylePayload[key] = clone(srcProps[key]);
    }
  }

  // Always propagate boolean style toggles explicitly so disabling stroke/bg/shadow/highlight syncs cleanly
  stylePayload.strokeEnabled = Boolean(srcProps.strokeEnabled);
  stylePayload.shadowEnabled = Boolean(srcProps.shadowEnabled);
  stylePayload.wordHighlight = Boolean(srcProps.wordHighlight);
  stylePayload.italic = Boolean(srcProps.italic);
  stylePayload.underline = Boolean(srcProps.underline);
  stylePayload.bgEnabled =
    srcProps.bgEnabled !== undefined
      ? Boolean(srcProps.bgEnabled)
      : Boolean(srcProps.background && srcProps.background !== 'transparent');
  if (!stylePayload.bgEnabled) {
    stylePayload.background = 'transparent';
  }

  const ops: EditOperation[] = [];
  for (const other of sequence.clips) {
    if (other.id === sourceClip.id || other.locked || other.kind !== 'caption') continue;
    if (resolveTrackIdForClip(other, tracks) !== trackKey) continue;
    ops.push({
      type: 'updateClip',
      sequenceId: sequence.id,
      clipId: other.id,
      changes: { props: clone(stylePayload) },
    });
  }

  return ops;
}

/**
 * Creates or updates a timeline marker (sorted chronologically by frame).
 */
export function upsertMarkerOperations(
  sequence: Sequence,
  marker: Omit<TimelineMarker, 'id'> & { id?: string },
): EditOperation[] {
  const existing = (sequence.markers || []).map((m) => ({ ...m }));
  const normalized: TimelineMarker = {
    id: marker.id?.trim() || uid('mk'),
    frame: Math.max(0, Math.round(marker.frame)),
    label: (marker.label || '').trim() || '标记',
    ...(marker.color ? { color: marker.color } : {}),
    ...(marker.note !== undefined && marker.note.trim() ? { note: marker.note.trim() } : {}),
  };

  const idx = existing.findIndex((m) => m.id === normalized.id);
  if (idx >= 0) existing[idx] = normalized;
  else existing.push(normalized);

  existing.sort((a, b) => a.frame - b.frame || a.id.localeCompare(b.id));

  return [
    {
      type: 'updateSequence',
      sequenceId: sequence.id,
      changes: { markers: existing },
    },
  ];
}

/**
 * Removes a timeline marker by ID.
 */
export function removeMarkerOperations(sequence: Sequence, markerId: string): EditOperation[] {
  const existing = sequence.markers || [];
  const next = existing.filter((m) => m.id !== markerId);
  if (next.length === existing.length) return [];
  return [
    {
      type: 'updateSequence',
      sequenceId: sequence.id,
      changes: { markers: next },
    },
  ];
}

/**
 * Jumps to the previous or next clip cut boundary, marker, or I/O point (for Up/Down navigation).
 */
export function findNextCutOrMarkerFrame(
  sequence: Sequence,
  currentFrame: number,
  direction: 'prev' | 'next',
): number {
  const points = new Set<number>([0]);
  for (const c of sequence.clips) {
    points.add(Math.max(0, Math.round(c.start)));
    points.add(Math.max(0, Math.round(c.start + c.duration)));
  }
  for (const m of sequence.markers || []) {
    points.add(Math.max(0, Math.round(m.frame)));
  }
  if (sequence.inFrame != null && Number.isFinite(sequence.inFrame)) {
    points.add(Math.max(0, Math.round(sequence.inFrame)));
  }
  if (sequence.outFrame != null && Number.isFinite(sequence.outFrame)) {
    points.add(Math.max(0, Math.round(sequence.outFrame)));
  }

  const sorted = [...points].sort((a, b) => a - b);
  const cur = Math.max(0, Math.round(currentFrame));

  if (direction === 'next') {
    for (const p of sorted) {
      if (p > cur) return p;
    }
    return cur;
  }

  for (let i = sorted.length - 1; i >= 0; i--) {
    if (sorted[i] < cur) return sorted[i];
  }
  return 0;
}

/**
 * Safely updates clip `playbackRate` (0.25 .. 4.0) and proportionally recalculates
 * clip duration + keyframe frame positions when `keepDuration === false`.
 */
export function changeClipSpeedOperations(
  sequence: Sequence,
  clip: Clip,
  nextRate: number,
  keepDuration = false,
): EditOperation[] {
  if (clip.locked) return [];
  const safeNext = Math.max(0.25, Math.min(4, Math.round(nextRate * 100) / 100));
  const prevRate = getEffectivePlaybackRate(clip);
  const nextDuration = keepDuration
    ? clip.duration
    : Math.max(1, Math.round(clip.duration * (prevRate / safeNext)));

  if (Math.abs(safeNext - prevRate) < 1e-4 && nextDuration === clip.duration) return [];

  const changes: Partial<Clip> = {
    props: { playbackRate: safeNext },
  };

  if (nextDuration !== clip.duration) {
    changes.duration = nextDuration;
    if (clip.keyframes) {
      const scaled = scaleKeyframesForFps(clip.keyframes, nextDuration / Math.max(1, clip.duration));
      changes.keyframes = clampKeyframesToDuration(scaled, nextDuration);
    }
    if (clip.transitionIn && clip.transitionIn.durationFrames > nextDuration) {
      changes.transitionIn = {
        ...clip.transitionIn,
        durationFrames: Math.max(1, nextDuration),
      };
    }
  }

  return [
    {
      type: 'updateClip',
      sequenceId: sequence.id,
      clipId: clip.id,
      changes,
    },
  ];
}

/**
 * Single or multi-clip delete with safe per-track ripple gap closing
 * (skips locked clips and never collides with locked anchors).
 */
export function deleteClipsWithAutoRippleOperations(
  sequence: Sequence,
  clipIds: string[],
  ripple: boolean,
): EditOperation[] {
  const idSet = new Set(clipIds);
  const targets = sequence.clips.filter((c) => idSet.has(c.id) && !c.locked);
  if (!targets.length) return [];

  const ops: EditOperation[] = targets.map((c) => ({
    type: 'deleteClip',
    sequenceId: sequence.id,
    clipId: c.id,
    ripple: false,
  }));

  if (!ripple) return ops;

  const tracks = resolveSequenceTracks(sequence);
  const removedIds = new Set(targets.map((c) => c.id));
  const intervalsByTrack = new Map<string, { start: number; end: number }[]>();

  for (const c of targets) {
    const key = resolveTrackIdForClip(c, tracks);
    const list = intervalsByTrack.get(key) || [];
    list.push({ start: c.start, end: c.start + c.duration });
    intervalsByTrack.set(key, list);
  }

  for (const [trackKey, rawIntervals] of intervalsByTrack.entries()) {
    rawIntervals.sort((a, b) => a.start - b.start);
    const merged: { start: number; end: number }[] = [];
    for (const iv of rawIntervals) {
      const prev = merged[merged.length - 1];
      if (prev && iv.start <= prev.end) {
        prev.end = Math.max(prev.end, iv.end);
      } else {
        merged.push({ ...iv });
      }
    }

    const remainingOnTrack = sequence.clips
      .filter((c) => !removedIds.has(c.id) && resolveTrackIdForClip(c, tracks) === trackKey)
      .sort((a, b) => a.start - b.start);

    const lockedOnTrack = remainingOnTrack.filter((c) => c.locked);
    const prevEndByPos: number[] = [];

    for (const rem of remainingOnTrack) {
      if (rem.locked) {
        prevEndByPos.push(rem.start + rem.duration);
        continue;
      }

      let shift = 0;
      for (const iv of merged) {
        if (iv.end <= rem.start) {
          shift += iv.end - iv.start;
        }
      }

      if (shift <= 0) {
        prevEndByPos.push(rem.start + rem.duration);
        continue;
      }

      const nearestLockedEnd = lockedOnTrack.reduce((maxEnd, locked) => {
        const lEnd = locked.start + locked.duration;
        return lEnd <= rem.start ? Math.max(maxEnd, lEnd) : maxEnd;
      }, 0);

      const prevCursor = prevEndByPos.length ? Math.max(...prevEndByPos) : 0;
      const candidateStart = Math.max(0, rem.start - shift);
      const safeStart = Math.max(nearestLockedEnd, Math.min(rem.start, Math.max(candidateStart, prevCursor)));

      prevEndByPos.push(safeStart + rem.duration);
      if (safeStart !== rem.start) {
        ops.push({
          type: 'updateClip',
          sequenceId: sequence.id,
          clipId: rem.id,
          changes: { start: safeStart },
        });
      }
    }
  }

  return ops;
}

/** Helper exported for VuMeter / Timeline fade envelope calculation parity. */
export function evaluateClipAudioGainAtLocalFrame(clip: Clip, localFrame: number, fps: number): number {
  const staticBase = Number(clip.props.volume ?? 1);
  const base = Math.max(0, evaluateKeyframeTrack(clip.keyframes?.volume, localFrame, staticBase));
  if (base <= 0) return 0;
  const clipSec = clip.duration / Math.max(1, fps);
  const defaultIn = clip.kind === 'audio' ? Math.min(0.45, clipSec * 0.18) : Math.min(0.05, clipSec * 0.1);
  const defaultOut = clip.kind === 'audio' ? Math.min(0.7, clipSec * 0.22) : Math.min(0.05, clipSec * 0.1);
  const fadeInSec = clip.props.fadeIn !== undefined ? Math.max(0, Number(clip.props.fadeIn)) : defaultIn;
  const fadeOutSec = clip.props.fadeOut !== undefined ? Math.max(0, Number(clip.props.fadeOut)) : defaultOut;
  const inGain = fadeInSec > 0 ? Math.max(0, Math.min(1, localFrame / Math.max(1, fadeInSec * fps))) : 1;
  const outGain =
    fadeOutSec > 0
      ? Math.max(0, Math.min(1, (clip.duration - localFrame) / Math.max(1, fadeOutSec * fps)))
      : 1;
  return base * Math.min(inGain, outGain);
}
