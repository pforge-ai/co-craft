import React, { useEffect, useState } from 'react';
import { durationOf } from '../core/project';
import type { Clip, Project, Sequence } from '../core/types';

const length = (s: Sequence) => (s.clips.length ? (durationOf(s) / s.fps).toFixed(2) + ' 秒' : '0 秒');
function content(c: Clip) {
  const { id, parentClipId, ...value } = c;
  return JSON.stringify(value);
}

export function TrialReview({
  sequence,
  project,
  onAction,
  busy,
}: {
  sequence: Sequence;
  project: Project;
  busy: boolean;
  onAction: (action: 'original' | 'adopt' | 'preview' | 'copy') => void;
}) {
  const [source, setSource] = useState<Sequence>();
  const revision = sequence.forkedAtRevision;
  useEffect(() => {
    let current = true;
    setSource(undefined);
    if (revision != null)
      void window.cocraft
        .call<Project>('project.snapshot', { revision })
        .then((p) => {
          if (current && p.id === project.id)
            setSource(p.sequences.find((s) => s.id === sequence.parentSequenceId));
        })
        .catch(() => {});
    return () => {
      current = false;
    };
  }, [revision, sequence.parentSequenceId, project.id]);
  const changes: string[] = [];
  if (source) {
    const remaining = new Map(source.clips.map((c) => [c.id, c]));
    for (const clip of sequence.clips) {
      const original = remaining.get(clip.parentClipId || '');
      if (original) remaining.delete(original.id);
      if (!original || content(original) !== content(clip))
        changes.push(
          (original ? '调整' : '新增') + '「' + clip.name + '」' + (clip.track === 'audio' ? ' · 声音' : ''),
        );
    }
    for (const clip of remaining.values()) changes.push('移除「' + clip.name + '」');
    if (
      JSON.stringify([source.mutedTracks, source.mutedVideoAudio, source.soloTracks, source.tracks]) !==
      JSON.stringify([sequence.mutedTracks, sequence.mutedVideoAudio, sequence.soloTracks, sequence.tracks])
    )
      changes.push('轨道或静音设置变化');
  }
  const parent = project.sequences.find((s) => s.id === sequence.parentSequenceId);
  return (
    <details className="trial-review">
      <summary>
        查看试剪 · {source ? length(source) + ' → ' : ''}
        {length(sequence)}
        {source && ' · ' + changes.length + ' 处片段或轨道改动'}
      </summary>
      <div>
        <p>与{source ? '「' + source.name + '」v' + revision : '原版'}比较，采用后原版仍会保留。</p>
        {source ? changes.map((c, i) => <div key={i}>{c}</div>) : '未取得原版快照，请在时间线核对。'}
        <div className="trial-actions">
          <button type="button" onClick={() => onAction('preview')}>
            播放试剪
          </button>
          <button type="button" disabled={!parent || busy} onClick={() => onAction('original')}>
            回到原版
          </button>
          <button type="button" disabled={busy} onClick={() => onAction('copy')}>
            另存版本
          </button>
          <button type="button" disabled={busy} onClick={() => onAction('adopt')}>
            采用为主片
          </button>
        </div>
      </div>
    </details>
  );
}
