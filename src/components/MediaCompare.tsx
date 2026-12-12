import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Modal } from './ui';
import { mediaUrl } from '../composition/Film';
import { VideoReceipt } from './VideoReceipt';
import { visualDestinations } from '../core/generatedVisual';
import type { Asset, Sequence } from '../core/types';

export interface CompareItem {
  id: string;
  label: string;
  asset?: Asset;
  offset?: number;
  speed?: number;
  preview?: React.ReactNode;
  generated?: boolean;
  use?: () => Promise<void>;
}

/** Two independent media sources share a clock in timeline seconds, including source trims. */
export function MediaCompare({
  items,
  origin,
  title,
  onClose,
  duration,
  placement,
}: {
  items: CompareItem[];
  origin: string;
  title: string;
  onClose: () => void;
  duration?: number;
  placement?: { sequence: Sequence; onPlace: (asset: Asset, clipId: string) => Promise<void> };
}) {
  const [ids, setIds] = useState(() => items.slice(0, 2).map((i) => i.id));
  const [time, setTime] = useState(0);
  const [error, setError] = useState('');
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sound, setSound] = useState('');
  const [targets, setTargets] = useState<Record<string, string>>({});
  const [solo, setSolo] = useState<number>();
  function changeView(side?: number) {
    pause();
    seek(0);
    setSound('');
    setError('');
    setSolo(side);
  }
  const videos = useRef<(HTMLVideoElement | null)[]>([]);
  const selected = (solo === undefined ? ids : [ids[solo]]).map((id) => items.find((i) => i.id === id)!);
  const destinations = React.useMemo(() => {
    const choices = new Map<string, ReturnType<typeof visualDestinations>>();
    if (placement)
      for (const it of items) {
        if (it.generated && it.asset && ids.includes(it.id))
          choices.set(it.id, visualDestinations(placement.sequence, it.asset));
      }
    return choices;
  }, [items, ids, placement?.sequence]);
  const audioSources = selected.flatMap((it, k) =>
    it?.asset?.kind === 'video' && it.asset.hasAudio !== false
      ? [{ id: it.id, label: selected.length === 1 ? '播放声音' : k ? '听右侧' : '听左侧' }]
      : [],
  );
  const end = Math.min(
    duration ?? Infinity,
    ...selected.map((i) =>
      i?.asset?.kind === 'video' ? (i.asset.duration - (i.offset || 0)) / (i.speed || 1) : Infinity,
    ),
  );
  const canPlay = selected.some((i) => i?.asset?.kind === 'video') && end > 0 && isFinite(end);
  const pause = () => {
    videos.current.forEach((v) => v?.pause());
    setPlaying(false);
  };
  const seek = (t: number) => {
    videos.current.forEach((v, k) => {
      if (v && selected[k]) v.currentTime = (selected[k].offset || 0) + t * (selected[k].speed || 1);
    });
    setTime(t);
  };
  useEffect(() => {
    if (!playing) return;
    let timer = 0;
    const tick = () => {
      const leader = videos.current.findIndex((v) => !!v);
      const master = videos.current[leader];
      if (!master || !selected[leader]) return;
      const t = (master.currentTime - (selected[leader].offset || 0)) / (selected[leader].speed || 1);
      if (master.ended || t >= end) {
        pause();
        seek(0);
        return;
      }
      videos.current.forEach((v, k) => {
        if (!v || k === leader || !selected[k] || v.seeking) return;
        const wanted = (selected[k].offset || 0) + t * (selected[k].speed || 1);
        if (Math.abs(v.currentTime - wanted) > 0.06) v.currentTime = wanted;
      });
      setTime(Math.max(0, t));
      timer = requestAnimationFrame(tick);
    };
    timer = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(timer);
  }, [playing, ids, end, solo]);
  async function apply(action: () => Promise<void>) {
    setBusy(true);
    pause();
    setError('');
    try {
      await action();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  const place = (asset: Asset) => {
    if (!placement) return null;
    const choices = destinations.get(asset.id)!;
    const target = targets[asset.id] || '';
    const dest = choices.find((c) => c.id === target);
    return (
      <div className="compare-place">
        {choices.length > 1 && (
          <select
            aria-label="放入分镜"
            value={target}
            onChange={(e) => setTargets({ ...targets, [asset.id]: e.target.value })}
          >
            {choices.map((c) => (
              <option key={c.id} value={c.id} disabled={!!c.problem}>
                {c.label}
                {c.problem ? ' · ' + c.problem : ''}
              </option>
            ))}
          </select>
        )}
        <button
          className="button"
          type="button"
          disabled={busy || !dest || !!dest.problem}
          onClick={() => apply(() => placement.onPlace(asset, target))}
        >
          {target ? '采用并保留原版' : '加入分镜'}
        </button>
        {(!dest || dest.problem || dest.hint) && (
          <small>{dest?.problem || dest?.hint || '请重新选择镜头'}</small>
        )}
      </div>
    );
  };
  return createPortal(
    <div
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <Modal
        wide
        title={title}
        subtitle={selected.length === 1 ? '预览生成结果' : '同步预览至较短片尾'}
        onClose={onClose}
      >
        <div className="compare-pair">
          {selected.map(
            (it, k) =>
              it && (
                <section key={k}>
                  <div className="compare-source">
                    <select
                      disabled={busy || solo !== undefined}
                      aria-label={k ? '右侧候选' : '左侧候选'}
                      value={it.id}
                      onChange={(e) => {
                        pause();
                        seek(0);
                        setError('');
                        setSound('');
                        const next = [...ids];
                        next[k] = e.target.value;
                        setIds(next);
                      }}
                    >
                      {items.map((x) => (
                        <option key={x.id} value={x.id} disabled={x.id === ids[1 - k]}>
                          {x.label}
                        </option>
                      ))}
                    </select>
                    {ids.length > 1 && (
                      <button
                        className="text-button"
                        onClick={() => changeView(solo === undefined ? k : undefined)}
                      >
                        {solo === undefined ? '单独看' : '返回对比'}
                      </button>
                    )}
                  </div>
                  <div className="compare-frame">
                    {it.asset?.kind === 'video' ? (
                      <video
                        key={it.id}
                        muted={sound !== it.id}
                        playsInline
                        preload="auto"
                        src={mediaUrl(origin, it.asset.id)}
                        ref={(v) => {
                          videos.current[k] = v;
                        }}
                        onLoadedMetadata={(e) => {
                          e.currentTarget.currentTime = it.offset || 0;
                          e.currentTarget.playbackRate = it.speed || 1;
                        }}
                        onError={() => setError('无法播放，请检查素材是否在线')}
                      />
                    ) : it.asset?.kind === 'image' ? (
                      <img src={mediaUrl(origin, it.asset.id)} alt={it.label} />
                    ) : (
                      it.preview
                    )}
                  </div>
                  {it.asset && <VideoReceipt asset={it.asset} />}
                  {it.generated && it.asset && place(it.asset)}
                  {it.use && (
                    <button className="button" disabled={busy} onClick={() => apply(it.use!)}>
                      采用此版本
                    </button>
                  )}
                </section>
              ),
          )}
        </div>
        {canPlay && (
          <div className="compare-controls">
            <button
              type="button"
              className="button primary"
              onClick={async () => {
                if (playing) {
                  pause();
                  return;
                }
                try {
                  if (time >= end - 0.02) seek(0);
                  await Promise.all(videos.current.map((v) => v?.play()));
                  setPlaying(true);
                } catch {
                  pause();
                  setError('播放失败，请检查素材');
                }
              }}
            >
              {playing ? '暂停' : selected.length === 1 ? '播放' : '同步播放'}
            </button>
            {!!audioSources.length && (
              <select aria-label="预览声音" value={sound} onChange={(e) => setSound(e.target.value)}>
                <option value="">静音</option>
                {audioSources.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            )}
            <input
              type="range"
              aria-label="对比进度"
              min={0}
              max={end}
              value={time}
              step={0.01}
              onChange={(e) => {
                pause();
                seek(Number(e.target.value));
              }}
            />
            <span>
              {time.toFixed(2)} / {end.toFixed(2)} s
            </span>
          </div>
        )}
        {error && <p className="error-copy">{error}</p>}
      </Modal>
    </div>,
    document.body,
  );
}
