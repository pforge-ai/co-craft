import { evaluateKeyframeTrack } from './keyframes';
import type { Clip } from './types';

const seconds = (value: unknown, fallback = 0) =>
  value === undefined || !Number.isFinite(Number(value)) ? fallback : Math.max(0, Number(value));

/** Resolve defaults before changing the kind or duration of the original clip. */
export function clipFades(clip: Clip, fps: number) {
  const length = clip.duration / Math.max(1, fps);
  const isAudio = clip.kind === 'audio';
  return {
    fadeIn: seconds(
      clip.props.fadeIn,
      isAudio ? Math.min(0.45, length * 0.18) : Math.min(0.05, length * 0.1),
    ),
    fadeOut: seconds(
      clip.props.fadeOut,
      isAudio ? Math.min(0.7, length * 0.22) : Math.min(0.05, length * 0.1),
    ),
    fadeInOffset: seconds(clip.props.fadeInOffset),
    fadeOutOffset: seconds(clip.props.fadeOutOffset),
  };
}

/** Keep the original slope when a cut falls inside a fade. No new fade at a plain cut. */
export function sliceFades(clip: Clip, from: number, duration: number, fps: number) {
  const old = clipFades(clip, fps);
  const left = from / fps;
  const right = (clip.duration - from - duration) / fps;
  const fadeIn = Math.max(0, old.fadeIn - left);
  const fadeOut = Math.max(0, old.fadeOut - right);
  return {
    fadeIn,
    fadeOut,
    fadeInOffset: fadeIn > 0 ? old.fadeInOffset + left : 0,
    fadeOutOffset: fadeOut > 0 ? old.fadeOutOffset + right : 0,
  };
}

export function evaluateClipAudioGainAtLocalFrame(clip: Clip, localFrame: number, fps: number) {
  const base = Math.max(
    0,
    evaluateKeyframeTrack(clip.keyframes?.volume, localFrame, Number(clip.props.volume ?? 1)),
  );
  if (base <= 0) return 0;
  const { fadeIn, fadeOut, fadeInOffset, fadeOutOffset } = clipFades(clip, fps);
  const gain = (frame: number, remaining: number, offset: number) =>
    remaining <= 0
      ? 1
      : Math.max(0, Math.min(1, (frame + offset * fps) / Math.max(1, (remaining + offset) * fps)));
  return (
    base *
    Math.min(gain(localFrame, fadeIn, fadeInOffset), gain(clip.duration - localFrame, fadeOut, fadeOutOffset))
  );
}
