import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Box,
  Camera,
  Clapperboard,
  Crosshair,
  Film,
  Lock,
  Move,
  Plus,
  RotateCcw,
  RotateCw,
  Wand2,
} from 'lucide-react';
import { evaluateKeyframeTrack, upsertClipKeyframe } from '../core/keyframes';
import {
  DEFAULT_SPATIAL_BOOKMARKS,
  SPATIAL_RENDER_PASS_OPTIONS,
  isSpatialClip,
} from '../core/spatialStage';
import { pointerDrag } from '../lib/pointerDrag';
import { getPreset } from '../core/presets';
import type { Clip, EditOperation, Project, Sequence } from '../core/types';

export interface StageDomBox {
  nx: number;
  ny: number;
  nw: number;
  nh: number;
}

export type StageGuideMode = 'none' | 'thirds' | 'safe' | 'all';

export interface StageOverlayProps {
  project?: Project;
  sequence: Sequence;
  frame: number;
  playing: boolean;
  scrubbing?: boolean;
  visible?: boolean;
  selectedId: string | null;
  pinMode: boolean;
  activePin?: { x: number; y: number; frame: number };
  domBoxes?: Record<string, StageDomBox>;
  stageZoom?: number;
  stagePan?: { x: number; y: number };
  onStageZoomChange?: (zoom: number) => void;
  onStagePanChange?: (pan: { x: number; y: number }) => void;
  guideMode?: StageGuideMode;
  onLiveTransform?: (override: { clipId: string; props: Record<string, unknown> } | null) => void;
  onSelect: (id: string | null) => void;
  onEdit: (name: string, ops: EditOperation[]) => void;
  onPin: (pin: { x: number; y: number; frame: number; clipId?: string }) => void;
  onCaptureSpatialMultiPass?: (clip: Clip) => void;
  onBakeSpatialVideo?: (clip: Clip) => void;
  onCaptureSpatialPair?: (clip: Clip) => void;
  onDirectClipWithAgent?: (clip: Clip) => void;
  onSpawnCameraShot?: (clip: Clip) => void;
  onOpenSpatialDirector?: (clip: Clip) => void;
}

interface StageBox {
  left: number;
  top: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
}

function normalizeDeg(deg: number): number {
  let d = ((deg + 180) % 360 + 360) % 360 - 180;
  if (d === -180) d = 180;
  return Math.round(d);
}

function textVisualEm(text: string): number {
  let em = 0;
  for (const ch of text) {
    em += /[\u0000-\u00ff]/.test(ch) ? 0.58 : 1.02;
  }
  return Math.max(2, em);
}

function isEditableTextClip(clip: Clip): boolean {
  if (clip.locked) return false;
  if (clip.kind === 'title' || clip.kind === 'caption') return true;
  const presetId = String(clip.props.presetId || '');
  if (!presetId) return false;
  return Boolean(getPreset(presetId)?.parameters.some((p) => p.key === 'text'));
}

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

function computeClipStageBox(
  clip: Clip,
  stageW: number,
  stageH: number,
  pxRatio: number,
  seqWidth: number,
  override?: { x: number; y: number; scale: number },
): StageBox {
  const presetId = String(clip.props.presetId || '');
  const x = override?.x ?? Number(clip.props.x || 0);
  const y = override?.y ?? Number(clip.props.y || 0);
  const scale = override?.scale ?? Number(clip.props.scale || 1);

  if (presetId === 'lower-third') {
    const width = Math.min(stageW * 1.3, Math.max(100, stageW * 0.44 * scale));
    const height = Math.min(stageH * 0.9, Math.max(32, stageH * 0.14 * scale));
    const cx = stageW * 0.27 + x / pxRatio;
    const cy = stageH * 0.83 + y / pxRatio;
    return { left: cx - width / 2, top: cy - height / 2, width, height, cx, cy };
  }

  const isPlainText = !presetId && (clip.kind === 'title' || clip.kind === 'caption');
  if (!isPlainText) {
    const width = Math.min(stageW * 1.5, Math.max(48, stageW * scale));
    const height = Math.min(stageH * 1.5, Math.max(36, stageH * scale));
    const cx = stageW * 0.5 + x / pxRatio;
    const cy = stageH * 0.5 + y / pxRatio;
    return { left: cx - width / 2, top: cy - height / 2, width, height, cx, cy };
  }

  const isCap = clip.kind === 'caption';
  const fontSize = Number(clip.props.fontSize || (isCap ? 48 : 88));
  const editorial = clip.props.template === 'editorial';
  const text = String(clip.props.text || clip.name || '文字');
  const lines = text.split('\n');
  const maxEm = Math.max(...lines.map(textVisualEm), 2);
  const sub = clip.props.subtitle ? String(clip.props.subtitle) : '';
  const subEm = sub ? textVisualEm(sub) * 0.34 : 0;
  const maxCompW = seqWidth * 0.85;
  const rawW = Math.max(maxEm * fontSize * (editorial ? 1.04 : 1), subEm * fontSize) + (isCap ? 64 : 44);
  const compW = Math.min(maxCompW, Math.max(fontSize * 2.4, rawW));
  const wrapLines = lines.reduce(
    (sum, line) => sum + Math.max(1, Math.ceil((textVisualEm(line) * fontSize) / Math.max(40, compW - 44))),
    0,
  );
  const subH = sub ? fontSize * (editorial ? 0.65 : 0.55) : 0;
  const compH = wrapLines * fontSize * 1.32 + subH + (isCap ? 32 : 24);

  const width = Math.min(stageW * 1.35, Math.max(44, (compW / pxRatio) * scale));
  const height = Math.min(stageH * 1.35, Math.max(24, (compH / pxRatio) * scale));

  const padX = stageW * 0.075;
  const padY = stageH * 0.09;
  const align = String(clip.props.align || 'center');
  const pos = String(clip.props.position || (isCap ? 'bottom' : 'center'));

  const anchorX =
    align === 'left' ? padX + width / 2 : align === 'right' ? stageW - padX - width / 2 : stageW * 0.5;
  const anchorY =
    pos === 'top' ? padY + height / 2 : pos === 'bottom' ? stageH - padY - height / 2 : stageH * 0.5;

  const cx = anchorX + x / pxRatio;
  const cy = anchorY + y / pxRatio;
  return { left: cx - width / 2, top: cy - height / 2, width, height, cx, cy };
}

function renderStageGuides(guideMode: StageGuideMode) {
  if (guideMode === 'none') return null;
  const showThirds = guideMode === 'thirds' || guideMode === 'all';
  const showSafe = guideMode === 'safe' || guideMode === 'all';
  return (
    <div className="stage-guides" aria-hidden="true">
      {showThirds && (
        <>
          <i className="stage-guide-third vertical" style={{ left: '33.3333%' }} />
          <i className="stage-guide-third vertical" style={{ left: '66.6667%' }} />
          <i className="stage-guide-third horizontal" style={{ top: '33.3333%' }} />
          <i className="stage-guide-third horizontal" style={{ top: '66.6667%' }} />
          <span className="stage-guide-crosshair" />
        </>
      )}
      {showSafe && (
        <>
          <div className="stage-guide-safe action">
            <span>90% 动作安全</span>
          </div>
          <div className="stage-guide-safe title">
            <span>80% 标题安全</span>
          </div>
        </>
      )}
    </div>
  );
}

export function StageOverlay({
  project,
  sequence,
  frame,
  playing,
  scrubbing = false,
  visible = true,
  selectedId,
  pinMode,
  activePin,
  domBoxes,
  stageZoom = 1,
  stagePan,
  onStageZoomChange,
  onStagePanChange,
  guideMode = 'none',
  onLiveTransform,
  onSelect,
  onEdit,
  onPin,
  onCaptureSpatialMultiPass,
  onBakeSpatialVideo,
  onCaptureSpatialPair,
  onDirectClipWithAgent,
  onSpawnCameraShot,
  onOpenSpatialDirector,
}: StageOverlayProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const shiftHeldRef = useRef(false);
  const zoomRef = useRef(stageZoom);
  zoomRef.current = stageZoom;

  const [bounds, setBounds] = useState({ width: 0, height: 0 });
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [editingClipId, setEditingClipId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [spacePanReady, setSpacePanReady] = useState(false);
  const [isPanning, setIsPanning] = useState(false);

  const [liveTransform, setLiveTransform] = useState<{
    clipId: string;
    x: number;
    y: number;
    scale: number;
    rotation: number;
    isRotating?: boolean;
    snapLineX?: number | null;
    snapLineY?: number | null;
  } | null>(null);
  const [liveOrbit, setLiveOrbit] = useState<{
    clipId: string;
    yaw: number;
    pitch: number;
  } | null>(null);

  const measureBounds = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const width = el.clientWidth;
    const height = el.clientHeight;
    setBounds((prev) => (prev.width === width && prev.height === height ? prev : { width, height }));
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    measureBounds();
    const ro = new ResizeObserver(measureBounds);
    ro.observe(el);
    window.addEventListener('resize', measureBounds);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measureBounds);
      cleanupRef.current?.();
    };
  }, [measureBounds]);

  // Track Shift modifier for live angle/position snapping and Spacebar for stage panning
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Shift') shiftHeldRef.current = true;
      if (e.code === 'Space' && onStagePanChange && !isTypingTarget(e.target)) {
        setSpacePanReady(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Shift') shiftHeldRef.current = false;
      if (e.code === 'Space') setSpacePanReady(false);
    };
    const onBlur = () => {
      shiftHeldRef.current = false;
      setSpacePanReady(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [onStagePanChange]);

  // Non-passive Cmd/Ctrl + Wheel stage zoom
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !onStageZoomChange) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      const clamped = Math.max(0.25, Math.min(3, Math.round(zoomRef.current * factor * 100) / 100));
      onStageZoomChange(clamped);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [onStageZoomChange]);

  // Re-measure whenever stage transitions from hidden/empty/playing to active paused editing (Review #7).
  useLayoutEffect(() => {
    measureBounds();
    const raf = requestAnimationFrame(measureBounds);
    return () => cancelAnimationFrame(raf);
  }, [
    measureBounds,
    visible,
    playing,
    scrubbing,
    sequence.id,
    sequence.clips.length,
    sequence.width,
    sequence.height,
    selectedId,
    pinMode,
    stageZoom,
    stagePan?.x,
    stagePan?.y,
  ]);

  useEffect(() => {
    if (playing || scrubbing || editingClipId !== selectedId) {
      setEditingClipId(null);
    }
  }, [playing, scrubbing, selectedId, editingClipId]);

  // Compute fitted stage rectangle inside preview container (honoring optional stageZoom & stagePan)
  const effectiveW = bounds.width || containerRef.current?.clientWidth || 0;
  const effectiveH = bounds.height || containerRef.current?.clientHeight || 0;
  const aspect = sequence.width / Math.max(1, sequence.height);
  let baseStageW = effectiveW;
  let baseStageH = effectiveW / aspect;
  if (baseStageH > effectiveH) {
    baseStageH = effectiveH;
    baseStageW = effectiveH * aspect;
  }
  const safeZoom = Math.max(0.25, Math.min(3, Number.isFinite(stageZoom) ? stageZoom : 1));
  const panX = Number.isFinite(stagePan?.x) ? stagePan!.x : 0;
  const panY = Number.isFinite(stagePan?.y) ? stagePan!.y : 0;
  const stageW = baseStageW * safeZoom;
  const stageH = baseStageH * safeZoom;
  const stageLeft = (effectiveW - stageW) / 2 + panX;
  const stageTop = (effectiveH - stageH) / 2 + panY;
  const pxRatio = stageW > 0 ? sequence.width / stageW : 1;

  if (playing || scrubbing || sequence.clips.length === 0) {
    return (
      <div
        ref={containerRef}
        className="stage-overlay"
        style={{ pointerEvents: 'none' }}
        aria-hidden="true"
      >
        {guideMode !== 'none' && stageW > 0 && stageH > 0 && (
          <div
            className="stage-viewport"
            style={{ left: stageLeft, top: stageTop, width: stageW, height: stageH, pointerEvents: 'none' }}
          >
            {renderStageGuides(guideMode)}
          </div>
        )}
      </div>
    );
  }

  const muted = new Set(sequence.mutedTracks || []);
  const solo = new Set(sequence.soloTracks || []);
  const trackOrder = { visual: 0, audio: 1, overlay: 2, caption: 3 };
  const visibleAtFrame = sequence.clips
    .filter(
      (c) =>
        c.kind !== 'audio' &&
        !muted.has(c.track) &&
        (solo.size === 0 || solo.has(c.track)) &&
        frame >= c.start &&
        frame < c.start + c.duration,
    )
    .sort(
      (a, b) =>
        trackOrder[b.track] - trackOrder[a.track] ||
        (b.layer ?? 0) - (a.layer ?? 0) ||
        b.start - a.start,
    );

  const selectedClip = visibleAtFrame.find((c) => c.id === selectedId);
  const editingClip = editingClipId ? visibleAtFrame.find((c) => c.id === editingClipId) : undefined;
  const linkedAsset = selectedClip?.assetId ? project?.assets.find((a) => a.id === selectedClip.assetId) : undefined;
  const is3DStage = isSpatialClip(selectedClip, linkedAsset);

  const boxForClip = (c: Clip): StageBox => {
    const measured = domBoxes?.[c.id];
    const isLive = Boolean(liveTransform && liveTransform.clipId === c.id);
    if (measured && !isLive && stageW > 0 && stageH > 0) {
      const left = measured.nx * stageW;
      const top = measured.ny * stageH;
      const width = Math.max(20, measured.nw * stageW);
      const height = Math.max(16, measured.nh * stageH);
      return { left, top, width, height, cx: left + width / 2, cy: top + height / 2 };
    }
    return computeClipStageBox(
      c,
      stageW,
      stageH,
      pxRatio,
      sequence.width,
      isLive
        ? { x: liveTransform!.x, y: liveTransform!.y, scale: liveTransform!.scale }
        : undefined,
    );
  };

  const hitTestClips = (lx: number, ly: number): Clip[] => {
    if (lx < 0 || ly < 0 || lx > stageW || ly > stageH) return [];
    const hits: Clip[] = [];
    for (const c of visibleAtFrame) {
      const b = boxForClip(c);
      if (lx >= b.left && lx <= b.left + b.width && ly >= b.top && ly <= b.top + b.height) {
        hits.push(c);
      }
    }
    return hits;
  };

  // Supports both middle-button (button === 1) and Space + left-button stage panning
  const beginStagePan = (e: React.PointerEvent<HTMLElement>) => {
    if (!onStagePanChange) return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const origPanX = panX;
    const origPanY = panY;
    const pointerId = e.pointerId;
    const shield = document.createElement('div');
    shield.className = 'pointer-drag-shield';
    shield.style.cursor = 'grabbing';
    shield.setAttribute('aria-hidden', 'true');
    document.body.append(shield);
    document.body.dataset.resizing = 'true';
    setIsPanning(true);

    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onEnd, true);
      window.removeEventListener('pointercancel', onEnd, true);
      window.removeEventListener('blur', finish);
      shield.remove();
      delete document.body.dataset.resizing;
      setIsPanning(false);
    };
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      onStagePanChange({
        x: Math.round(origPanX + (ev.clientX - startX)),
        y: Math.round(origPanY + (ev.clientY - startY)),
      });
    };
    const onEnd = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      finish();
    };
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onEnd, true);
    window.addEventListener('pointercancel', onEnd, true);
    window.addEventListener('blur', finish);
    cleanupRef.current?.();
    cleanupRef.current = finish;
  };

  const beginMove = (e: React.PointerEvent<HTMLElement>, clip: Clip) => {
    if (pinMode) return;
    e.stopPropagation();
    if (clip.locked) return;
    const clipAsset = clip.assetId ? project?.assets.find((a) => a.id === clip.assetId) : undefined;
    const orbit3D = isSpatialClip(clip, clipAsset);
    const localFrame = Math.max(0, Math.min(Math.max(0, clip.duration - 1), frame - clip.start));
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    if (orbit3D) {
      const isPanMode = e.shiftKey;
      const origYaw = Math.round(
        evaluateKeyframeTrack(clip.keyframes?.cameraYaw, localFrame, Number(clip.props.cameraYaw || 0)),
      );
      const origPitch = Math.round(
        evaluateKeyframeTrack(clip.keyframes?.cameraPitch, localFrame, Number(clip.props.cameraPitch || 0)),
      );
      const origPanX = Number(
        evaluateKeyframeTrack(clip.keyframes?.cameraPanX, localFrame, Number(clip.props.cameraPanX || 0)),
      );
      const origPanY = Number(
        evaluateKeyframeTrack(clip.keyframes?.cameraPanY, localFrame, Number(clip.props.cameraPanY || 0)),
      );
      let nextYaw = origYaw;
      let nextPitch = origPitch;
      let nextPanX = origPanX;
      let nextPanY = origPanY;
      let moved = false;
      cleanupRef.current?.();
      cleanupRef.current = pointerDrag(
        e,
        (cx, cy) => {
          if (Math.hypot(cx - startClientX, cy - startClientY) > 2) moved = true;
          if (!moved) return;
          if (isPanMode) {
            nextPanX = Math.max(-2.5, Math.min(2.5, Number((origPanX - (cx - startClientX) * 0.004).toFixed(2))));
            nextPanY = Math.max(-2.0, Math.min(2.0, Number((origPanY + (cy - startClientY) * 0.004).toFixed(2))));
            onLiveTransform?.({ clipId: clip.id, props: { cameraPanX: nextPanX, cameraPanY: nextPanY } });
          } else {
            const wrapYaw = Math.round(origYaw + (cx - startClientX) * 0.45);
            nextYaw = Math.max(-180, Math.min(180, wrapYaw));
            nextPitch = Math.max(-60, Math.min(60, Math.round(origPitch + (cy - startClientY) * 0.35)));
            setLiveOrbit({ clipId: clip.id, yaw: nextYaw, pitch: nextPitch });
            onLiveTransform?.({ clipId: clip.id, props: { cameraYaw: nextYaw, cameraPitch: nextPitch } });
          }
        },
        () => {
          setLiveOrbit(null);
          if (isPanMode && moved && (nextPanX !== origPanX || nextPanY !== origPanY)) {
            let nextKf = clip.keyframes;
            if (nextKf?.cameraPanX?.length) nextKf = upsertClipKeyframe(nextKf, 'cameraPanX', localFrame, nextPanX);
            if (nextKf?.cameraPanY?.length) nextKf = upsertClipKeyframe(nextKf, 'cameraPanY', localFrame, nextPanY);
            const changes: Partial<Clip> = { props: { cameraPanX: nextPanX, cameraPanY: nextPanY } };
            if (nextKf !== clip.keyframes) changes.keyframes = nextKf;
            onEdit(`平移三维机位「${clip.name}」`, [
              { type: 'updateClip', sequenceId: sequence.id, clipId: clip.id, changes },
            ]);
          } else if (!isPanMode && moved && (nextYaw !== origYaw || nextPitch !== origPitch)) {
            let nextKf = clip.keyframes;
            if (nextKf?.cameraYaw?.length) nextKf = upsertClipKeyframe(nextKf, 'cameraYaw', localFrame, nextYaw);
            if (nextKf?.cameraPitch?.length) nextKf = upsertClipKeyframe(nextKf, 'cameraPitch', localFrame, nextPitch);
            const changes: Partial<Clip> = { props: { cameraYaw: nextYaw, cameraPitch: nextPitch } };
            if (nextKf !== clip.keyframes) changes.keyframes = nextKf;
            onEdit(`旋转三维视角「${clip.name}」`, [
              {
                type: 'updateClip',
                sequenceId: sequence.id,
                clipId: clip.id,
                changes,
              },
            ]);
          } else {
            onLiveTransform?.(null);
          }
        },
        'grabbing',
      );
      return;
    }

    const origX = Math.round(evaluateKeyframeTrack(clip.keyframes?.x, localFrame, Number(clip.props.x || 0)));
    const origY = Math.round(evaluateKeyframeTrack(clip.keyframes?.y, localFrame, Number(clip.props.y || 0)));
    const origScale = evaluateKeyframeTrack(clip.keyframes?.scale, localFrame, Number(clip.props.scale || 1));
    const origRot = Math.round(
      evaluateKeyframeTrack(clip.keyframes?.rotation, localFrame, Number(clip.props.rotation || 0)),
    );
    const origBox = boxForClip(clip);

    // Build multi-element + canvas thirds & center snap targets (in normalized 0..1 stage space)
    const vTargets: number[] = [0.5, 1 / 3, 2 / 3];
    const hTargets: number[] = [0.5, 1 / 3, 2 / 3];
    if (stageW > 0 && stageH > 0) {
      for (const other of visibleAtFrame) {
        if (other.id === clip.id) continue;
        const ob = boxForClip(other);
        vTargets.push(ob.left / stageW, ob.cx / stageW, (ob.left + ob.width) / stageW);
        hTargets.push(ob.top / stageH, ob.cy / stageH, (ob.top + ob.height) / stageH);
      }
    }

    let nextX = origX;
    let nextY = origY;
    let moved = false;
    cleanupRef.current?.();
    cleanupRef.current = pointerDrag(
      e,
      (cx, cy) => {
        if (Math.hypot(cx - startClientX, cy - startClientY) > 2) moved = true;
        if (!moved) return;
        const dxStage = cx - startClientX;
        const dyStage = cy - startClientY;
        let rawX = Math.round(origX + dxStage * pxRatio);
        let rawY = Math.round(origY + dyStage * pxRatio);
        let snapLineX: number | null = null;
        let snapLineY: number | null = null;

        if (!shiftHeldRef.current && stageW > 0 && stageH > 0) {
          const snapPx = 6;
          // Check left / center / right of dragged box against all vertical targets
          const candBoxLeft = origBox.left + dxStage;
          const candBoxCx = origBox.cx + dxStage;
          const candBoxRight = candBoxLeft + origBox.width;
          let bestDistX = snapPx + 1;
          let bestAdjustStageX = 0;
          for (const vt of vTargets) {
            const targetPx = vt * stageW;
            for (const edgePx of [candBoxCx, candBoxLeft, candBoxRight]) {
              const dist = Math.abs(targetPx - edgePx);
              if (dist <= snapPx && dist < bestDistX) {
                bestDistX = dist;
                bestAdjustStageX = targetPx - edgePx;
                snapLineX = vt;
              }
            }
          }
          if (snapLineX !== null) {
            rawX = Math.round(origX + (dxStage + bestAdjustStageX) * pxRatio);
            if (Math.abs(rawX) <= 2 && Math.abs(snapLineX - 0.5) < 0.001) rawX = 0;
          }

          // Check top / center / bottom of dragged box against all horizontal targets
          const candBoxTop = origBox.top + dyStage;
          const candBoxCy = origBox.cy + dyStage;
          const candBoxBottom = candBoxTop + origBox.height;
          let bestDistY = snapPx + 1;
          let bestAdjustStageY = 0;
          for (const ht of hTargets) {
            const targetPx = ht * stageH;
            for (const edgePx of [candBoxCy, candBoxTop, candBoxBottom]) {
              const dist = Math.abs(targetPx - edgePx);
              if (dist <= snapPx && dist < bestDistY) {
                bestDistY = dist;
                bestAdjustStageY = targetPx - edgePx;
                snapLineY = ht;
              }
            }
          }
          if (snapLineY !== null) {
            rawY = Math.round(origY + (dyStage + bestAdjustStageY) * pxRatio);
            if (Math.abs(rawY) <= 2 && Math.abs(snapLineY - 0.5) < 0.001) rawY = 0;
          }
        }

        nextX = rawX;
        nextY = rawY;
        setLiveTransform({
          clipId: clip.id,
          x: nextX,
          y: nextY,
          scale: origScale,
          rotation: origRot,
          snapLineX,
          snapLineY,
        });
        onLiveTransform?.({ clipId: clip.id, props: { x: nextX, y: nextY } });
      },
      () => {
        setLiveTransform(null);
        if (moved && (nextX !== origX || nextY !== origY)) {
          let nextKf = clip.keyframes;
          if (nextKf?.x?.length) nextKf = upsertClipKeyframe(nextKf, 'x', localFrame, nextX);
          if (nextKf?.y?.length) nextKf = upsertClipKeyframe(nextKf, 'y', localFrame, nextY);
          const changes: Partial<Clip> = { props: { x: nextX, y: nextY } };
          if (nextKf !== clip.keyframes) changes.keyframes = nextKf;
          onEdit(`移动画面「${clip.name}」`, [
            {
              type: 'updateClip',
              sequenceId: sequence.id,
              clipId: clip.id,
              changes,
            },
          ]);
        } else {
          onLiveTransform?.(null);
        }
      },
      'move',
    );
  };

  const beginScale = (e: React.PointerEvent<HTMLElement>, clip: Clip, signX: number, signY: number) => {
    e.stopPropagation();
    if (clip.locked) return;
    const localFrame = Math.max(0, Math.min(Math.max(0, clip.duration - 1), frame - clip.start));
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const origX = Math.round(evaluateKeyframeTrack(clip.keyframes?.x, localFrame, Number(clip.props.x || 0)));
    const origY = Math.round(evaluateKeyframeTrack(clip.keyframes?.y, localFrame, Number(clip.props.y || 0)));
    const origScale = evaluateKeyframeTrack(clip.keyframes?.scale, localFrame, Number(clip.props.scale || 1));
    const origRot = Math.round(
      evaluateKeyframeTrack(clip.keyframes?.rotation, localFrame, Number(clip.props.rotation || 0)),
    );
    let nextScale = origScale;
    cleanupRef.current?.();
    cleanupRef.current = pointerDrag(
      e,
      (cx, cy) => {
        const dx = (cx - startClientX) * signX;
        const dy = (cy - startClientY) * signY;
        const delta = (dx + dy) / Math.max(120, stageW * 0.45);
        let candidate = Math.max(0.15, Math.min(4, Math.round((origScale + delta) * 100) / 100));
        if (!shiftHeldRef.current && Math.abs(candidate - 1) <= 0.03) candidate = 1;
        nextScale = candidate;
        setLiveTransform({
          clipId: clip.id,
          x: origX,
          y: origY,
          scale: nextScale,
          rotation: origRot,
          snapLineX: null,
          snapLineY: null,
        });
        onLiveTransform?.({ clipId: clip.id, props: { scale: nextScale } });
      },
      () => {
        setLiveTransform(null);
        if (nextScale !== origScale) {
          const changes: Partial<Clip> = { props: { scale: nextScale } };
          if (clip.keyframes?.scale?.length) {
            changes.keyframes = upsertClipKeyframe(clip.keyframes, 'scale', localFrame, nextScale);
          }
          onEdit(`缩放画面「${clip.name}」`, [
            {
              type: 'updateClip',
              sequenceId: sequence.id,
              clipId: clip.id,
              changes,
            },
          ]);
        } else {
          onLiveTransform?.(null);
        }
      },
      signX * signY > 0 ? 'nwse-resize' : 'nesw-resize',
    );
  };

  const beginRotate = (e: React.PointerEvent<HTMLElement>, clip: Clip, box: StageBox) => {
    e.stopPropagation();
    if (clip.locked) return;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const localFrame = Math.max(0, Math.min(Math.max(0, clip.duration - 1), frame - clip.start));
    const centerClientX = rect.left + stageLeft + box.cx;
    const centerClientY = rect.top + stageTop + box.cy;
    const startAngle = Math.atan2(e.clientY - centerClientY, e.clientX - centerClientX);

    const origX = Math.round(evaluateKeyframeTrack(clip.keyframes?.x, localFrame, Number(clip.props.x || 0)));
    const origY = Math.round(evaluateKeyframeTrack(clip.keyframes?.y, localFrame, Number(clip.props.y || 0)));
    const origScale = evaluateKeyframeTrack(clip.keyframes?.scale, localFrame, Number(clip.props.scale || 1));
    const origRot = normalizeDeg(
      evaluateKeyframeTrack(clip.keyframes?.rotation, localFrame, Number(clip.props.rotation || 0)),
    );
    let nextRot = origRot;

    cleanupRef.current?.();
    cleanupRef.current = pointerDrag(
      e,
      (cx, cy) => {
        const curAngle = Math.atan2(cy - centerClientY, cx - centerClientX);
        const deltaDeg = ((curAngle - startAngle) * 180) / Math.PI;
        let candidate = normalizeDeg(origRot + deltaDeg);
        if (shiftHeldRef.current) {
          candidate = normalizeDeg(Math.round(candidate / 15) * 15);
        } else {
          for (const anchor of [0, 90, -90, 180]) {
            if (Math.abs(candidate - anchor) <= 3) {
              candidate = anchor;
              break;
            }
          }
        }
        nextRot = candidate;
        setLiveTransform({
          clipId: clip.id,
          x: origX,
          y: origY,
          scale: origScale,
          rotation: nextRot,
          isRotating: true,
          snapLineX: null,
          snapLineY: null,
        });
        onLiveTransform?.({ clipId: clip.id, props: { rotation: nextRot } });
      },
      () => {
        setLiveTransform(null);
        if (nextRot !== origRot) {
          const changes: Partial<Clip> = { props: { rotation: nextRot } };
          if (clip.keyframes?.rotation?.length) {
            changes.keyframes = upsertClipKeyframe(clip.keyframes, 'rotation', localFrame, nextRot);
          }
          onEdit(`旋转画面「${clip.name}」至 ${nextRot}°`, [
            {
              type: 'updateClip',
              sequenceId: sequence.id,
              clipId: clip.id,
              changes,
            },
          ]);
        } else {
          onLiveTransform?.(null);
        }
      },
      'grabbing',
    );
  };

  const getLocalCoords = (clientX: number, clientY: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return { lx: -1, ly: -1 };
    return {
      lx: clientX - rect.left - stageLeft,
      ly: clientY - rect.top - stageTop,
    };
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Middle mouse or Space + left mouse pans the preview stage when handler is supplied
    if (onStagePanChange && (e.button === 1 || (e.button === 0 && spacePanReady))) {
      beginStagePan(e);
      return;
    }

    if (e.button !== 0 || stageW <= 0 || stageH <= 0 || pinMode) return;
    if ((e.target as HTMLElement).closest('.stage-gizmo-badge, .stage-handle, .stage-rot-handle, .stage-inline-editor'))
      return;
    if (editingClipId) return;

    const { lx, ly } = getLocalCoords(e.clientX, e.clientY);
    if (lx < 0 || ly < 0 || lx > stageW || ly > stageH) {
      onSelect(null);
      return;
    }

    const hits = hitTestClips(lx, ly);
    if (!hits.length) {
      onSelect(null);
      return;
    }

    let target = hits[0];
    if (e.altKey && selectedClip) {
      const curIdx = hits.findIndex((c) => c.id === selectedClip.id);
      if (curIdx >= 0 && hits.length > 1) {
        target = hits[(curIdx + 1) % hits.length];
      }
    }

    if (target.id !== selectedId) {
      onSelect(target.id);
    }
    beginMove(e, target);
  };

  const handleStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (stageW <= 0 || stageH <= 0 || !pinMode) return;
    const { lx, ly } = getLocalCoords(e.clientX, e.clientY);
    if (lx < 0 || ly < 0 || lx > stageW || ly > stageH) return;
    const xPct = Math.round((lx / stageW) * 1000) / 10;
    const yPct = Math.round((ly / stageH) * 1000) / 10;
    const hits = hitTestClips(lx, ly);
    onPin({ x: xPct, y: yPct, frame, clipId: (hits[0] || selectedClip)?.id });
  };

  const handleStageDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (pinMode || stageW <= 0 || stageH <= 0 || spacePanReady) return;
    const { lx, ly } = getLocalCoords(e.clientX, e.clientY);
    const hits = hitTestClips(lx, ly);
    const target = hits.find(isEditableTextClip);
    if (!target) return;
    e.stopPropagation();
    onSelect(target.id);
    setEditingClipId(target.id);
    setEditDraft(String(target.props.text || ''));
  };

  const commitInlineEdit = (target: Clip) => {
    setEditingClipId(null);
    if (editDraft !== String(target.props.text || '')) {
      onEdit(`修改文字「${target.name}」`, [
        {
          type: 'updateClip',
          sequenceId: sequence.id,
          clipId: target.id,
          changes: { props: { text: editDraft } },
        },
      ]);
    }
  };

  const isLive = !!(liveTransform && selectedClip && liveTransform.clipId === selectedClip.id);
  const isOrbitLive = !!(liveOrbit && selectedClip && liveOrbit.clipId === selectedClip.id);
  const activeX = isLive ? liveTransform!.x : Number(selectedClip?.props.x || 0);
  const activeY = isLive ? liveTransform!.y : Number(selectedClip?.props.y || 0);
  const activeScale = isLive ? liveTransform!.scale : Number(selectedClip?.props.scale || 1);
  const activeRot = isLive ? liveTransform!.rotation : Math.round(Number(selectedClip?.props.rotation || 0));
  const activeYaw = isOrbitLive ? liveOrbit!.yaw : Number(selectedClip?.props.cameraYaw || 0);
  const activePitch = isOrbitLive ? liveOrbit!.pitch : Number(selectedClip?.props.cameraPitch || 0);

  const selectedBox = selectedClip ? boxForClip(selectedClip) : null;
  const hoveredClip =
    hoveredId && hoveredId !== selectedId ? visibleAtFrame.find((c) => c.id === hoveredId) : undefined;
  const hoveredBox = hoveredClip && !pinMode ? boxForClip(hoveredClip) : null;
  const editingBox = editingClip ? boxForClip(editingClip) : null;

  return (
    <div
      ref={containerRef}
      className={`stage-overlay ${pinMode ? 'pin-mode' : ''} ${spacePanReady ? 'pan-ready' : ''} ${isPanning ? 'panning' : ''}`}
      onPointerDown={handleStagePointerDown}
      onPointerMove={(e) => {
        if (stageW <= 0 || stageH <= 0 || pinMode || editingClipId || spacePanReady || isPanning) return;
        const { lx, ly } = getLocalCoords(e.clientX, e.clientY);
        const hits = hitTestClips(lx, ly);
        setHoveredId(hits[0]?.id ?? null);
      }}
      onPointerLeave={() => setHoveredId(null)}
      onClick={handleStageClick}
      onDoubleClick={handleStageDoubleClick}
      onAuxClick={(e) => {
        if (e.button === 1) e.preventDefault();
      }}
      aria-label="预览舞台直接操控层"
    >
      {stageW > 0 && stageH > 0 && (
        <div
          className="stage-viewport"
          style={{ left: stageLeft, top: stageTop, width: stageW, height: stageH }}
        >
          {renderStageGuides(guideMode)}

          {liveTransform?.snapLineX != null && (
            <i
              className="stage-snap-line vertical"
              style={{ left: `${(liveTransform.snapLineX * 100).toFixed(3)}%` }}
            />
          )}
          {liveTransform?.snapLineY != null && (
            <i
              className="stage-snap-line horizontal"
              style={{ top: `${(liveTransform.snapLineY * 100).toFixed(3)}%` }}
            />
          )}

          {activePin && activePin.frame === frame && (
            <div
              className="stage-pin-marker"
              style={{ left: `${activePin.x}%`, top: `${activePin.y}%` }}
              title={`画面锚点 (${activePin.x}%, ${activePin.y}%)`}
            >
              <Crosshair size={12} />
            </div>
          )}

          {hoveredBox && (
            <div
              className="stage-hover-box"
              style={{
                left: hoveredBox.left,
                top: hoveredBox.top,
                width: hoveredBox.width,
                height: hoveredBox.height,
              }}
            />
          )}

          {selectedClip && selectedBox && !pinMode && (
            <div
              className={`stage-gizmo ${selectedClip.locked ? 'locked' : ''}`}
              style={{
                left: selectedBox.left,
                top: selectedBox.top,
                width: selectedBox.width,
                height: selectedBox.height,
                transform: !is3DStage && isLive && liveTransform?.isRotating ? `rotate(${activeRot}deg)` : undefined,
              }}
            >
              <div
                className={`stage-gizmo-badge ${
                  selectedBox.height > stageH * 0.85 ? 'inside' : selectedBox.top < 26 ? 'below' : 'above'
                }`}
              >
                {selectedClip.locked ? <Lock size={10} /> : <Move size={10} />}
                <span>{selectedClip.name}</span>
                {is3DStage ? (
                  <small>
                    {Math.round(Number(selectedClip.props.cameraLens ?? 35))}mm · {Math.round(activeYaw)}° /{' '}
                    {Math.round(activePitch)}°{isOrbitLive ? '' : ' · 拖转 / ⇧平移'}
                  </small>
                ) : (
                  (activeX !== 0 || activeY !== 0 || activeScale !== 1 || activeRot !== 0) && (
                    <small>
                      {activeX},{activeY} · {Math.round(activeScale * 100)}%
                      {activeRot !== 0 ? ` · ${activeRot}°` : ''}
                    </small>
                  )
                )}
                {!selectedClip.locked &&
                  (is3DStage
                    ? activeYaw !== 0 ||
                      activePitch !== 0 ||
                      activeX !== 0 ||
                      activeY !== 0 ||
                      activeScale !== 1
                    : activeX !== 0 || activeY !== 0 || activeScale !== 1 || activeRot !== 0) && (
                    <button
                      type="button"
                      className="stage-gizmo-reset"
                      title={is3DStage ? '重置三维视角与变换' : '重置位置、缩放与旋转'}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onEdit(`重置「${selectedClip.name}」${is3DStage ? '视角' : '变换'}`, [
                          {
                            type: 'updateClip',
                            sequenceId: sequence.id,
                            clipId: selectedClip.id,
                            changes: {
                              props: is3DStage
                                ? {
                                    x: 0,
                                    y: 0,
                                    scale: 1,
                                    rotation: 0,
                                    cameraYaw: 0,
                                    cameraPitch: 0,
                                    cameraPanX: 0,
                                    cameraPanY: 0,
                                    cameraDistance: 1,
                                  }
                                : { x: 0, y: 0, scale: 1, rotation: 0 },
                            },
                          },
                        ]);
                      }}
                    >
                      <RotateCcw size={10} />
                    </button>
                  )}
              </div>
              {!selectedClip.locked && is3DStage && (
                <div
                  className="stage-spatial-bar"
                  role="toolbar"
                  aria-label="三维空间导演快捷控制"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => e.stopPropagation()}
                >
                  {onOpenSpatialDirector && (
                    <>
                      <button
                        type="button"
                        className="stage-spatial-capture"
                        title="进入专属全屏「3D 导演棚」自由运镜、打机位关键帧与 AI 协同调度"
                        onClick={() => onOpenSpatialDirector(selectedClip)}
                      >
                        <Box size={11} /> 导演棚
                      </button>
                      <span className="stage-spatial-sep" />
                    </>
                  )}
                  <div className="stage-spatial-group">
                    {DEFAULT_SPATIAL_BOOKMARKS.map((bm) => {
                      const activeBm = String(selectedClip.props.activeBookmarkId || '') === bm.id;
                      return (
                        <button
                          key={bm.id}
                          type="button"
                          className={activeBm ? 'active' : ''}
                          title={`切换至 ${bm.label} (${bm.cameraLens}mm)`}
                          onClick={() =>
                            onEdit(`切换机位「${bm.label}」`, [
                              {
                                type: 'updateClip',
                                sequenceId: sequence.id,
                                clipId: selectedClip.id,
                                changes: {
                                  props: {
                                    activeBookmarkId: bm.id,
                                    cameraPreset: bm.cameraPreset,
                                    cameraLens: bm.cameraLens,
                                    cameraYaw: bm.cameraYaw,
                                    cameraPitch: bm.cameraPitch,
                                    cameraDistance: bm.cameraDistance,
                                    cameraPanX: bm.cameraPanX ?? 0,
                                    cameraPanY: bm.cameraPanY ?? 0,
                                  },
                                },
                              },
                            ])
                          }
                        >
                          {bm.shortKey}机
                        </button>
                      );
                    })}
                  </div>
                  <span className="stage-spatial-sep" />
                  <div className="stage-spatial-group">
                    {SPATIAL_RENDER_PASS_OPTIONS.slice(0, 4).map((rp) => {
                      const activePass = String(selectedClip.props.renderPass || 'beauty') === rp.id;
                      return (
                        <button
                          key={rp.id}
                          type="button"
                          className={activePass ? 'active' : ''}
                          title={rp.label}
                          onClick={() =>
                            onEdit(`切换渲染通道「${rp.label}」`, [
                              {
                                type: 'updateClip',
                                sequenceId: sequence.id,
                                clipId: selectedClip.id,
                                changes: { props: { renderPass: rp.id } },
                              },
                            ])
                          }
                        >
                          {rp.short}
                        </button>
                      );
                    })}
                  </div>
                  {onCaptureSpatialMultiPass && (
                    <>
                      <span className="stage-spatial-sep" />
                      <button
                        type="button"
                        className="stage-spatial-capture"
                        title="一键将当前机位拍出「构图彩图 + 深度图 Depth + 法线图 Normal」三通道参考资产送入创造画布"
                        onClick={() => onCaptureSpatialMultiPass(selectedClip)}
                      >
                        <Camera size={11} /> 拍彩图+深度
                      </button>
                    </>
                  )}
                  {onBakeSpatialVideo && (
                    <button
                      type="button"
                      className="stage-spatial-capture"
                      title="把当前 3D 摄像机运镜、人物动作、走线与环境直接录制成真实 MP4 预演视频送入画布，可直接用于动作迁移/视频换人/参考生视频"
                      onClick={() => onBakeSpatialVideo(selectedClip)}
                    >
                      <Clapperboard size={11} /> 录预演视频
                    </button>
                  )}
                  {onSpawnCameraShot && (
                    <button
                      type="button"
                      title="保留原镜头不变，以当前调好的机位视角在时间线末尾新添一镜（实现真「一景多机位」）"
                      onClick={() => onSpawnCameraShot(selectedClip)}
                    >
                      <Plus size={11} /> 新添此机位镜
                    </button>
                  )}
                </div>
              )}
              {!selectedClip.locked && !is3DStage && selectedClip.kind === 'code' && (
                <div
                  className="stage-spatial-bar"
                  role="toolbar"
                  aria-label="自定义 3D / 动态组件导演控制"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => e.stopPropagation()}
                >
                  {onOpenSpatialDirector && (
                    <>
                      <button
                        type="button"
                        className="stage-spatial-capture"
                        title="进入专属全屏「3D 导演棚」专注调度视角、参数与出片"
                        onClick={() => onOpenSpatialDirector(selectedClip)}
                      >
                        <Box size={11} /> 导演棚
                      </button>
                      <span className="stage-spatial-sep" />
                    </>
                  )}
                  {onCaptureSpatialMultiPass && (
                    <button
                      type="button"
                      className="stage-spatial-capture"
                      title="拍摄当前帧送入创造画布作为 AI 风格重绘参考图"
                      onClick={() => onCaptureSpatialMultiPass(selectedClip)}
                    >
                      <Camera size={11} /> 拍参考帧
                    </button>
                  )}
                  {onCaptureSpatialPair && (
                    <button
                      type="button"
                      className="stage-spatial-capture"
                      title="自动拍摄本镜开场与收尾两帧送入画布，直连首尾帧 AI 生视频"
                      onClick={() => onCaptureSpatialPair(selectedClip)}
                    >
                      <Film size={11} /> 拍首尾帧
                    </button>
                  )}
                  {onBakeSpatialVideo && (
                    <button
                      type="button"
                      className="stage-spatial-capture"
                      title="将当前 3D / 动态组件录制成真实 MP4 预演视频送入画布，用于动作迁移或参考生视频"
                      onClick={() => onBakeSpatialVideo(selectedClip)}
                    >
                      <Clapperboard size={11} /> 录此镜为视频
                    </button>
                  )}
                  {onDirectClipWithAgent && (
                    <>
                      <span className="stage-spatial-sep" />
                      <button
                        type="button"
                        title="在 Agent 对话中直接调度本组件的摄像机轨迹、人物走线或光影"
                        onClick={() => onDirectClipWithAgent(selectedClip)}
                      >
                        <Wand2 size={11} /> AI 调运镜
                      </button>
                    </>
                  )}
                </div>
              )}
              {!selectedClip.locked && !is3DStage && (
                <>
                  <span className="stage-rot-stem" aria-hidden="true" />
                  <button
                    type="button"
                    className="stage-rot-handle"
                    aria-label={`旋转「${selectedClip.name}」`}
                    title={`旋转 ${activeRot}°（拖拽旋转，按住 Shift 吸附 15°）`}
                    onPointerDown={(e) => beginRotate(e, selectedClip, selectedBox)}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <RotateCw size={8} />
                  </button>
                  {isLive && liveTransform?.isRotating && (
                    <div className="stage-rot-hud">{activeRot}°</div>
                  )}
                  <span
                    className="stage-handle nw"
                    onPointerDown={(e) => beginScale(e, selectedClip, -1, -1)}
                  />
                  <span
                    className="stage-handle ne"
                    onPointerDown={(e) => beginScale(e, selectedClip, 1, -1)}
                  />
                  <span
                    className="stage-handle sw"
                    onPointerDown={(e) => beginScale(e, selectedClip, -1, 1)}
                  />
                  <span
                    className="stage-handle se"
                    onPointerDown={(e) => beginScale(e, selectedClip, 1, 1)}
                  />
                </>
              )}
            </div>
          )}

          {editingClip && editingBox && (
            <textarea
              autoFocus
              className="stage-inline-editor"
              aria-label={`原地编辑 ${editingClip.name}`}
              value={editDraft}
              onChange={(e) => setEditDraft(e.target.value)}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              onBlur={() => commitInlineEdit(editingClip)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Escape') {
                  setEditingClipId(null);
                  return;
                }
                if (
                  ((e.metaKey || e.ctrlKey) && e.key === 'Enter') ||
                  (editingClip.kind === 'caption' && e.key === 'Enter' && !e.shiftKey)
                ) {
                  e.preventDefault();
                  commitInlineEdit(editingClip);
                }
              }}
              style={{
                left: Math.max(4, Math.min(stageW - Math.max(110, editingBox.width) - 4, editingBox.left)),
                top: Math.max(4, Math.min(stageH - Math.max(36, editingBox.height) - 4, editingBox.top)),
                width: Math.max(110, editingBox.width),
                height: Math.max(36, editingBox.height),
                fontSize: Math.max(
                  12,
                  Math.round(
                    (Number(editingClip.props.fontSize || (editingClip.kind === 'caption' ? 48 : 88)) / pxRatio) *
                      Number(editingClip.props.scale || 1),
                  ),
                ),
                textAlign: (editingClip.props.align as 'left' | 'center' | 'right') || 'center',
                color: String(editingClip.props.color || '#f4f0e8'),
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}
