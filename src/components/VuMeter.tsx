import React, { useEffect, useMemo, useRef } from 'react';
import type { Asset, Project, Sequence } from '../core/types';
import { isClipTrackActive } from '../core/tracks';
import { evaluateClipAudioGainAtLocalFrame } from '../core/nle';
import type { PlayheadClock } from '../lib/playheadClock';

export interface VuMeterProps {
  project: Project;
  sequence: Sequence;
  playheadClock?: PlayheadClock;
  frame?: number;
  playing: boolean;
  muted?: boolean;
  compact?: boolean;
  className?: string;
}

const MIN_DB = -48;
const PEAK_HOLD_MS = 850;
const PEAK_DECAY_PER_SEC = 0.55;

function sampleWaveform(waveform: readonly number[], exactIdx: number): number {
  const len = waveform.length;
  if (!len) return 0;
  const clamped = Math.max(0, Math.min(len - 1, exactIdx));
  const lo = Math.floor(clamped);
  const hi = Math.min(len - 1, lo + 1);
  const frac = clamped - lo;
  const a = waveform[lo] || 0;
  const b = waveform[hi] || 0;
  return a + (b - a) * frac;
}

function linearToDb(level: number): number {
  if (level <= 0.0025) return -Infinity;
  return Math.max(MIN_DB, Math.min(3, 20 * Math.log10(level)));
}

function dbToNorm(db: number): number {
  if (!Number.isFinite(db) || db <= MIN_DB) return 0;
  return Math.max(0, Math.min(1, (db - MIN_DB) / -MIN_DB));
}

function computeStereoLevelsAtFrame(
  sequence: Sequence,
  assetsById: Map<string, Asset>,
  frame: number,
): { left: number; right: number } {
  const fps = Math.max(1, sequence.fps || 30);
  let sumSqL = 0;
  let sumSqR = 0;

  for (const clip of sequence.clips) {
    if (clip.kind !== 'audio' && clip.kind !== 'video') continue;
    if (frame < clip.start || frame >= clip.start + clip.duration) continue;
    if (clip.muted) continue;
    if (clip.kind === 'video' && (sequence.mutedVideoAudio || clip.props.freezeFrame !== undefined)) continue;
    if (!isClipTrackActive(sequence, clip)) continue;

    const asset = clip.assetId ? assetsById.get(clip.assetId) : undefined;
    if (clip.kind === 'video' && asset && asset.hasAudio === false) continue;

    const localFrame = frame - clip.start;
    const gain = evaluateClipAudioGainAtLocalFrame(clip, localFrame, fps);
    if (gain <= 0.0005) continue;

    const rate =
      Number(clip.props.playbackRate ?? 1) > 0
        ? Math.max(0.25, Math.min(4, Number(clip.props.playbackRate ?? 1)))
        : 1;

    let rawL = 0;
    let rawR = 0;
    const wave = asset?.waveform;
    if (wave && wave.length > 0) {
      const assetFrames = Math.max(1, (asset.duration || clip.duration / fps) * fps);
      const srcFrame = clip.sourceIn + localFrame * rate;
      const exactIdx = (srcFrame / assetFrames) * (wave.length - 1);
      const baseL = sampleWaveform(wave, exactIdx);
      const baseR = sampleWaveform(wave, exactIdx + 0.35);
      // Subtle deterministic micro-modulation at sub-window cadence for natural RMS feel
      const microL = 0.92 + 0.14 * Math.abs(Math.sin(frame * 1.37 + clip.start * 0.19));
      const microR = 0.92 + 0.14 * Math.abs(Math.cos(frame * 1.29 + clip.start * 0.23));
      rawL = baseL * microL;
      rawR = baseR * microR;
    } else {
      // Fallback envelope when waveform array is not yet extracted
      const pulse = 0.28 + 0.14 * Math.abs(Math.sin(frame * 0.73 + clip.start));
      rawL = pulse;
      rawR = pulse * 0.96;
    }

    const pan = Math.max(-1, Math.min(1, Number(clip.props.pan ?? 0)));
    const panL = pan > 0 ? 1 - pan : 1;
    const panR = pan < 0 ? 1 + pan : 1;
    const levelL = rawL * gain * panL;
    const levelR = rawR * gain * panR;

    sumSqL += levelL * levelL;
    sumSqR += levelR * levelR;
  }

  return {
    left: Math.min(1.45, Math.sqrt(sumSqL)),
    right: Math.min(1.45, Math.sqrt(sumSqR)),
  };
}

/**
 * Zero-re-render stereo horizontal VU meter driven by PlayheadClock + requestAnimationFrame.
 * Computes deterministic RMS/Peak dB directly from active clip waveforms, volume keyframes,
 * and fade envelopes without touching WebAudio MediaElementSource inside sandboxed iframes.
 */
export const VuMeter = React.memo(function VuMeter({
  project,
  sequence,
  playheadClock,
  frame = 0,
  playing,
  muted = false,
  compact = false,
  className = '',
}: VuMeterProps) {
  const maskLRef = useRef<HTMLDivElement>(null);
  const maskRRef = useRef<HTMLDivElement>(null);
  const peakLRef = useRef<HTMLDivElement>(null);
  const peakRRef = useRef<HTMLDivElement>(null);
  const dbTextRef = useRef<HTMLSpanElement>(null);

  const assetsById = useMemo(() => new Map(project.assets.map((a) => [a.id, a])), [project.assets]);

  const stateRef = useRef({
    sequence,
    assetsById,
    playing,
    muted,
    frame: playheadClock ? playheadClock.get() : frame,
    smoothL: 0,
    smoothR: 0,
    peakNormL: 0,
    peakNormR: 0,
    peakHoldUntilL: 0,
    peakHoldUntilR: 0,
    lastDbText: '-∞',
    lastHot: false,
    rafId: 0,
    lastTs: 0,
  });

  stateRef.current.sequence = sequence;
  stateRef.current.assetsById = assetsById;
  stateRef.current.playing = playing;
  stateRef.current.muted = muted;
  if (!playheadClock) {
    stateRef.current.frame = frame;
  }

  useEffect(() => {
    const st = stateRef.current;

    const applyDom = () => {
      const dbL = linearToDb(st.smoothL);
      const dbR = linearToDb(st.smoothR);
      const normL = dbToNorm(dbL);
      const normR = dbToNorm(dbR);

      if (maskLRef.current) {
        maskLRef.current.style.transform = `scaleX(${(1 - normL).toFixed(4)})`;
      }
      if (maskRRef.current) {
        maskRRef.current.style.transform = `scaleX(${(1 - normR).toFixed(4)})`;
      }

      if (peakLRef.current) {
        peakLRef.current.style.left = `${(st.peakNormL * 100).toFixed(2)}%`;
        peakLRef.current.style.opacity = st.peakNormL > 0.01 ? '1' : '0';
        peakLRef.current.dataset.clip = st.peakNormL >= 0.9375 ? 'true' : 'false';
      }
      if (peakRRef.current) {
        peakRRef.current.style.left = `${(st.peakNormR * 100).toFixed(2)}%`;
        peakRRef.current.style.opacity = st.peakNormR > 0.01 ? '1' : '0';
        peakRRef.current.dataset.clip = st.peakNormR >= 0.9375 ? 'true' : 'false';
      }

      const maxDb = Math.max(dbL, dbR);
      const nextText = !Number.isFinite(maxDb) || maxDb <= MIN_DB + 0.5 ? '-∞' : `${Math.round(maxDb)} dB`;
      const isHot = Number.isFinite(maxDb) && maxDb > -3;
      if (dbTextRef.current) {
        if (nextText !== st.lastDbText) {
          st.lastDbText = nextText;
          dbTextRef.current.textContent = nextText;
        }
        if (isHot !== st.lastHot) {
          st.lastHot = isHot;
          dbTextRef.current.dataset.hot = isHot ? 'true' : 'false';
        }
      }
    };

    const tick = (ts: number) => {
      st.rafId = 0;
      const dtSec = st.lastTs > 0 ? Math.min(0.1, Math.max(0.001, (ts - st.lastTs) / 1000)) : 1 / 60;
      st.lastTs = ts;

      let targetL = 0;
      let targetR = 0;
      if (st.playing && !st.muted) {
        const currentFrame = playheadClock ? playheadClock.get() : st.frame;
        const levels = computeStereoLevelsAtFrame(st.sequence, st.assetsById, currentFrame);
        targetL = levels.left;
        targetR = levels.right;
      }

      const attack = 1 - Math.exp(-dtSec * 28);
      const release = 1 - Math.exp(-dtSec * 9.5);
      st.smoothL += (targetL - st.smoothL) * (targetL > st.smoothL ? attack : release);
      st.smoothR += (targetR - st.smoothR) * (targetR > st.smoothR ? attack : release);

      if (st.smoothL < 0.0015) st.smoothL = 0;
      if (st.smoothR < 0.0015) st.smoothR = 0;

      const normL = dbToNorm(linearToDb(st.smoothL));
      const normR = dbToNorm(linearToDb(st.smoothR));

      if (normL >= st.peakNormL) {
        st.peakNormL = normL;
        st.peakHoldUntilL = ts + PEAK_HOLD_MS;
      } else if (ts > st.peakHoldUntilL) {
        st.peakNormL = Math.max(normL, st.peakNormL - PEAK_DECAY_PER_SEC * dtSec);
      }

      if (normR >= st.peakNormR) {
        st.peakNormR = normR;
        st.peakHoldUntilR = ts + PEAK_HOLD_MS;
      } else if (ts > st.peakHoldUntilR) {
        st.peakNormR = Math.max(normR, st.peakNormR - PEAK_DECAY_PER_SEC * dtSec);
      }

      if (st.peakNormL < 0.004) st.peakNormL = 0;
      if (st.peakNormR < 0.004) st.peakNormR = 0;

      applyDom();

      const stillActive =
        (st.playing && !st.muted) ||
        st.smoothL > 0 ||
        st.smoothR > 0 ||
        st.peakNormL > 0 ||
        st.peakNormR > 0;
      if (stillActive) {
        st.rafId = requestAnimationFrame(tick);
      } else {
        st.lastTs = 0;
      }
    };

    const ensureLoop = () => {
      if (!st.rafId) {
        st.rafId = requestAnimationFrame(tick);
      }
    };

    ensureLoop();

    const unsub = playheadClock
      ? playheadClock.subscribe((f) => {
          st.frame = f;
          if (st.playing && !st.muted) ensureLoop();
        })
      : undefined;

    return () => {
      unsub?.();
      if (st.rafId) {
        cancelAnimationFrame(st.rafId);
        st.rafId = 0;
      }
    };
  }, [playheadClock, playing, muted]);

  return (
    <div
      className={`vu-meter ${compact ? 'compact' : ''} ${muted ? 'is-muted' : ''} ${className}`.trim()}
      role="meter"
      aria-label="主输出立体声电平表"
      title={muted ? '监听已静音' : '主输出 L / R 实时电平表（绿 -48..-12dB / 琥珀 -12..-3dB / 红 >-3dB 削波预警）'}
    >
      <div className="vu-channels">
        <div className="vu-row">
          <span className="vu-ch-label">L</span>
          <div className="vu-track">
            <div className="vu-bar-bg" />
            <div className="vu-bar-mask" ref={maskLRef} style={{ transform: 'scaleX(1)' }} />
            <div className="vu-peak" ref={peakLRef} style={{ left: '0%', opacity: 0 }} />
          </div>
        </div>
        <div className="vu-row">
          <span className="vu-ch-label">R</span>
          <div className="vu-track">
            <div className="vu-bar-bg" />
            <div className="vu-bar-mask" ref={maskRRef} style={{ transform: 'scaleX(1)' }} />
            <div className="vu-peak" ref={peakRRef} style={{ left: '0%', opacity: 0 }} />
          </div>
        </div>
      </div>
      <span className="vu-db" ref={dbTextRef} data-hot="false">
        -∞
      </span>
    </div>
  );
});
