import {clipFades} from '../core/audioEnvelope';
import React, { useState, useRef, useEffect, useLayoutEffect, useMemo, useCallback } from 'react';
import {
  Eye,
  EyeOff,
  Lock,
  Unlock,
  Volume2,
  VolumeX,
  Type,
  Film,
  Layers,
  AlertTriangle,
  Sparkles,
  Plus,
  X,
  Diamond,
  Scissors,
  ArrowLeftToLine,
  ArrowRightToLine,
  Snowflake,
  Unlink,
  Copy,
  ClipboardPaste,
  PackagePlus,
  Trash2,
  Flag,
  Wand2,
} from 'lucide-react';
import type {
  Sequence,
  Clip,
  Project,
  EditOperation,
  Track,
  TransitionType,
  Asset,
  TimelineTrackDef,
  TimelineMarker,
  KeyframeProperty,
} from '../core/types';
import { BUILT_IN_TRANSITIONS } from '../core/presets';
import { listAllKeyframeFrames, moveClipKeyframeFrame } from '../core/keyframes';
import {
  createNewTrackDef,
  findTrackForClip,
  formatTrackCode,
  isTrackCompatibleWithClip,
  resolveSequenceTracks,
} from '../core/tracks';
import {
  detachAudioFromClipOperations,
  getEffectivePlaybackRate,
  durationOf,
  splitOperations,
  sourceAt,
  timecode,
  timecodeFrames,
} from '../core/project';
import {
  applyCaptionStyleToTrackOperations,
  deleteClipsWithAutoRippleOperations,
  extractClipAttributes,
  freezeFrameOperations,
  moveSelectedClipsOperations,
  pasteClipAttributesOperations,
  removeMarkerOperations,
  rippleTrimToPlayheadOperations,
  upsertMarkerOperations,
  type ClipAttributeCategory,
  type CopiedClipAttributes,
} from '../core/nle';
import { mediaUrl } from '../composition/Film';
import { pointerDrag } from '../lib/pointerDrag';
import type { PlayheadClock } from '../lib/playheadClock';
import {
  TimelineCurveHeader,
  TimelineCurveLane,
  defaultCurvePropertyForClip,
} from './TimelineCurveDrawer';

export interface TimelineProps {
  project: Project;
  sequence: Sequence;
  playheadClock?: PlayheadClock;
  frame?: number;
  selected: string | null;
  selectedIds?: string[];
  onSelect: (id: string | null, additive?: boolean) => void;
  onSelectMany?: (ids: string[], primaryId: string | null) => void;
  onSeek: (frame: number, options?: { scrubbing?: boolean }) => void;
  onEndScrub?: (frame: number) => void;
  onEdit: (name: string, operations: EditOperation[]) => void;
  onAssetDrop: (id: string, frame: number, targetTrack?: { track: Track; trackId: string; layer: number }) => void;
  mediaOrigin: string;
  zoom: number;
  onZoomChange?: (nextZoom: number) => void;
  snap: boolean;
  toolMode?: 'select' | 'razor';
  curveClipId?: string | null;
  onToggleCurveClip?: (clipId: string | null) => void;
  onRequestFreezeFrame?: (clip: Clip) => void;
  onCopyAttributes?: (clip: Clip) => void;
  onPasteAttributes?: (targetClipIds: string[]) => void;
  hasCopiedAttributes?: boolean;
  onDetachAudio?: (clip: Clip) => void;
  onSaveAsAsset?: () => void;
  onAddMarkerAt?: (frame: number) => void;
  onEditMarker?: (marker: TimelineMarker) => void;
  onDeleteMarker?: (markerId: string) => void;
  autoRipple?: boolean;
}

const ALL_PASTE_CATEGORIES: ClipAttributeCategory[] = [
  'transform',
  'color',
  'cropMask',
  'textStyle',
  'audio',
  'transition',
];

type TimelineDragState = {
  id: string;
  mode: 'move' | 'in' | 'out' | 'slip';
  start: number;
  duration: number;
  sourceIn: number;
  deltaFrames: number;
  multiIds?: string[];
  snapFrame?: number;
  targetTrackId?: string;
};

type FadeDragState = {
  clipId: string;
  edge: 'in' | 'out';
  seconds: number;
};

type MarqueeRect = {
  left: number;
  top: number;
  width: number;
  height: number;
};

type ContextMenuState =
  | { kind: 'clip'; x: number; y: number; clip: Clip }
  | { kind: 'ruler'; x: number; y: number; frame: number; marker?: TimelineMarker };

const WaveformSvg = React.memo(function WaveformSvg({
  waveform,
  sourceIn,
  clipDuration,
  assetDurationFrames,
  volume,
  bars,
  isVideo,
}: {
  waveform: number[];
  sourceIn: number;
  clipDuration: number;
  assetDurationFrames: number;
  volume: number;
  bars: number;
  isVideo: boolean;
}) {
  const pathD = useMemo(() => {
    const count = Math.max(16, Math.min(120, bars));
    const step = 100 / count;
    const barW = Math.max(0.35, step * 0.56);
    const volScale = Math.min(1, volume);
    const segs: string[] = [];
    for (let i = 0; i < count; i++) {
      const idx = Math.min(
        waveform.length - 1,
        Math.floor(((sourceIn + (i / count) * clipDuration) / Math.max(1, assetDurationFrames)) * waveform.length),
      );
      const amp = waveform[idx] || 0;
      const h = Math.max(2, Math.min(30, (0.08 + amp * (isVideo ? 0.55 : 0.86) * volScale) * 32));
      const x = i * step;
      const y = 32 - h;
      segs.push(`M${x.toFixed(1)},32V${y.toFixed(1)}h${barW.toFixed(2)}V32Z`);
    }
    return segs.join('');
  }, [waveform, sourceIn, clipDuration, assetDurationFrames, volume, bars, isVideo]);

  return (
    <div className={`waveform ${isVideo ? 'video-wave' : ''}`}>
      <svg viewBox="0 0 100 32" preserveAspectRatio="none" style={{ width: '100%', height: '100%', display: 'block' }}>
        <path d={pathD} fill="currentColor" />
      </svg>
    </div>
  );
});

const TICK_STEPS = [0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];

type LaneRow = {
  id: Track;
  trackId: string;
  trackDef: TimelineTrackDef;
  code: string;
  label: string;
  icon: typeof Film;
  clips: Clip[];
  index: number;
  key: string;
};

const iconForTrack = (kind: Track) =>
  kind === 'overlay' ? Layers : kind === 'visual' ? Film : kind === 'caption' ? Type : Volume2;

function formatRateBadge(rate: number): string {
  const fixed = rate.toFixed(2).replace(/\.?0+$/, '');
  return `${fixed}x`;
}

const TimelineTrackLabels = React.memo(function TimelineTrackLabels({
  labelsRef,
  fps,
  rows,
  allTracks,
  allClips,
  sequenceId,
  mutedSet,
  soloSet,
  anySolo,
  mutedVideoAudio,
  curveClip,
  curveRowKey,
  curveProp,
  curveSelectedFrame,
  currentFrame,
  onChangeCurveProp,
  onSelectCurveFrame,
  onCloseCurve,
  onEdit,
  onAddTrack,
  onRenameTrack,
  onDeleteTrack,
  onToggleLock,
  onToggleSolo,
  onToggleVisMute,
  onToggleVideoAudioMute,
}: {
  labelsRef: React.RefObject<HTMLDivElement | null>;
  fps: number;
  rows: LaneRow[];
  allTracks: TimelineTrackDef[];
  allClips: Clip[];
  sequenceId: string;
  mutedSet: Set<Track>;
  soloSet: Set<Track>;
  anySolo: boolean;
  mutedVideoAudio: boolean;
  curveClip: Clip | null;
  curveRowKey: string | null;
  curveProp: KeyframeProperty;
  curveSelectedFrame: number | null;
  currentFrame: number;
  onChangeCurveProp: (p: KeyframeProperty) => void;
  onSelectCurveFrame: (f: number | null) => void;
  onCloseCurve: () => void;
  onEdit: (name: string, ops: EditOperation[]) => void;
  onAddTrack: (group: 'video' | 'caption' | 'audio') => void;
  onRenameTrack: (trackId: string, name: string) => void;
  onDeleteTrack: (trackId: string) => void;
  onToggleLock: (trackDef: TimelineTrackDef) => void;
  onToggleSolo: (trackDef: TimelineTrackDef) => void;
  onToggleVisMute: (trackDef: TimelineTrackDef) => void;
  onToggleVideoAudioMute: () => void;
}) {
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const primaryVisualId = allTracks.find((t) => t.kind === 'visual')?.id;
  const visualCount = allTracks.filter((t) => t.kind === 'visual').length;

  useEffect(() => {
    if (!addMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!(e.target as HTMLElement)?.closest('.track-add-anchor')) setAddMenuOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [addMenuOpen]);

  return (
    <div className="track-labels" ref={labelsRef}>
      <div className="ruler-label">
        <span>{fps} FPS</span>
        <div className="track-add-anchor">
          <button
            type="button"
            className="track-add-btn"
            aria-label="新增轨道"
            title="新增视频 / 声音 / 字幕轨道"
            aria-expanded={addMenuOpen}
            onClick={() => setAddMenuOpen((v) => !v)}
          >
            <Plus size={11} />
          </button>
          {addMenuOpen && (
            <div className="track-add-popover" role="menu" aria-label="新增多轨轨道">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setAddMenuOpen(false);
                  onAddTrack('video');
                }}
              >
                <Layers size={11} /> 新增视频轨 (V)
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setAddMenuOpen(false);
                  onAddTrack('audio');
                }}
              >
                <Volume2 size={11} /> 新增声音轨 (A)
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setAddMenuOpen(false);
                  onAddTrack('caption');
                }}
              >
                <Type size={11} /> 新增字幕轨 (T)
              </button>
            </div>
          )}
        </div>
      </div>
      {rows.map((t) => {
        const def = t.trackDef;
        const isHiddenOrMuted = Boolean(def.muted) || mutedSet.has(t.id);
        const isSolo = Boolean(def.solo) || soloSet.has(t.id);
        const isDimmedBySolo = anySolo && !isSolo;
        const isAudio = t.id === 'audio';
        const isPrimaryVisual = def.id === primaryVisualId;
        const trackClips = allClips.filter((c) => findTrackForClip(c, allTracks)?.id === def.id);
        const trackLocked = trackClips.length > 0 && trackClips.every((c) => c.locked);
        const canDelete = !(def.kind === 'visual' && visualCount <= 1) && t.index === 0;
        const displayCode = t.index === 0 ? t.code : `${t.code}·${t.index + 1}`;
        const isRenaming = renamingId === def.id && t.index === 0;
        const hasLockedClips = trackClips.some((c) => c.locked);

        const commitRename = () => {
          const next = renameDraft.trim();
          setRenamingId(null);
          if (next && next !== def.name) onRenameTrack(def.id, next);
        };

        return (
          <React.Fragment key={t.key}>
            <div
              className={`track-label ${t.id} ${isHiddenOrMuted || isDimmedBySolo ? 'is-muted' : ''} ${isSolo ? 'is-solo' : ''}`}
              data-track-id={def.id}
            >
              <b className="track-code">{displayCode}</b>
              {isRenaming ? (
                <input
                  className="track-rename-input"
                  aria-label={`重命名轨道 ${def.name}`}
                  autoFocus
                  value={renameDraft}
                  onChange={(e) => setRenameDraft(e.target.value)}
                  onBlur={commitRename}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitRename();
                    if (e.key === 'Escape') setRenamingId(null);
                  }}
                />
              ) : (
                <span
                  className="track-name-text"
                  title={t.index === 0 ? `${t.label}（双击重命名轨道）` : t.label}
                  onDoubleClick={() => {
                    if (t.index !== 0) return;
                    setRenamingId(def.id);
                    setRenameDraft(def.name);
                  }}
                >
                  {t.label}
                </span>
              )}
              {t.index === 0 && !isRenaming && (
                <div className="track-head-acts">
                  <button
                    type="button"
                    className={`track-solo-btn ${isSolo ? 'active' : ''}`}
                    aria-label={`${isSolo ? '取消独奏' : '独奏'}${t.label}轨`}
                    title={`${isSolo ? '取消' : '开启'}${t.label}轨独奏 (Solo)`}
                    onClick={() => onToggleSolo(def)}
                  >
                    S
                  </button>
                  <button
                    type="button"
                    className={`track-head-btn ${trackLocked ? 'locked-active' : ''}`}
                    aria-label={`${trackLocked ? '解锁' : '锁定'}${t.label}轨`}
                    title={`${trackLocked ? '解锁整条' : '锁定整条'}${t.label}轨`}
                    disabled={!trackClips.length}
                    onClick={() => onToggleLock(def)}
                  >
                    {trackLocked ? <Lock size={10} /> : <Unlock size={10} />}
                  </button>
                  {isPrimaryVisual && (
                    <button
                      type="button"
                      className={`track-mute-btn ${mutedVideoAudio ? 'active' : ''}`}
                      aria-label={mutedVideoAudio ? '恢复视频原声' : '静音视频原声'}
                      title={
                        mutedVideoAudio
                          ? '恢复 V1 视频内嵌同期声（独立于声音轨）'
                          : '静音 V1 视频内嵌同期声（不影响独立声音轨）'
                      }
                      onClick={onToggleVideoAudioMute}
                    >
                      {mutedVideoAudio ? <VolumeX size={11} /> : <Volume2 size={11} />}
                    </button>
                  )}
                  <button
                    type="button"
                    className={`track-mute-btn ${isHiddenOrMuted ? 'active' : ''}`}
                    aria-label={
                      isAudio
                        ? `${isHiddenOrMuted ? '取消静音' : '静音'}${t.label}轨`
                        : `${isHiddenOrMuted ? '显示' : '隐藏'}${t.label}轨`
                    }
                    title={
                      isAudio
                        ? `${isHiddenOrMuted ? '恢复声音' : '静音'} ${t.label}轨`
                        : `${isHiddenOrMuted ? '显示' : '隐藏'} ${t.label}轨画面`
                    }
                    onClick={() => onToggleVisMute(def)}
                  >
                    {isAudio ? (
                      isHiddenOrMuted ? <VolumeX size={11} /> : <Volume2 size={11} />
                    ) : isHiddenOrMuted ? (
                      <EyeOff size={11} />
                    ) : (
                      <Eye size={11} />
                    )}
                  </button>
                  {canDelete && (
                    <button
                      type="button"
                      className="track-head-btn track-del-btn"
                      aria-label={`删除轨道 ${t.label}`}
                      disabled={hasLockedClips}
                      title={hasLockedClips ? '轨道包含已锁定片段，无法删除' : `删除轨道「${t.label}」`}
                      onClick={() => onDeleteTrack(def.id)}
                    >
                      <X size={10} />
                    </button>
                  )}
                </div>
              )}
            </div>
            {curveClip && curveRowKey === t.key && (
              <TimelineCurveHeader
                clip={curveClip}
                sequenceId={sequenceId}
                prop={curveProp}
                selectedFrame={curveSelectedFrame}
                currentFrame={currentFrame}
                onChangeProp={onChangeCurveProp}
                onSelectFrame={onSelectCurveFrame}
                onEdit={onEdit}
                onClose={onCloseCurve}
              />
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
});

const TimelineRuler = React.memo(function TimelineRuler({
  ticks,
  totalFrames,
  duration,
  fps,
  showFramePrecision,
  markers,
  inFrame,
  outFrame,
  onStartScrub,
  onSeekMarker,
  onDoubleClickMarker,
  onMarkerContextMenu,
  onRulerContextMenu,
}: {
  ticks: number[];
  totalFrames: number;
  duration: number;
  fps: number;
  showFramePrecision: boolean;
  markers: TimelineMarker[];
  inFrame?: number | null;
  outFrame?: number | null;
  onStartScrub: (e: React.PointerEvent<HTMLDivElement>) => void;
  onSeekMarker: (frame: number) => void;
  onDoubleClickMarker: (marker: TimelineMarker) => void;
  onMarkerContextMenu: (e: React.MouseEvent<HTMLButtonElement>, marker: TimelineMarker) => void;
  onRulerContextMenu: (e: React.MouseEvent<HTMLDivElement>) => void;
}) {
  const hasIO = inFrame != null || outFrame != null;
  const rawIn = inFrame != null ? Math.max(0, inFrame) : 0;
  const rawOut = outFrame != null ? Math.min(totalFrames, outFrame) : Math.min(totalFrames, duration);
  const ioStart = Math.min(rawIn, rawOut);
  const ioEnd = Math.max(rawIn, rawOut);

  return (
    <div className="ruler" onPointerDown={onStartScrub} onContextMenu={onRulerContextMenu}>
      {hasIO && (
        <div
          className="tl-io-range"
          style={{
            left: `${(ioStart / totalFrames) * 100}%`,
            width: `${(Math.max(1, ioEnd - ioStart) / totalFrames) * 100}%`,
          }}
          title={`入出点区间：${timecodeFrames(ioStart, fps)} — ${timecodeFrames(ioEnd, fps)}`}
        />
      )}
      {ticks.map((tickFrame, i) => (
        <span style={{ left: `${(tickFrame / totalFrames) * 100}%` }} key={i}>
          {showFramePrecision ? timecodeFrames(tickFrame, fps) : timecode(tickFrame, fps).slice(0, 5)}
        </span>
      ))}
      {markers.map((m) => (
        <button
          key={m.id}
          type="button"
          className="tl-marker"
          style={{
            left: `${(Math.min(totalFrames, Math.max(0, m.frame)) / totalFrames) * 100}%`,
            ['--marker-color' as string]: m.color || '#f59e0b',
          }}
          aria-label={`标记点 ${m.label}`}
          title={`${m.label}${m.note ? ` — ${m.note}` : ''} (${timecodeFrames(m.frame, fps)}) · 点击跳转 / 右键管理`}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onSeekMarker(m.frame);
          }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            onDoubleClickMarker(m);
          }}
          onContextMenu={(e) => onMarkerContextMenu(e, m)}
        />
      ))}
    </div>
  );
});

const TimelineLanes = React.memo(function TimelineLanes({
  rows,
  mutedSet,
  soloSet,
  anySolo,
  assetsById,
  sequenceId,
  fps,
  totalFrames,
  contentWidth,
  selected,
  selectedIds,
  marqueeHitIds,
  drag,
  fadeDrag,
  toolMode,
  mediaOrigin,
  curveClip,
  curveRowKey,
  curveProp,
  curveSelectedFrame,
  onSelectCurveFrame,
  onToggleCurveForClip,
  onSeek,
  onEndScrub,
  onEdit,
  onLaneClick,
  onAssetDropAt,
  onClipDragStart,
  onClipFadeDragStart,
  onClipContextMenu,
  onClipRazorHover,
  onClipDoubleClick,
  onClipSelect,
  onApplyTransition,
  onKeyframeDragStart,
}: {
  rows: LaneRow[];
  mutedSet: Set<Track>;
  soloSet: Set<Track>;
  anySolo: boolean;
  assetsById: Map<string, Asset>;
  sequenceId: string;
  fps: number;
  totalFrames: number;
  contentWidth: number;
  selected: string | null;
  selectedIds: string[];
  marqueeHitIds: Set<string> | null;
  drag: TimelineDragState | null;
  fadeDrag: FadeDragState | null;
  toolMode: 'select' | 'razor';
  mediaOrigin: string;
  curveClip: Clip | null;
  curveRowKey: string | null;
  curveProp: KeyframeProperty;
  curveSelectedFrame: number | null;
  onSelectCurveFrame: (f: number | null) => void;
  onToggleCurveForClip: (clipId: string) => void;
  onSeek: (frame: number, options?: { scrubbing?: boolean }) => void;
  onEndScrub?: (frame: number) => void;
  onEdit: (name: string, ops: EditOperation[]) => void;
  onLaneClick: (e: React.MouseEvent<HTMLDivElement>) => void;
  onAssetDropAt: (payload: string, target: HTMLDivElement, clientX: number, trackDef: TimelineTrackDef) => void;
  onClipDragStart: (e: React.PointerEvent<HTMLElement>, clip: Clip, mode: 'move' | 'in' | 'out') => void;
  onClipFadeDragStart: (e: React.PointerEvent<HTMLElement>, clip: Clip, edge: 'in' | 'out') => void;
  onClipContextMenu: (e: React.MouseEvent<HTMLDivElement>, clip: Clip) => void;
  onClipRazorHover: (e: React.PointerEvent<HTMLDivElement>, clip: Clip) => void;
  onClipDoubleClick: (start: number) => void;
  onClipSelect: (id: string | null, additive?: boolean) => void;
  onApplyTransition: (clip: Clip, trType: TransitionType) => void;
  onKeyframeDragStart: (e: React.PointerEvent<HTMLButtonElement>, clip: Clip, kfFrame: number) => void;
}) {
  const selectedSet = useMemo(() => {
    const s = new Set(selectedIds);
    if (selected) s.add(selected);
    return s;
  }, [selectedIds, selected]);

  const multiDragSet = useMemo(
    () => (drag?.multiIds?.length ? new Set(drag.multiIds) : null),
    [drag?.multiIds],
  );

  return (
    <>
      {rows.map((track) => {
        const def = track.trackDef;
        const isMuted =
          Boolean(def.muted) ||
          mutedSet.has(track.id) ||
          (anySolo && !def.solo && !soloSet.has(track.id));
        const isDropTarget = drag?.targetTrackId === def.id && track.index === 0;
        return (
          <React.Fragment key={track.key}>
            <div
              className={`lane ${track.id} ${isMuted ? 'lane-muted' : ''} ${isDropTarget ? 'drop-target-track' : ''}`}
              data-track-id={def.id}
              data-track-kind={def.kind}
              onClick={onLaneClick}
              onDragOver={(e) => {
                if (e.dataTransfer.types.includes('application/cocraft-asset')) e.preventDefault();
              }}
              onDrop={(e) => {
                const id = e.dataTransfer.getData('application/cocraft-asset');
                if (id) {
                  e.preventDefault();
                  e.stopPropagation();
                  onAssetDropAt(id, e.currentTarget, e.clientX, def);
                }
              }}
            >
              {track.clips.map((c) => {
                const isPrimaryDragged = drag?.id === c.id;
                const isMultiCompanionDragged = Boolean(!isPrimaryDragged && multiDragSet?.has(c.id));
                const clip = isPrimaryDragged
                  ? {
                      ...c,
                      start: drag!.start,
                      duration: drag!.duration,
                      sourceIn: drag!.sourceIn,
                    }
                  : isMultiCompanionDragged
                    ? {
                        ...c,
                        start: Math.max(0, c.start + (drag?.deltaFrames || 0)),
                      }
                    : c;

                const asset = c.assetId ? assetsById.get(c.assetId) : undefined;
                const clipPxWidth = (clip.duration / totalFrames) * contentWidth;
                const waveBars = Math.max(24, Math.min(120, Math.round(clipPxWidth / 4)));
                const showWave = c.props.freezeFrame === undefined && (c.kind === 'audio' || c.kind === 'video') && !!asset?.waveform?.length;
                const trMeta = c.transitionIn
                  ? BUILT_IN_TRANSITIONS.find((x) => x.id === c.transitionIn?.type)
                  : undefined;
                const isMarqueeHit = Boolean(marqueeHitIds?.has(c.id));
                const isSelected = selectedSet.has(c.id) || isMarqueeHit;
                const isPrimarySelected = selected === c.id;
                const kfFrames = c.keyframes ? listAllKeyframeFrames(c) : [];
                const isCurveOpen = curveClip?.id === c.id;

                const isAudioCapable = c.kind === 'audio' || (c.kind === 'video' && asset?.hasAudio !== false);
                const fades = clipFades(c, fps);
                const changingIn = fadeDrag?.clipId === c.id && fadeDrag.edge === 'in';
                const changingOut = fadeDrag?.clipId === c.id && fadeDrag.edge === 'out';
                const fadeInSec = changingIn ? fadeDrag.seconds : fades.fadeIn;
                const fadeOutSec = changingOut ? fadeDrag.seconds : fades.fadeOut;
                const inDepth = changingIn ? 100 : (100 * fadeInSec) / (fadeInSec + fades.fadeInOffset || 1);
                const outDepth = changingOut
                  ? 100
                  : (100 * fadeOutSec) / (fadeOutSec + fades.fadeOutOffset || 1);
                const clipSec = Math.max(0.01, clip.duration / Math.max(1, fps));
                const fadeInPct = Math.max(0, Math.min(95, (fadeInSec / clipSec) * 100));
                const fadeOutPct = Math.max(0, Math.min(95, (fadeOutSec / clipSec) * 100));
                const showFadeCurve = isAudioCapable && (fadeInSec > 0.005 || fadeOutSec > 0.005);
                const showFadeHandles =
                  isAudioCapable && isSelected && !c.locked && toolMode === 'select' && clipPxWidth > 36;

                const playbackRate = Number(c.props.playbackRate ?? 1);
                const showSpeedBadge =
                  Number.isFinite(playbackRate) && Math.abs(playbackRate - 1) > 0.01 && clipPxWidth > 42;
                const showFreezeBadge = c.props.freezeFrame !== undefined && clipPxWidth > 42;
                const isFadeDraggingThis = fadeDrag?.clipId === c.id;

                return (
                  <div
                    key={c.id}
                    data-clip-id={c.id}
                    role="button"
                    tabIndex={0}
                    aria-label={`片段 ${c.name}`}
                    aria-pressed={isSelected}
                    className={`timeline-clip ${c.kind} ${isSelected ? 'selected' : ''} ${c.locked ? 'locked' : ''} ${asset?.offline ? 'offline' : ''} ${isPrimaryDragged || isMultiCompanionDragged ? 'dragging' : ''}`}
                    style={{
                      left: `${(clip.start / totalFrames) * 100}%`,
                      width: `${(clip.duration / totalFrames) * 100}%`,
                    }}
                    onPointerDown={(e) => onClipDragStart(e, c, 'move')}
                    onPointerMove={(e) => {
                      if (toolMode === 'razor') onClipRazorHover(e, c);
                    }}
                    onContextMenu={(e) => onClipContextMenu(e, c)}
                    onDoubleClick={() => onClipDoubleClick(c.start)}
                    onDragOver={(e) => {
                      if (
                        e.dataTransfer.types.includes('application/cocraft-transition') &&
                        c.kind !== 'audio' &&
                        !c.locked
                      ) {
                        e.preventDefault();
                        e.stopPropagation();
                      }
                    }}
                    onDrop={(e) => {
                      const trType = e.dataTransfer.getData('application/cocraft-transition') as TransitionType;
                      if (trType && c.kind !== 'audio' && !c.locked) {
                        e.preventDefault();
                        e.stopPropagation();
                        onApplyTransition(c, trType);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') onClipSelect(c.id, e.shiftKey || e.metaKey || e.ctrlKey);
                    }}
                    title={`${c.name} · ${timecodeFrames(c.start, fps)} — ${timecodeFrames(c.start + c.duration, fps)}${asset?.offline ? ' (素材离线)' : ''}`}
                  >
                    {asset?.thumbnail && !asset.offline && (
                      <div
                        className="clip-thumbnails"
                        style={{ backgroundImage: `url("${mediaUrl(mediaOrigin, asset.id, true)}")` }}
                      />
                    )}
                    {c.transitionIn && (
                      <span
                        className="clip-transition-badge"
                        title={`入场转场：${trMeta?.name || c.transitionIn.type} (${(c.transitionIn.durationFrames / fps).toFixed(1)}s)`}
                      >
                        <Sparkles size={9} />
                        {clipPxWidth > 76 && <span>{trMeta?.name || c.transitionIn.type}</span>}
                      </span>
                    )}
                    <div className="clip-label">
                      {asset?.offline ? (
                        <AlertTriangle size={11} />
                      ) : c.locked ? (
                        <Lock size={10} />
                      ) : c.kind === 'code' ? (
                        <span className="mono">{'{}'}</span>
                      ) : null}
                      {c.muted && <VolumeX size={10} aria-label="片段已静音" />}
                      <span>{c.name}</span>
                      {showFreezeBadge && (
                        <em className="clip-meta-pill freeze" title="定格帧片段">
                          定格
                        </em>
                      )}
                      {showSpeedBadge && (
                        <em className="clip-meta-pill speed" title={`播放速度 ${formatRateBadge(playbackRate)}`}>
                          {formatRateBadge(playbackRate)}
                        </em>
                      )}
                      {(kfFrames.length > 0 || isPrimarySelected) && clipPxWidth > 54 && (
                        <button
                          type="button"
                          className={`clip-curve-toggle ${isCurveOpen ? 'active' : ''}`}
                          aria-label={`${isCurveOpen ? '收起' : '展开'}「${c.name}」关键帧曲线`}
                          title={isCurveOpen ? '收起关键帧曲线抽屉' : '在下方展开关键帧曲线与贝塞尔手柄'}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleCurveForClip(c.id);
                          }}
                        >
                          <Diamond size={8} />
                        </button>
                      )}
                      {c.track === 'audio' && clipPxWidth > 68 && (
                        <em
                          className={`clip-attach-pill ${c.audioAttachMode === 'shot' ? 'shot' : 'timeline'}`}
                          title={
                            c.audioAttachMode === 'shot'
                              ? '随镜移动：分镜换序时跟随所属镜头一起移动'
                              : '固定时间线：分镜换序时保持在原时间位置'
                          }
                        >
                          {c.audioAttachMode === 'shot' ? '随镜' : '固定'}
                        </em>
                      )}
                    </div>
                    {showWave && (
                      <WaveformSvg
                        waveform={asset!.waveform!}
                        sourceIn={clip.sourceIn}
                        clipDuration={clip.duration * getEffectivePlaybackRate(clip)}
                        assetDurationFrames={(asset!.duration || 1) * fps}
                        volume={c.muted ? 0 : Number(clip.props.volume ?? 1)}
                        bars={waveBars}
                        isVideo={c.kind === 'video'}
                      />
                    )}
                    {showFadeCurve && (
                      <svg
                        className="clip-fade-curve"
                        viewBox="0 0 100 100"
                        preserveAspectRatio="none"
                        aria-hidden="true"
                      >
                        {fadeInPct > 0.1 && (
                          <>
                            <polygon
                              points={`0,0 ${fadeInPct.toFixed(2)},0 0,${inDepth}`}
                              fill="rgba(0, 0, 0, 0.38)"
                            />
                            <line
                              x1="0"
                              y1={inDepth}
                              x2={fadeInPct.toFixed(2)}
                              y2="0"
                              stroke="rgba(255, 255, 255, 0.65)"
                              strokeWidth="1.4"
                              vectorEffect="non-scaling-stroke"
                            />
                          </>
                        )}
                        {fadeOutPct > 0.1 && (
                          <>
                            <polygon
                              points={`${(100 - fadeOutPct).toFixed(2)},0 100,0 100,${outDepth}`}
                              fill="rgba(0, 0, 0, 0.38)"
                            />
                            <line
                              x1={(100 - fadeOutPct).toFixed(2)}
                              y1="0"
                              x2="100"
                              y2={outDepth}
                              stroke="rgba(255, 255, 255, 0.65)"
                              strokeWidth="1.4"
                              vectorEffect="non-scaling-stroke"
                            />
                          </>
                        )}
                      </svg>
                    )}
                    {showFadeHandles && (
                      <>
                        <div
                          className="clip-fade-handle in"
                          style={{ left: `calc(${fadeInPct.toFixed(2)}% + 4px)` }}
                          title={`音频淡入：${fadeInSec.toFixed(2)}s（左右拖拽调整）`}
                          onPointerDown={(e) => onClipFadeDragStart(e, c, 'in')}
                        />
                        <div
                          className="clip-fade-handle out"
                          style={{ right: `calc(${fadeOutPct.toFixed(2)}% + 4px)` }}
                          title={`音频淡出：${fadeOutSec.toFixed(2)}s（左右拖拽调整）`}
                          onPointerDown={(e) => onClipFadeDragStart(e, c, 'out')}
                        />
                      </>
                    )}
                    {isPrimaryDragged && (
                      <div className="clip-drag-hud">
                        {drag!.mode === 'slip' ? (
                          <>滑移源入点 · {timecodeFrames(clip.sourceIn, fps)}</>
                        ) : (
                          <>
                            {drag!.multiIds && drag!.multiIds.length > 1
                              ? `联动 ${drag!.multiIds.length} 段 · `
                              : ''}
                            {timecodeFrames(clip.start, fps)} · {(clip.duration / fps).toFixed(2)}s
                            {clip.kind !== 'title' && clip.kind !== 'caption' && clip.kind !== 'image'
                              ? ` · 源 ${timecodeFrames(clip.sourceIn, fps)}`
                              : ''}
                          </>
                        )}
                      </div>
                    )}
                    {isFadeDraggingThis && (
                      <div className="clip-drag-hud">
                        {fadeDrag!.edge === 'in' ? '淡入' : '淡出'} {fadeDrag!.seconds.toFixed(2)}s
                      </div>
                    )}
                    {isPrimarySelected && !c.locked && toolMode === 'select' && (
                      <>
                        <div className="trim-handle left" onPointerDown={(e) => onClipDragStart(e, c, 'in')} />
                        <div className="trim-handle right" onPointerDown={(e) => onClipDragStart(e, c, 'out')} />
                      </>
                    )}
                    {kfFrames.length > 0 && (
                      <div className="clip-kf-bar" aria-label={`${c.name} 关键帧`}>
                        {kfFrames.map((kf) => (
                          <button
                            key={kf}
                            type="button"
                            className="clip-kf-diamond"
                            style={{ left: `${(Math.min(c.duration, kf) / Math.max(1, c.duration)) * 100}%` }}
                            title={`关键帧 F${kf} (${timecodeFrames(c.start + kf, fps)}) · 点击跳转，拖拽调整时机`}
                            aria-label={`关键帧 F${kf}`}
                            onPointerDown={(e) => onKeyframeDragStart(e, c, kf)}
                            onClick={(e) => e.stopPropagation()}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
              {!track.clips.length && (
                <div className="lane-empty">
                  {track.id === 'visual'
                    ? '拖入素材，开始剪辑'
                    : track.id === 'caption'
                      ? '字幕会出现在这里'
                      : ''}
                </div>
              )}
            </div>
            {curveClip && curveRowKey === track.key && (
              <TimelineCurveLane
                clip={curveClip}
                sequenceId={sequenceId}
                prop={curveProp}
                totalFrames={totalFrames}
                selectedFrame={curveSelectedFrame}
                onSelectFrame={onSelectCurveFrame}
                onSeek={onSeek}
                onEndScrub={onEndScrub}
                onEdit={onEdit}
              />
            )}
          </React.Fragment>
        );
      })}
    </>
  );
});

export const Timeline = React.memo(function Timeline({
  project,
  sequence,
  playheadClock,
  frame = 0,
  selected,
  selectedIds = [],
  onSelect,
  onSelectMany,
  onSeek,
  onEndScrub,
  onEdit,
  onAssetDrop,
  mediaOrigin,
  zoom,
  onZoomChange,
  snap,
  toolMode = 'select',
  curveClipId,
  onToggleCurveClip,
  onRequestFreezeFrame,
  onCopyAttributes,
  onPasteAttributes,
  hasCopiedAttributes,
  onDetachAudio,
  onSaveAsAsset,
  onAddMarkerAt,
  onEditMarker,
  onDeleteMarker,
  autoRipple = false,
}: TimelineProps) {
  const cleanup = useRef<(() => void) | null>(null);
  const overflowRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const playheadElRef = useRef<HTMLDivElement>(null);
  const suppressBlankClickRef = useRef(false);
  const frameRef = useRef(playheadClock ? playheadClock.get() : frame);
  if (!playheadClock) frameRef.current = frame;

  const [viewportWidth, setViewportWidth] = useState(960);
  const [razorPreview, setRazorPreview] = useState<{ frame: number; clipId: string } | null>(null);
  const [localCurveClipId, setLocalCurveClipId] = useState<string | null>(null);
  const [curveProp, setCurveProp] = useState<KeyframeProperty>('opacity');
  const [curveSelectedFrame, setCurveSelectedFrame] = useState<number | null>(null);
  const [drag, setDrag] = useState<TimelineDragState | null>(null);
  const [fadeDrag, setFadeDrag] = useState<FadeDragState | null>(null);
  const [marquee, setMarquee] = useState<MarqueeRect | null>(null);
  const [marqueeHitIds, setMarqueeHitIds] = useState<Set<string> | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [localCopiedAttrs, setLocalCopiedAttrs] = useState<CopiedClipAttributes | null>(null);

  const activeCurveClipId = curveClipId !== undefined ? curveClipId : localCurveClipId;
  const setActiveCurveClipId = useCallback(
    (next: string | null) => {
      if (onToggleCurveClip) onToggleCurveClip(next);
      else setLocalCurveClipId(next);
    },
    [onToggleCurveClip],
  );

  const curveClip = useMemo(
    () => (activeCurveClipId ? sequence.clips.find((c) => c.id === activeCurveClipId) || null : null),
    [activeCurveClipId, sequence.clips],
  );

  useEffect(() => {
    if (!curveClip) return;
    setCurveProp(defaultCurvePropertyForClip(curveClip));
    setCurveSelectedFrame(null);
  }, [curveClip?.id]);

  useEffect(() => {
    if (!contextMenu) return;
    const onDown = (e: MouseEvent) => {
      if (!(e.target as HTMLElement)?.closest('.tl-context-menu')) setContextMenu(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenu(null);
    };
    const close = () => setContextMenu(null);
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', close);
    };
  }, [contextMenu]);

  const handleToggleCurveForClip = useCallback(
    (clipId: string) => {
      onSelect(clipId, false);
      setActiveCurveClipId(activeCurveClipId === clipId ? null : clipId);
    },
    [activeCurveClipId, onSelect, setActiveCurveClipId],
  );

  useEffect(() => {
    const el = overflowRef.current;
    if (!el) return;
    const update = () => setViewportWidth(Math.max(320, el.clientWidth));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      ro.disconnect();
      cleanup.current?.();
    };
  }, []);

  const allTracks = useMemo(() => resolveSequenceTracks(sequence), [sequence.tracks, sequence.clips]);
  const mutedSet = useMemo(() => new Set(sequence.mutedTracks || []), [sequence.mutedTracks]);
  const soloSet = useMemo(() => new Set(sequence.soloTracks || []), [sequence.soloTracks]);
  const anySolo = useMemo(
    () => soloSet.size > 0 || allTracks.some((t) => Boolean(t.solo)),
    [soloSet, allTracks],
  );
  const assetsById = useMemo(() => new Map(project.assets.map((a) => [a.id, a])), [project.assets]);
  const markers = useMemo(() => sequence.markers || [], [sequence.markers]);

  const activeSelectionIds = useMemo(() => {
    const set = new Set(selectedIds);
    if (selected) set.add(selected);
    return [...set];
  }, [selectedIds, selected]);

  const rows: LaneRow[] = useMemo(() => {
    return allTracks.flatMap((trackDef) => {
      const lanes: Clip[][] = [[]];
      const clips = sequence.clips
        .filter((c) => findTrackForClip(c, allTracks)?.id === trackDef.id)
        .sort((a, b) => a.start - b.start);
      for (const clip of clips) {
        let lane = lanes.find(
          (l) => !l.length || l[l.length - 1].start + l[l.length - 1].duration <= clip.start,
        );
        if (!lane) {
          lane = [];
          lanes.push(lane);
        }
        lane.push(clip);
      }
      const code = formatTrackCode(trackDef, allTracks);
      const icon = iconForTrack(trackDef.kind);
      return lanes.map((laneClips, index) => ({
        id: trackDef.kind,
        trackId: trackDef.id,
        trackDef,
        code,
        label: trackDef.name,
        icon,
        clips: laneClips,
        index,
        key: `${trackDef.id}-${index}`,
      }));
    });
  }, [allTracks, sequence.clips]);

  const curveRowKey = useMemo(() => {
    if (!curveClip) return null;
    const found = rows.find((r) => r.clips.some((c) => c.id === curveClip.id));
    return found?.key || null;
  }, [curveClip, rows]);

  const duration = useMemo(() => durationOf(sequence), [sequence]);
  const totalFrames = Math.max(duration + sequence.fps * 2, sequence.fps * 12);
  const totalSeconds = totalFrames / sequence.fps;

  const fitPxPerSec = viewportWidth / totalSeconds;
  const pxPerSec = Math.max(4, Math.min(480, fitPxPerSec * (zoom / 100)));
  const contentWidth = Math.max(viewportWidth, Math.round(totalSeconds * pxPerSec));

  const scaleRef = useRef({ totalFrames, contentWidth });
  scaleRef.current = { totalFrames, contentWidth };

  useLayoutEffect(() => {
    const updatePlayhead = (f: number) => {
      frameRef.current = f;
      if (playheadElRef.current) {
        const { totalFrames: tf, contentWidth: cw } = scaleRef.current;
        playheadElRef.current.style.transform = `translate3d(${((f / Math.max(1, tf)) * cw).toFixed(2)}px, 0, 0)`;
      }
    };
    updatePlayhead(playheadClock ? playheadClock.get() : frame);
    if (!playheadClock) return;
    return playheadClock.subscribe(updatePlayhead);
  }, [playheadClock, totalFrames, contentWidth, frame]);

  const prevPxPerSecRef = useRef(pxPerSec);
  const lastSeqIdRef = useRef(sequence.id);
  const lastScrollLeftRef = useRef(0);

  useLayoutEffect(() => {
    const el = overflowRef.current;
    if (lastSeqIdRef.current !== sequence.id) {
      lastSeqIdRef.current = sequence.id;
      prevPxPerSecRef.current = pxPerSec;
      return;
    }
    const prevPx = prevPxPerSecRef.current;
    prevPxPerSecRef.current = pxPerSec;
    if (!el || Math.abs(pxPerSec - prevPx) < 0.001) return;
    const playheadSec = frameRef.current / sequence.fps;
    const oldX = playheadSec * prevPx;
    const oldScroll = lastScrollLeftRef.current;
    const screenOffset = oldX - oldScroll;
    const targetOffset =
      screenOffset >= 0 && screenOffset <= el.clientWidth ? screenOffset : el.clientWidth * 0.35;
    const nextScroll = Math.max(0, Math.round(playheadSec * pxPerSec - targetOffset));
    el.scrollLeft = nextScroll;
    lastScrollLeftRef.current = nextScroll;
  }, [pxPerSec, sequence.id]);

  const at = useCallback(
    (e: { clientX: number }, target: HTMLElement) => {
      const rect = target.getBoundingClientRect();
      return Math.max(
        0,
        Math.min(totalFrames - 1, Math.round(((e.clientX - rect.left) / Math.max(1, rect.width)) * totalFrames)),
      );
    },
    [totalFrames],
  );

  // Dynamic Multi-Track Mutations
  const handleAddTrack = useCallback(
    (group: 'video' | 'caption' | 'audio') => {
      const nextDef = createNewTrackDef(allTracks, group);
      const nextTracks = [...allTracks, nextDef];
      onEdit(`新增轨道「${nextDef.name}」`, [
        { type: 'updateSequence', sequenceId: sequence.id, changes: { tracks: nextTracks } },
      ]);
    },
    [allTracks, sequence.id, onEdit],
  );

  const handleRenameTrack = useCallback(
    (trackId: string, nextName: string) => {
      const nextTracks = allTracks.map((t) => (t.id === trackId ? { ...t, name: nextName } : t));
      onEdit(`重命名轨道为「${nextName}」`, [
        { type: 'updateSequence', sequenceId: sequence.id, changes: { tracks: nextTracks } },
      ]);
    },
    [allTracks, sequence.id, onEdit],
  );

  const handleDeleteTrack = useCallback(
    (trackId: string) => {
      const target = allTracks.find((t) => t.id === trackId);
      if (!target) return;
      const trackClips = sequence.clips.filter((c) => findTrackForClip(c, allTracks)?.id === trackId);
      if (trackClips.some((c) => c.locked)) return;
      const remaining = allTracks.filter((t) => t.id !== trackId);
      if (!remaining.some((t) => t.kind === 'visual')) return;
      const ops: EditOperation[] = [
        ...trackClips.map((c) => ({ type: 'deleteClip' as const, sequenceId: sequence.id, clipId: c.id })),
        { type: 'updateSequence', sequenceId: sequence.id, changes: { tracks: remaining } },
      ];
      onEdit(`删除轨道「${target.name}」`, ops);
    },
    [allTracks, sequence.clips, sequence.id, onEdit],
  );

  const toggleTrackMuteOrVis = useCallback(
    (trackDef: TimelineTrackDef) => {
      const wasMuted = Boolean(trackDef.muted) || mutedSet.has(trackDef.kind);
      const nextMuted = !wasMuted;
      const nextTracks = allTracks.map((t) => (t.id === trackDef.id ? { ...t, muted: nextMuted } : t));
      const nextLegacyMuted = (sequence.mutedTracks || []).filter((k) => k !== trackDef.kind);
      const label =
        trackDef.kind === 'audio'
          ? nextMuted
            ? `静音「${trackDef.name}」轨`
            : `取消静音「${trackDef.name}」轨`
          : nextMuted
            ? `隐藏「${trackDef.name}」轨画面`
            : `显示「${trackDef.name}」轨画面`;
      onEdit(label, [
        {
          type: 'updateSequence',
          sequenceId: sequence.id,
          changes: { tracks: nextTracks, mutedTracks: nextLegacyMuted },
        },
      ]);
    },
    [allTracks, mutedSet, sequence.mutedTracks, sequence.id, onEdit],
  );

  const toggleVideoAudioMute = useCallback(() => {
    const nextMuted = !sequence.mutedVideoAudio;
    onEdit(nextMuted ? '静音视频原声' : '恢复视频原声', [
      { type: 'updateSequence', sequenceId: sequence.id, changes: { mutedVideoAudio: nextMuted } },
    ]);
  }, [sequence.mutedVideoAudio, sequence.id, onEdit]);

  const toggleTrackSolo = useCallback(
    (trackDef: TimelineTrackDef) => {
      const wasSolo = Boolean(trackDef.solo) || soloSet.has(trackDef.kind);
      const nextSolo = !wasSolo;
      const nextTracks = allTracks.map((t) => (t.id === trackDef.id ? { ...t, solo: nextSolo } : t));
      const nextLegacySolo = (sequence.soloTracks || []).filter((k) => k !== trackDef.kind);
      onEdit(nextSolo ? `开启「${trackDef.name}」轨独奏` : `取消「${trackDef.name}」轨独奏`, [
        {
          type: 'updateSequence',
          sequenceId: sequence.id,
          changes: { tracks: nextTracks, soloTracks: nextLegacySolo },
        },
      ]);
    },
    [allTracks, soloSet, sequence.soloTracks, sequence.id, onEdit],
  );

  const handleKeyframeDragStart = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>, clip: Clip, kfFrame: number) => {
      e.stopPropagation();
      onSelect(clip.id);
      onSeek(clip.start + kfFrame);
      if (clip.locked) return;
      const sx = e.clientX;
      const startFrame = kfFrame;
      let targetFrame = kfFrame;
      cleanup.current?.();
      cleanup.current = pointerDrag(
        e,
        (mx) => {
          const { totalFrames: tf, contentWidth: cw } = scaleRef.current;
          const deltaFrames = Math.round(((mx - sx) / Math.max(1, cw)) * tf);
          targetFrame = Math.max(0, Math.min(Math.max(0, clip.duration - 1), startFrame + deltaFrames));
          onSeek(clip.start + targetFrame, { scrubbing: true });
        },
        () => {
          cleanup.current = null;
          onEndScrub?.(clip.start + targetFrame);
          if (targetFrame !== startFrame) {
            const nextKf = moveClipKeyframeFrame(
              clip.keyframes,
              startFrame,
              targetFrame,
              Math.max(0, clip.duration - 1),
            );
            onEdit(`移动「${clip.name}」关键帧至 F${targetFrame}`, [
              {
                type: 'updateClip',
                sequenceId: sequence.id,
                clipId: clip.id,
                changes: { keyframes: nextKf },
              },
            ]);
          }
        },
        'ew-resize',
      );
    },
    [sequence.id, onSelect, onSeek, onEndScrub, onEdit],
  );

  const toggleTrackLock = useCallback(
    (trackDef: TimelineTrackDef) => {
      const list = sequence.clips.filter((c) => findTrackForClip(c, allTracks)?.id === trackDef.id);
      if (!list.length) return;
      const allLocked = list.every((c) => c.locked);
      onEdit(
        allLocked ? `解锁「${trackDef.name}」轨` : `锁定「${trackDef.name}」轨`,
        list.map((c) => ({
          type: 'updateClip',
          sequenceId: sequence.id,
          clipId: c.id,
          changes: { locked: !allLocked },
        })),
      );
    },
    [allTracks, sequence.clips, sequence.id, onEdit],
  );

  const applyTransitionToClip = useCallback(
    (clip: Clip, trId: TransitionType) => {
      if (clip.locked || clip.kind === 'audio') return;
      const meta = BUILT_IN_TRANSITIONS.find((t) => t.id === trId);
      const durationFrames = Math.max(
        3,
        Math.min(clip.duration, Math.round((meta?.defaultSeconds || 0.6) * sequence.fps)),
      );
      onEdit(`添加转场「${meta?.name || trId}」`, [
        {
          type: 'updateClip',
          sequenceId: sequence.id,
          clipId: clip.id,
          changes: { transitionIn: { type: trId, durationFrames } },
        },
      ]);
      onSelect(clip.id);
    },
    [sequence.fps, sequence.id, onEdit, onSelect],
  );

  // Direct fade-in / fade-out corner handle drag on audio & video clips
  const handleClipFadeDragStart = useCallback(
    (e: React.PointerEvent<HTMLElement>, clip: Clip, edge: 'in' | 'out') => {
      if (e.button !== 0 || clip.locked) return;
      e.stopPropagation();
      const clipEl = e.currentTarget.closest('.timeline-clip') as HTMLElement | null;
      if (!clipEl) return;
      const rect = clipEl.getBoundingClientRect();
      const clipSec = Math.max(0.05, clip.duration / Math.max(1, sequence.fps));
      const otherSec = Math.max(0, Number(edge === 'in' ? clip.props.fadeOut ?? 0 : clip.props.fadeIn ?? 0));
      const maxEdgeSec = Math.max(0, clipSec - otherSec);
      const origSec = Math.max(0, Number(edge === 'in' ? clip.props.fadeIn ?? 0 : clip.props.fadeOut ?? 0));
      let nextSec = origSec;

      cleanup.current?.();
      cleanup.current = pointerDrag(
        e,
        (cx) => {
          const frac =
            edge === 'in'
              ? (cx - rect.left) / Math.max(1, rect.width)
              : (rect.right - cx) / Math.max(1, rect.width);
          const raw = Math.max(0, Math.min(maxEdgeSec, frac * clipSec));
          nextSec = Math.round(raw * 20) / 20;
          setFadeDrag({ clipId: clip.id, edge, seconds: nextSec });
        },
        () => {
          cleanup.current = null;
          setFadeDrag(null);
          if (Math.abs(nextSec - origSec) >= 0.01) {
            onEdit(
              edge === 'in'
                ? `调整「${clip.name}」淡入 ${nextSec.toFixed(2)}s`
                : `调整「${clip.name}」淡出 ${nextSec.toFixed(2)}s`,
              [
                {
                  type: 'updateClip',
                  sequenceId: sequence.id,
                  clipId: clip.id,
                  changes: { props: edge === 'in' ? { fadeIn: nextSec } : { fadeOut: nextSec } },
                },
              ],
            );
          }
        },
        'ew-resize',
      );
    },
    [sequence.fps, sequence.id, onEdit],
  );

  // Clip move, multi-clip sync move, trim in/out, and Alt+drag Slip trim
  const begin = useCallback(
    (e: React.PointerEvent<HTMLElement>, clip: Clip, mode: 'move' | 'in' | 'out') => {
      if (e.button !== 0) return;
      e.stopPropagation();
      setContextMenu(null);

      const lane = e.currentTarget.parentElement?.classList.contains('lane')
        ? e.currentTarget.parentElement
        : (e.currentTarget.closest('.lane') as HTMLElement);

      if (toolMode === 'razor' && mode === 'move') {
        onSelect(clip.id, false);
        if (clip.locked || !lane) return;
        const splitFrame = at(e, lane);
        if (splitFrame > clip.start && splitFrame < clip.start + clip.duration) {
          onEdit('刀片分割片段', splitOperations(sequence, clip, splitFrame));
          setRazorPreview(null);
        }
        return;
      }

      if ((e.shiftKey || e.metaKey || e.ctrlKey) && mode === 'move') {
        onSelect(clip.id, true);
        return;
      }

      const isSlip =
        mode === 'move' &&
        e.altKey &&
        (clip.kind === 'video' || clip.kind === 'audio') &&
        Boolean(clip.assetId) &&
        clip.props.freezeFrame === undefined;

      const isMultiMove =
        mode === 'move' &&
        !isSlip &&
        activeSelectionIds.length > 1 &&
        activeSelectionIds.includes(clip.id);

      if (!isMultiMove) {
        onSelect(clip.id, false);
      }

      if (clip.locked || !lane) return;

      const movingMultiClips = isMultiMove
        ? sequence.clips.filter((c) => activeSelectionIds.includes(c.id) && !c.locked)
        : [];
      const movingIdSet = new Set(isMultiMove ? movingMultiClips.map((c) => c.id) : [clip.id]);
      const minMultiDelta = isMultiMove
        ? -Math.min(...movingMultiClips.map((c) => c.start))
        : -clip.start;

      const width = Math.max(1, lane.getBoundingClientRect().width);
      const origin = e.clientX;
      const origTrackDef = findTrackForClip(clip, allTracks);
      const effectiveMode: 'move' | 'in' | 'out' | 'slip' = isSlip ? 'slip' : mode;

      let current: TimelineDragState = {
        id: clip.id,
        mode: effectiveMode,
        start: clip.start,
        duration: clip.duration,
        sourceIn: clip.sourceIn,
        deltaFrames: 0,
        multiIds: isMultiMove ? [...movingIdSet] : undefined,
        snapFrame: undefined,
        targetTrackId: origTrackDef?.id,
      };

      const points = [
        0,
        frameRef.current,
        ...sequence.clips
          .filter((c) => !movingIdSet.has(c.id))
          .flatMap((c) => [c.start, c.start + c.duration]),
        ...(sequence.markers || []).map((m) => m.frame),
        ...(sequence.inFrame != null ? [sequence.inFrame] : []),
        ...(sequence.outFrame != null ? [sequence.outFrame] : []),
      ];
      const snapToleranceFrames = Math.max(1, Math.round((totalFrames / width) * 8));
      const findSnap = (candidate: number) => {
        if (!snap) return undefined;
        let best: number | undefined;
        let bestDist = snapToleranceFrames + 1;
        for (const p of points) {
          const d = Math.abs(p - candidate);
          if (d <= snapToleranceFrames && d < bestDist) {
            best = p;
            bestDist = d;
          }
        }
        return best;
      };

      const asset = assetsById.get(clip.assetId || '');
      const rate = getEffectivePlaybackRate(clip);
      const max = asset && asset.kind !== 'image' ? Math.floor(asset.duration * sequence.fps) : Infinity;

      const detectHoveredTrackId = (clientY: number): string | undefined => {
        if (effectiveMode !== 'move' || !overflowRef.current) return origTrackDef?.id;
        const laneEls = overflowRef.current.querySelectorAll<HTMLElement>('.lane[data-track-id]');
        for (const el of laneEls) {
          const r = el.getBoundingClientRect();
          if (clientY >= r.top && clientY <= r.bottom) {
            const tid = el.dataset.trackId;
            const def = allTracks.find((t) => t.id === tid);
            if (def && isTrackCompatibleWithClip(def, clip.kind)) {
              return def.id;
            }
            break;
          }
        }
        return origTrackDef?.id;
      };

      let hasDragged = false;

      const move = (clientX: number, clientY: number) => {
        if (Math.abs(clientX - origin) > 2) hasDragged = true;
        const delta = Math.round(((clientX - origin) / width) * totalFrames);
        let start = clip.start;
        let dur = clip.duration;
        let sourceIn = clip.sourceIn;
        let appliedDelta = 0;
        let snapFrame: number | undefined;

        if (effectiveMode === 'slip') {
          const maxSourceIn = Number.isFinite(max)
            ? Math.max(0, max - clip.duration * rate)
            : Infinity;
          sourceIn = Math.max(0, Math.min(maxSourceIn, sourceAt(clip, -delta)));
        } else if (effectiveMode === 'move') {
          const clampedDelta = Math.max(minMultiDelta, delta);
          start = Math.max(0, clip.start + clampedDelta);
          const snapStart = findSnap(start);
          const snapEnd = findSnap(start + dur);
          if (snapStart !== undefined && snapStart - clip.start >= minMultiDelta) {
            start = snapStart;
            snapFrame = snapStart;
          } else if (snapEnd !== undefined && snapEnd - dur - clip.start >= minMultiDelta) {
            start = snapEnd - dur;
            snapFrame = snapEnd;
          }
          appliedDelta = start - clip.start;
        } else if (effectiveMode === 'in') {
          const minDelta =
            clip.kind === 'image' || !clip.assetId || clip.props.freezeFrame !== undefined
              ? -clip.start
              : -Math.min(clip.start, Math.floor(clip.sourceIn / rate));
          const d = Math.max(minDelta, Math.min(delta, clip.duration - 1));
          let candidateStart = clip.start + d;
          const snapped = findSnap(candidateStart);
          if (snapped !== undefined) {
            const sd = snapped - clip.start;
            if (sd >= minDelta && sd <= clip.duration - 1) {
              candidateStart = snapped;
              snapFrame = snapped;
            }
          }
          start = Math.max(0, candidateStart);
          const actualShift = start - clip.start;
          sourceIn =
            clip.kind === 'image' || !clip.assetId
              ? 0
              : clip.props.freezeFrame !== undefined
                ? clip.sourceIn
                : sourceAt(clip, actualShift);
          dur = clip.duration - actualShift;
        } else if (effectiveMode === 'out') {
          const maxDur =
            Number.isFinite(max) && clip.props.freezeFrame === undefined
              ? Math.max(1, Math.floor((max - clip.sourceIn) / rate))
              : Infinity;
          let candidateDur = Math.max(1, Math.min(clip.duration + delta, maxDur));
          const snappedEnd = findSnap(clip.start + candidateDur);
          if (snappedEnd !== undefined) {
            const sd = snappedEnd - clip.start;
            if (sd >= 1 && sd <= maxDur) {
              candidateDur = sd;
              snapFrame = snappedEnd;
            }
          }
          dur = candidateDur;
        }

        const targetTrackId = detectHoveredTrackId(clientY);
        current = {
          id: clip.id,
          mode: effectiveMode,
          start,
          duration: dur,
          sourceIn,
          deltaFrames: appliedDelta,
          multiIds: isMultiMove ? [...movingIdSet] : undefined,
          snapFrame,
          targetTrackId,
        };
        setDrag(current);
      };

      const up = () => {
        cleanup.current = null;
        setDrag(null);
        const targetDef = current.targetTrackId
          ? allTracks.find((t) => t.id === current.targetTrackId)
          : undefined;
        const trackChanged = Boolean(targetDef && origTrackDef && targetDef.id !== origTrackDef.id);

        if (effectiveMode === 'slip') {
          if (current.sourceIn !== clip.sourceIn) {
            onEdit(`滑移源入点「${clip.name}」`, [
              {
                type: 'updateClip',
                sequenceId: sequence.id,
                clipId: clip.id,
                changes: { sourceIn: current.sourceIn },
              },
            ]);
          }
          return;
        }

        if (isMultiMove) {
          if (current.deltaFrames !== 0 || trackChanged) {
            const targetTrackByClipId: Record<string, TimelineTrackDef> | undefined =
              trackChanged && targetDef ? { [clip.id]: targetDef } : undefined;
            const ops = moveSelectedClipsOperations(sequence, [...movingIdSet], current.deltaFrames, {
              targetTrackByClipId,
              autoRipple,
            });
            if (ops.length > 0) {
              onEdit(`移动 ${movingIdSet.size} 个片段`, ops);
            }
          } else if (!hasDragged) {
            if (onSelectMany) onSelectMany(activeSelectionIds, clip.id);
            else onSelect(clip.id, false);
          }
          return;
        }

        if (
          current.start !== clip.start ||
          current.duration !== clip.duration ||
          current.sourceIn !== clip.sourceIn ||
          trackChanged
        ) {
          onEdit(
            trackChanged
              ? `移动片段至「${targetDef!.name}」轨`
              : mode === 'move'
                ? '移动片段'
                : '调整入出点',
            [
              {
                type: 'updateClip',
                sequenceId: sequence.id,
                clipId: clip.id,
                changes: {
                  start: current.start,
                  duration: current.duration,
                  sourceIn: current.sourceIn,
                  ...(trackChanged && targetDef
                    ? { track: targetDef.kind, trackId: targetDef.id, layer: targetDef.layer }
                    : {}),
                },
              },
            ],
          );
        }
      };

      cleanup.current?.();
      cleanup.current = pointerDrag(
        e,
        move,
        up,
        effectiveMode === 'slip' ? 'ew-resize' : effectiveMode === 'move' ? 'grabbing' : 'ew-resize',
      );
    },
    [
      toolMode,
      activeSelectionIds,
      sequence,
      allTracks,
      totalFrames,
      snap,
      assetsById,
      autoRipple,
      at,
      onSelect,
      onSelectMany,
      onEdit,
    ],
  );

  // Marquee box selection on empty timeline space
  const handleContentPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 || toolMode !== 'select') return;
      const target = e.target as HTMLElement;
      if (
        target.closest(
          '.timeline-clip, .ruler, .timeline-curve-lane, .tl-marker, .tl-context-menu, button, input, select',
        )
      ) {
        return;
      }
      const contentEl = contentRef.current;
      if (!contentEl) return;

      const startClientX = e.clientX;
      const startClientY = e.clientY;
      let activeMarquee = false;
      let latestHits: string[] = [];

      const computeHits = (mx: number, my: number) => {
        const contentRect = contentEl.getBoundingClientRect();
        const x1 = Math.min(startClientX, mx);
        const y1 = Math.min(startClientY, my);
        const x2 = Math.max(startClientX, mx);
        const y2 = Math.max(startClientY, my);

        const rect: MarqueeRect = {
          left: Math.max(0, x1 - contentRect.left),
          top: Math.max(0, y1 - contentRect.top),
          width: Math.max(1, x2 - x1),
          height: Math.max(1, y2 - y1),
        };
        setMarquee(rect);

        const clipEls = contentEl.querySelectorAll<HTMLElement>('.timeline-clip[data-clip-id]');
        const hits: string[] = [];
        for (const el of clipEls) {
          const r = el.getBoundingClientRect();
          if (r.right >= x1 && r.left <= x2 && r.bottom >= y1 && r.top <= y2) {
            const cid = el.dataset.clipId;
            if (cid) hits.push(cid);
          }
        }
        latestHits = hits;
        setMarqueeHitIds(new Set(hits));
      };

      cleanup.current?.();
      cleanup.current = pointerDrag(
        e,
        (mx, my) => {
          if (!activeMarquee && Math.hypot(mx - startClientX, my - startClientY) > 4) {
            activeMarquee = true;
          }
          if (activeMarquee) {
            computeHits(mx, my);
          }
        },
        () => {
          cleanup.current = null;
          setMarquee(null);
          setMarqueeHitIds(null);
          if (activeMarquee) {
            suppressBlankClickRef.current = true;
            window.setTimeout(() => {
              suppressBlankClickRef.current = false;
            }, 0);
            if (onSelectMany) {
              onSelectMany(latestHits, latestHits[0] || null);
            } else {
              onSelect(latestHits[0] || null, false);
            }
          }
        },
        'crosshair',
      );
    },
    [toolMode, onSelect, onSelectMany],
  );

  // Context menus for Clips, Ruler & Markers
  const handleClipContextMenu = useCallback(
    (e: React.MouseEvent<HTMLDivElement>, clip: Clip) => {
      e.preventDefault();
      e.stopPropagation();
      if (!activeSelectionIds.includes(clip.id)) {
        onSelect(clip.id, false);
      }
      setContextMenu({ kind: 'clip', x: e.clientX, y: e.clientY, clip });
    },
    [activeSelectionIds, onSelect],
  );

  const handleRulerContextMenu = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      const targetFrame = Math.min(totalFrames - 1, at(e, e.currentTarget));
      setContextMenu({ kind: 'ruler', x: e.clientX, y: e.clientY, frame: targetFrame });
    },
    [totalFrames, at],
  );

  const handleMarkerContextMenu = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>, marker: TimelineMarker) => {
      e.preventDefault();
      e.stopPropagation();
      setContextMenu({ kind: 'ruler', x: e.clientX, y: e.clientY, frame: marker.frame, marker });
    },
    [],
  );

  const handleMarkerDoubleClick = useCallback(
    (marker: TimelineMarker) => {
      if (onEditMarker) onEditMarker(marker);
      else onSeek(marker.frame);
    },
    [onEditMarker, onSeek],
  );

  const stepSec = useMemo(
    () => TICK_STEPS.find((s) => s * pxPerSec >= (pxPerSec >= 90 ? 104 : 88)) || TICK_STEPS[TICK_STEPS.length - 1],
    [pxPerSec],
  );
  const ticks = useMemo(() => {
    const list: number[] = [];
    for (let t = 0; t <= totalSeconds + 0.001; t += stepSec) {
      list.push(Math.round(t * sequence.fps));
    }
    return list;
  }, [totalSeconds, stepSec, sequence.fps]);

  const showFramePrecision = stepSec < 2 && stepSec * pxPerSec >= 96;

  const startScrub = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      setContextMenu(null);
      const target = e.currentTarget;
      const initial = Math.min(duration - 1, at(e, target));
      onSeek(initial, { scrubbing: true });
      cleanup.current?.();
      cleanup.current = pointerDrag(
        e,
        (clientX) => onSeek(Math.min(duration - 1, at({ clientX }, target)), { scrubbing: true }),
        (clientX) => {
          cleanup.current = null;
          const finalFrame = Math.min(duration - 1, at({ clientX }, target));
          if (onEndScrub) onEndScrub(finalFrame);
          else onSeek(finalFrame, { scrubbing: false });
        },
        'crosshair',
      );
    },
    [duration, at, onSeek, onEndScrub],
  );

  const handleLaneClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (suppressBlankClickRef.current) return;
      if (e.target === e.currentTarget) {
        onSelect(null);
        const f = Math.min(duration - 1, at(e, e.currentTarget));
        onSeek(f, { scrubbing: false });
      }
    },
    [duration, at, onSelect, onSeek],
  );

  const handleAssetDropAt = useCallback(
    (id: string, target: HTMLDivElement, clientX: number, trackDef: TimelineTrackDef) => {
      onAssetDrop(id, at({ clientX }, target), {
        track: trackDef.kind,
        trackId: trackDef.id,
        layer: trackDef.layer,
      });
    },
    [at, onAssetDrop],
  );

  const handleClipRazorHover = useCallback(
    (e: React.PointerEvent<HTMLDivElement>, c: Clip) => {
      if (c.locked) return;
      const laneEl = e.currentTarget.closest('.lane') as HTMLElement | null;
      if (!laneEl) return;
      const f = at(e, laneEl);
      if (f > c.start && f < c.start + c.duration) {
        setRazorPreview({ frame: f, clipId: c.id });
      } else {
        setRazorPreview(null);
      }
    },
    [at],
  );

  const hasIO = sequence.inFrame != null || sequence.outFrame != null;
  const ioStart = Math.min(
    sequence.inFrame != null ? Math.max(0, sequence.inFrame) : 0,
    sequence.outFrame != null ? Math.min(totalFrames, sequence.outFrame) : Math.min(totalFrames, duration),
  );
  const ioEnd = Math.max(
    sequence.inFrame != null ? Math.max(0, sequence.inFrame) : 0,
    sequence.outFrame != null ? Math.min(totalFrames, sequence.outFrame) : Math.min(totalFrames, duration),
  );

  const canPasteAttrs = Boolean(hasCopiedAttributes || localCopiedAttrs);

  const renderContextMenu = () => {
    if (!contextMenu) return null;
    const menuW = 228;
    const menuH = contextMenu.kind === 'clip' ? 380 : 185;
    const left = Math.max(8, Math.min(contextMenu.x, window.innerWidth - menuW - 8));
    const top = Math.max(8, Math.min(contextMenu.y, window.innerHeight - menuH - 8));

    if (contextMenu.kind === 'ruler') {
      const { frame: targetFrame, marker } = contextMenu;
      return (
        <div
          className="tl-context-menu"
          role="menu"
          aria-label="时间线标尺菜单"
          style={{ left, top }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setContextMenu(null);
              if (onAddMarkerAt) {
                onAddMarkerAt(targetFrame);
              } else {
                onEdit(
                  `添加标记点 (${timecodeFrames(targetFrame, sequence.fps)})`,
                  upsertMarkerOperations(sequence, {
                    frame: targetFrame,
                    label: `标记 ${markers.length + 1}`,
                    color: '#f59e0b',
                  }),
                );
              }
            }}
          >
            <Flag size={12} />
            <span>在 {timecodeFrames(targetFrame, sequence.fps)} 添加标记</span>
            <kbd>M</kbd>
          </button>
          {marker && onEditMarker && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setContextMenu(null);
                onEditMarker(marker);
              }}
            >
              <Flag size={12} />
              <span>编辑标记「{marker.label}」</span>
            </button>
          )}
          {marker && (
            <button
              type="button"
              role="menuitem"
              className="danger"
              onClick={() => {
                setContextMenu(null);
                if (onDeleteMarker) {
                  onDeleteMarker(marker.id);
                } else {
                  const ops = removeMarkerOperations(sequence, marker.id);
                  if (ops.length) onEdit(`删除标记「${marker.label}」`, ops);
                }
              }}
            >
              <Trash2 size={12} />
              <span>删除标记「{marker.label}」</span>
            </button>
          )}
          <div className="tl-ctx-sep" />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setContextMenu(null);
              onEdit(`设置入点 ${timecodeFrames(targetFrame, sequence.fps)}`, [
                { type: 'updateSequence', sequenceId: sequence.id, changes: { inFrame: targetFrame } },
              ]);
            }}
          >
            <ArrowLeftToLine size={12} />
            <span>设此处为入点 (In)</span>
            <kbd>I</kbd>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setContextMenu(null);
              onEdit(`设置出点 ${timecodeFrames(targetFrame, sequence.fps)}`, [
                { type: 'updateSequence', sequenceId: sequence.id, changes: { outFrame: targetFrame } },
              ]);
            }}
          >
            <ArrowRightToLine size={12} />
            <span>设此处为出点 (Out)</span>
            <kbd>O</kbd>
          </button>
          {hasIO && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setContextMenu(null);
                onEdit('清除 I/O 入出点区间', [
                  {
                    type: 'updateSequence',
                    sequenceId: sequence.id,
                    changes: { inFrame: null, outFrame: null },
                  },
                ]);
              }}
            >
              <X size={12} />
              <span>清除 I/O 区间</span>
            </button>
          )}
        </div>
      );
    }

    const clip = sequence.clips.find((c) => c.id === contextMenu.clip.id) || contextMenu.clip;
    const curFrame = playheadClock ? playheadClock.get() : frameRef.current;
    const playheadInside = curFrame > clip.start && curFrame < clip.start + clip.duration;
    const targetIds = activeSelectionIds.includes(clip.id) ? activeSelectionIds : [clip.id];
    const isCurveOpen = curveClip?.id === clip.id;

    return (
      <div
        className="tl-context-menu"
        role="menu"
        aria-label={`片段 ${clip.name} 菜单`}
        style={{ left, top }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          role="menuitem"
          disabled={clip.locked || !playheadInside}
          onClick={() => {
            setContextMenu(null);
            if (!clip.locked && playheadInside) {
              onEdit('在播放头分割片段', splitOperations(sequence, clip, curFrame));
            }
          }}
        >
          <Scissors size={12} />
          <span>在播放头分割</span>
          <kbd>⌘B</kbd>
        </button>
        <button
          type="button"
          role="menuitem"
          disabled={clip.locked || !playheadInside}
          onClick={() => {
            setContextMenu(null);
            const ops = rippleTrimToPlayheadOperations(sequence, clip, curFrame, 'start');
            if (ops.length) onEdit(`左裁至播放头「${clip.name}」`, ops);
          }}
        >
          <ArrowLeftToLine size={12} />
          <span>左裁至播放头</span>
          <kbd>Q</kbd>
        </button>
        <button
          type="button"
          role="menuitem"
          disabled={clip.locked || !playheadInside}
          onClick={() => {
            setContextMenu(null);
            const ops = rippleTrimToPlayheadOperations(sequence, clip, curFrame, 'end');
            if (ops.length) onEdit(`右裁至播放头「${clip.name}」`, ops);
          }}
        >
          <ArrowRightToLine size={12} />
          <span>右裁至播放头</span>
          <kbd>W</kbd>
        </button>
        {clip.kind === 'video' && (
          <button
            type="button"
            role="menuitem"
            disabled={clip.locked || !clip.assetId}
            onClick={() => {
              setContextMenu(null);
              if (onRequestFreezeFrame) {
                onRequestFreezeFrame(clip);
              } else {
                const { operations, freezeClipId } = freezeFrameOperations(sequence, clip, curFrame);
                if (operations.length) {
                  onEdit(`创建定格帧「${clip.name}」`, operations);
                  onSelect(freezeClipId, false);
                }
              }
            }}
          >
            <Snowflake size={12} />
            <span>定格当前帧</span>
            <kbd>F</kbd>
          </button>
        )}
        {clip.kind === 'video' && clip.assetId && (
          <button
            type="button"
            role="menuitem"
            disabled={clip.locked}
            onClick={() => {
              setContextMenu(null);
              if (onDetachAudio) {
                onDetachAudio(clip);
              } else {
                const { operations, audioClipId } = detachAudioFromClipOperations(sequence, clip);
                onEdit(`分离音画「${clip.name}」`, operations);
                onSelect(audioClipId, false);
              }
            }}
          >
            <Unlink size={12} />
            <span>分离音画 J/L Cut</span>
          </button>
        )}
        <div className="tl-ctx-sep" />
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setContextMenu(null);
            setLocalCopiedAttrs(extractClipAttributes(clip));
            onCopyAttributes?.(clip);
          }}
        >
          <Copy size={12} />
          <span>复制属性</span>
          <kbd>⌘⇧C</kbd>
        </button>
        <button
          type="button"
          role="menuitem"
          disabled={!canPasteAttrs}
          onClick={() => {
            setContextMenu(null);
            if (onPasteAttributes) {
              onPasteAttributes(targetIds);
            } else if (localCopiedAttrs) {
              const ops = pasteClipAttributesOperations(
                sequence,
                targetIds,
                localCopiedAttrs,
                ALL_PASTE_CATEGORIES,
              );
              if (ops.length) onEdit(`粘贴属性至 ${ops.length} 个片段`, ops);
            }
          }}
        >
          <ClipboardPaste size={12} />
          <span>粘贴属性{targetIds.length > 1 ? ` (${targetIds.length})` : ''}</span>
          <kbd>⌘⇧V</kbd>
        </button>
        {clip.kind === 'caption' && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setContextMenu(null);
              const ops = applyCaptionStyleToTrackOperations(sequence, clip);
              if (ops.length) onEdit(`统一本轨 ${ops.length} 条字幕样式`, ops);
            }}
          >
            <Wand2 size={12} />
            <span>样式应用到本轨字幕</span>
          </button>
        )}
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setContextMenu(null);
            handleToggleCurveForClip(clip.id);
          }}
        >
          <Diamond size={12} />
          <span>{isCurveOpen ? '收起关键帧曲线' : '展开关键帧曲线'}</span>
        </button>
        {onSaveAsAsset && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setContextMenu(null);
              onSaveAsAsset();
            }}
          >
            <PackagePlus size={12} />
            <span>存为复合资产</span>
          </button>
        )}
        <div className="tl-ctx-sep" />
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setContextMenu(null);
            const nextLocked = !clip.locked;
            onEdit(nextLocked ? `锁定「${clip.name}」` : `解锁「${clip.name}」`, [
              {
                type: 'updateClip',
                sequenceId: sequence.id,
                clipId: clip.id,
                changes: { locked: nextLocked },
              },
            ]);
          }}
        >
          {clip.locked ? <Unlock size={12} /> : <Lock size={12} />}
          <span>{clip.locked ? '解锁片段' : '锁定片段'}</span>
        </button>
        <button
          type="button"
          role="menuitem"
          className="danger"
          disabled={clip.locked}
          onClick={() => {
            setContextMenu(null);
            const ops = deleteClipsWithAutoRippleOperations(sequence, targetIds, true);
            if (ops.length) {
              onEdit(targetIds.length > 1 ? `波纹删除 ${targetIds.length} 个片段` : `波纹删除「${clip.name}」`, ops);
              onSelect(null);
            }
          }}
        >
          <Trash2 size={12} />
          <span>波纹删除{targetIds.length > 1 ? ` (${targetIds.length})` : ''}</span>
          <kbd>⇧⌫</kbd>
        </button>
        <button
          type="button"
          role="menuitem"
          className="danger"
          disabled={clip.locked}
          onClick={() => {
            setContextMenu(null);
            const ops = deleteClipsWithAutoRippleOperations(sequence, targetIds, false);
            if (ops.length) {
              onEdit(targetIds.length > 1 ? `删除 ${targetIds.length} 个片段` : `删除「${clip.name}」`, ops);
              onSelect(null);
            }
          }}
        >
          <Trash2 size={12} />
          <span>删除{targetIds.length > 1 ? ` (${targetIds.length})` : ''}</span>
          <kbd>⌫</kbd>
        </button>
      </div>
    );
  };

  return (
    <div
      className="timeline-scroll"
      onWheel={(e) => {
        if ((e.metaKey || e.ctrlKey) && onZoomChange) {
          e.preventDefault();
          const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
          onZoomChange(Math.max(50, Math.min(3200, Math.round(zoom * factor))));
        }
      }}
    >
      <TimelineTrackLabels
        labelsRef={labels}
        fps={sequence.fps}
        rows={rows}
        allTracks={allTracks}
        allClips={sequence.clips}
        sequenceId={sequence.id}
        mutedSet={mutedSet}
        soloSet={soloSet}
        anySolo={anySolo}
        mutedVideoAudio={Boolean(sequence.mutedVideoAudio)}
        curveClip={curveClip}
        curveRowKey={curveRowKey}
        curveProp={curveProp}
        curveSelectedFrame={curveSelectedFrame}
        currentFrame={frameRef.current}
        onChangeCurveProp={setCurveProp}
        onSelectCurveFrame={setCurveSelectedFrame}
        onCloseCurve={() => setActiveCurveClipId(null)}
        onEdit={onEdit}
        onAddTrack={handleAddTrack}
        onRenameTrack={handleRenameTrack}
        onDeleteTrack={handleDeleteTrack}
        onToggleLock={toggleTrackLock}
        onToggleSolo={toggleTrackSolo}
        onToggleVisMute={toggleTrackMuteOrVis}
        onToggleVideoAudioMute={toggleVideoAudioMute}
      />
      <div
        className={`timeline-overflow ${toolMode === 'razor' ? 'razor-mode' : ''}`}
        ref={overflowRef}
        onClick={(e) => {
          if (suppressBlankClickRef.current) return;
          if (e.target === e.currentTarget || (e.target as HTMLElement).classList.contains('timeline-content')) {
            onSelect(null);
          }
        }}
        onScroll={(e) => {
          lastScrollLeftRef.current = e.currentTarget.scrollLeft;
          if (labels.current) labels.current.scrollTop = e.currentTarget.scrollTop;
        }}
        onPointerLeave={() => setRazorPreview(null)}
      >
        <div
          className="timeline-content"
          ref={contentRef}
          style={{ width: `${contentWidth}px` }}
          onPointerDown={handleContentPointerDown}
        >
          <TimelineRuler
            ticks={ticks}
            totalFrames={totalFrames}
            duration={duration}
            fps={sequence.fps}
            showFramePrecision={showFramePrecision}
            markers={markers}
            inFrame={sequence.inFrame}
            outFrame={sequence.outFrame}
            onStartScrub={startScrub}
            onSeekMarker={(f) => onSeek(f, { scrubbing: false })}
            onDoubleClickMarker={handleMarkerDoubleClick}
            onMarkerContextMenu={handleMarkerContextMenu}
            onRulerContextMenu={handleRulerContextMenu}
          />
          {hasIO && (
            <div
              className="tl-io-band"
              style={{
                left: `${(ioStart / totalFrames) * 100}%`,
                width: `${(Math.max(1, ioEnd - ioStart) / totalFrames) * 100}%`,
              }}
              aria-hidden="true"
            />
          )}
          <TimelineLanes
            rows={rows}
            mutedSet={mutedSet}
            soloSet={soloSet}
            anySolo={anySolo}
            assetsById={assetsById}
            sequenceId={sequence.id}
            fps={sequence.fps}
            totalFrames={totalFrames}
            contentWidth={contentWidth}
            selected={selected}
            selectedIds={selectedIds}
            marqueeHitIds={marqueeHitIds}
            drag={drag}
            fadeDrag={fadeDrag}
            toolMode={toolMode}
            mediaOrigin={mediaOrigin}
            curveClip={curveClip}
            curveRowKey={curveRowKey}
            curveProp={curveProp}
            curveSelectedFrame={curveSelectedFrame}
            onSelectCurveFrame={setCurveSelectedFrame}
            onToggleCurveForClip={handleToggleCurveForClip}
            onSeek={onSeek}
            onEndScrub={onEndScrub}
            onEdit={onEdit}
            onLaneClick={handleLaneClick}
            onAssetDropAt={handleAssetDropAt}
            onClipDragStart={begin}
            onClipFadeDragStart={handleClipFadeDragStart}
            onClipContextMenu={handleClipContextMenu}
            onClipRazorHover={handleClipRazorHover}
            onClipDoubleClick={onSeek}
            onClipSelect={onSelect}
            onApplyTransition={applyTransitionToClip}
            onKeyframeDragStart={handleKeyframeDragStart}
          />
          {markers.map((m) => (
            <div
              key={`line-${m.id}`}
              className="tl-marker-line"
              style={{
                left: `${(Math.min(totalFrames, Math.max(0, m.frame)) / totalFrames) * 100}%`,
                ['--marker-color' as string]: m.color || '#f59e0b',
              }}
              aria-hidden="true"
            />
          ))}
          {marquee && (
            <div
              className="tl-marquee"
              style={{
                left: marquee.left,
                top: marquee.top,
                width: marquee.width,
                height: marquee.height,
              }}
              aria-hidden="true"
            />
          )}
          {drag?.snapFrame !== undefined && (
            <div className="snap-guide" style={{ left: `${(drag.snapFrame / totalFrames) * 100}%` }} />
          )}
          {razorPreview && toolMode === 'razor' && (
            <div
              className="razor-hover-line"
              style={{ left: `${(razorPreview.frame / totalFrames) * 100}%` }}
            >
              <span>{timecodeFrames(razorPreview.frame, sequence.fps)}</span>
            </div>
          )}
          <div
            ref={playheadElRef}
            className="playhead"
            style={{
              left: 0,
              transform: `translate3d(${(((playheadClock ? playheadClock.get() : frame) / totalFrames) * contentWidth).toFixed(2)}px, 0, 0)`,
              willChange: 'transform',
            }}
          >
            <span />
            <i />
          </div>
        </div>
      </div>
      {renderContextMenu()}
    </div>
  );
});
