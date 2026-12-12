import { newClip, uid } from './project';
import { computePrimaryTimelineShots } from './storyboard';
import { findTrackForClip, resolveSequenceTracks } from './tracks';
import type { Asset, EditOperation, Sequence } from './types';

export function visualDestinations(sequence: Sequence, asset: Asset) {
  const tracks = resolveSequenceTracks(sequence);
  const end = sequence.clips
    .filter((c) => c.track === 'visual')
    .reduce((t, c) => Math.max(t, c.start + c.duration), 0);
  const baseProblem = asset.offline
    ? '素材已离线'
    : asset.kind === 'video' && !(asset.duration * sequence.fps >= 1)
      ? '视频时长无效'
      : undefined;
  const choices = [
    {
      id: '',
      start: end,
      label: '追加新镜头',
      hint: '',
      problem:
        baseProblem ||
        (findTrackForClip({ track: 'visual' }, tracks)?.locked ? '主画面轨道已锁定' : undefined),
    },
  ];
  for (const shot of computePrimaryTimelineShots(sequence)) {
    // Replace the primary picture, never a featured title or a spanning overlay.
    const clip = shot.compositeClips.find((c) => c.id === shot.id && c.track === 'visual');
    if (!clip) continue;
    const seconds = Number((clip.duration / sequence.fps).toFixed(2));
    const problem =
      baseProblem ||
      (shot.locked || findTrackForClip(clip, tracks)?.locked
        ? '已锁定'
        : clip.assetId === asset.id
          ? '已采用'
          : clip.takes?.some((t) => t.assetId === asset.id)
            ? '已有此版本，请在镜头中切换'
            : asset.kind === 'video' && Math.floor(asset.duration * sequence.fps + 1e-6) < clip.duration
              ? '视频偏短，请追加新镜头'
              : undefined);
    choices.push({
      id: clip.id,
      start: clip.start,
      label: '镜头 ' + shot.index + ' · ' + seconds + ' 秒 · ' + (shot.scriptText || clip.name).slice(0, 24),
      hint:
        (asset.kind === 'video' && asset.duration * sequence.fps >= clip.duration + 1
          ? '取前 ' + seconds + ' 秒，'
          : '') + '保留原版、镜头时长和字幕',
      problem,
    });
  }
  return choices;
}

export function planVisualPlacement(sequence: Sequence, asset: Asset, clipId = '') {
  if (asset.kind !== 'video' && asset.kind !== 'image') throw new Error('请选择视频或图片');
  const choice = visualDestinations(sequence, asset).find((c) => c.id === clipId);
  if (!choice) throw new Error('目标镜头已更改，请重新选择');
  if (choice.problem) throw new Error(choice.problem);
  const clip = newClip(asset.kind, choice.start, asset.id);
  clip.name = asset.name;
  clip.duration =
    asset.kind === 'video' ? Math.floor(asset.duration * sequence.fps + 1e-6) : Math.round(5 * sequence.fps);
  const operation: EditOperation = clipId
    ? {
        type: 'addClipTake',
        sequenceId: sequence.id,
        clipId,
        activate: true,
        take: {
          id: uid('take'),
          assetId: asset.id,
          kind: asset.kind,
          sourceIn: 0,
          props: clip.props,
          label: String(asset.source?.modelName || asset.name),
          createdAt: new Date().toISOString(),
        },
      }
    : { type: 'addClip', sequenceId: sequence.id, clip };
  return { operation, clipId: clipId || clip.id, start: choice.start };
}
