import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Film,
  Pause,
  Play,
  RotateCcw,
  Scissors,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { durationOf, timecodeFrames } from '../../core/project';
import type { CompositeShot } from '../../core/storyboard';
import type { EditOperation, FontEntry, Project, Sequence } from '../../core/types';

interface CanvasAnimaticModalProps {
  project: Project;
  sequence: Sequence;
  shots: readonly CompositeShot[];
  fonts: FontEntry[];
  previewOrigin: string;
  initialShotIndex?: number;
  onClose: () => void;
  onEdit: (name: string, ops: EditOperation[]) => Promise<void>;
  onJumpToEdit: (clipId: string, startFrame: number) => void;
  onRegenerateShot: (shot: CompositeShot) => void;
}

// Use the same sandboxed Film player and frame clock as the editor. Never run project code in this window.
export function CanvasAnimaticModal(props: CanvasAnimaticModalProps) {
  const { previewOrigin, onClose, onEdit, onRegenerateShot, onJumpToEdit } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const iframe = useRef<HTMLIFrameElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const port = useRef<MessagePort | undefined>(undefined);
  const [snapshot, setSnapshot] = useState(() => ({
    project: props.project,
    sequence: props.sequence,
    shots: props.shots,
  }));
  const { project, sequence, shots } = snapshot;
  const total = React.useMemo(() => durationOf(sequence), [sequence]);
  const [frame, setFrame] = useState(() => shots[props.initialShotIndex ?? 0]?.start ?? 0);
  const [playing, setPlaying] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [saving, setSaving] = useState(false);
  const wantsPlayback = useRef(true);
  const cursor = useRef(frame);
  const current = useRef({ snapshot, fonts: props.fonts, muted });
  current.current = { snapshot, fonts: props.fonts, muted };
  const pending = project.revision !== props.project.revision;
  let left = 0,
    right = shots.length;
  while (left < right) {
    const mid = (left + right) >>> 1;
    if (shots[mid].start <= frame) left = mid + 1;
    else right = mid;
  }
  const position = left - 1;
  const shot = shots[Math.max(position, 0)];
  const active = !!shot && frame >= shot.start && frame < shot.start + shot.duration;
  const clip = shot?.anchorClip;
  const send = (type: string, data: Record<string, unknown> = {}) =>
    port.current?.postMessage({ source: 'cocraft-workbench', type, ...data });
  const jump = (target: number) => {
    const next = Math.min(total - 1, Math.max(0, Math.round(target)));
    cursor.current = next;
    setFrame(next);
    send('seek', { frame: next });
  };
  const pause = () => {
    wantsPlayback.current = false;
    send('pause');
    setPlaying(false);
  };
  function toggle() {
    if (playing) {
      pause();
      return;
    }
    if (frame >= total - 1) jump(0);
    wantsPlayback.current = true;
    send('play');
  }
  function load() {
    const {
      snapshot: { sequence: seq, project: p },
      fonts,
    } = current.current;
    setLoaded(false);
    // I/O marks belong to the editing loop. Reviewing the film must still reach the credits.
    const view = { ...seq, inFrame: null, outFrame: null };
    const start = Math.min(cursor.current, durationOf(view) - 1);
    send('load', {
      props: {
        project: { ...p, sequences: [view] },
        sequenceId: seq.id,
        mediaOrigin: previewOrigin,
        fonts: fonts.filter((f) => f.urlPath),
      },
      frame: start,
    });
  }
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  useLayoutEffect(() => {
    const origin = new URL(previewOrigin).origin;
    const receive = (e: MessageEvent) => {
      if (
        e.origin !== origin ||
        !iframe.current?.contentWindow ||
        e.source !== iframe.current.contentWindow ||
        e.data?.source !== 'cocraft-preview' ||
        e.data.event !== 'ready'
      )
        return;
      port.current?.close();
      const channel = new MessageChannel();
      port.current = channel.port1;
      channel.port1.onmessage = ({ data }) => {
        if (!data || data.source !== 'cocraft-preview' || port.current !== channel.port1) return;
        switch (data.event) {
          case 'ready':
            load();
            break;
          case 'loaded':
            if (data.revision !== current.current.snapshot.project.revision) return;
            setLoaded(true);
            send('mute', { muted: current.current.muted });
            if (wantsPlayback.current) send('play');
            break;
          case 'frame':
            if (Number.isSafeInteger(data.frame)) {
              cursor.current = data.frame;
              setFrame(data.frame);
            }
            break;
          case 'play':
            setPlaying(true);
            break;
          case 'pause':
            setPlaying(false);
            break;
          case 'ended':
            wantsPlayback.current = false;
            setPlaying(false);
            break;
          case 'error':
            pause();
            setError(String(data.message || '预览失败'));
            break;
        }
      };
      iframe.current.contentWindow.postMessage(
        { source: 'cocraft-workbench', type: 'init-channel' },
        origin,
        [channel.port2],
      );
    };
    window.addEventListener('message', receive);
    return () => {
      window.removeEventListener('message', receive);
      port.current?.close();
      port.current = undefined;
    };
  }, [previewOrigin, retry]);
  useEffect(() => {
    if (!playing && pending)
      setSnapshot({ project: props.project, sequence: props.sequence, shots: props.shots });
  }, [pending, playing, props.project, props.sequence, props.shots]);
  useEffect(() => {
    if (port.current) load();
  }, [snapshot]);
  useEffect(() => {
    if (loaded || error) return;
    const timer = setTimeout(() => setError('预览加载超时，请重试或检查素材'), 15000);
    return () => clearTimeout(timer);
  }, [loaded, error, retry, snapshot]);
  useEffect(() => {
    strip.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [position, active]);
  // Rendering the complete strip for every frame stalls scrubbing on long storyboards.
  const segments = React.useMemo(
    () =>
      shots.map((sh, i) => (
        <button
          key={sh.id}
          type="button"
          role="tab"
          aria-selected={active && i === position}
          aria-label={'镜头 ' + sh.index}
          className={
            'cc-animatic-seg ' + (active && i === position ? 'current' : i <= position ? 'past' : '')
          }
          style={{ flexGrow: Math.max(1, sh.duration) }}
          title={
            '镜头 ' +
            sh.index +
            ' · ' +
            sh.anchorClip.name +
            ' · ' +
            (sh.duration / sequence.fps).toFixed(2) +
            ' 秒'
          }
          onClick={() => jump(sh.start)}
        >
          <span className="cc-animatic-seg-fill" />
          <small>{String(sh.index).padStart(2, '0')}</small>
        </button>
      )),
    [shots, active, position, sequence.fps, total],
  );
  useLayoutEffect(() => {
    if (!active) return;
    const fill = strip.current?.querySelector<HTMLElement>('.current .cc-animatic-seg-fill');
    if (fill) fill.style.transform = 'scaleX(' + (frame - shot.start) / shot.duration + ')';
  }, [shot, frame, active]);
  if (!shot || !clip) return null;
  async function adopt(id: string) {
    pause();
    setSaving(true);
    try {
      await onEdit('切换镜头 ' + shot.index + ' 候选', [
        { type: 'switchClipTake', sequenceId: sequence.id, clipId: clip.id, takeId: id },
      ]);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }
  const previous = active ? position - 1 : position;
  const next = position + 1;
  const handleKey = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (!loaded || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code === 'Space') {
      e.preventDefault();
      toggle();
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const direction = e.key === 'ArrowLeft' ? -1 : 1;
      if (e.shiftKey || e.target instanceof HTMLInputElement) {
        pause();
        jump(frame + direction);
      } else {
        const target = shots[direction < 0 ? previous : next];
        if (target) jump(target.start);
      }
    }
  };
  return createPortal(
    <dialog
      className="cc-animatic-modal"
      ref={dialog}
      aria-label="分镜串播预览"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onKeyDown={handleKey}
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <header className="cc-animatic-head">
        <div className="cc-animatic-title">
          <Film size={14} />
          <b>串播分镜</b>
          <span className="cc-animatic-meta">
            {active ? '镜头 ' + shot.index + ' / ' + shots.length : '镜头外'}
            {pending ? ' · 暂停更新版本' : ''}
          </span>
        </div>
        <div className="cc-animatic-head-acts">
          {active && (clip.takes?.length || 0) > 1 && (
            <div className="cc-animatic-takes" role="group" aria-label="快速切换镜头候选">
              {clip.takes!.map((t, i) => (
                <button
                  type="button"
                  key={t.id}
                  className={clip.activeTakeId === t.id ? 'active' : ''}
                  aria-pressed={clip.activeTakeId === t.id}
                  disabled={shot.locked || pending || saving || clip.activeTakeId === t.id}
                  title={t.label}
                  onClick={() => void adopt(t.id)}
                >
                  {clip.activeTakeId === t.id && <Check size={9} />}T{i + 1}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            className="cc-animatic-btn"
            disabled={!active || pending || shot.locked}
            onClick={() => {
              onClose();
              onRegenerateShot(shot);
            }}
          >
            <Sparkles size={11} />
            重拍候选
          </button>
          <button
            type="button"
            className="cc-animatic-btn"
            disabled={pending}
            onClick={() => {
              onClose();
              onJumpToEdit(active ? clip.id : '', frame);
            }}
          >
            <Scissors size={11} />
            去精剪
          </button>
          <button type="button" className="cc-animatic-close" aria-label="关闭串播" onClick={onClose}>
            <X size={14} />
          </button>
        </div>
      </header>
      <div className="cc-animatic-stage">
        <iframe
          ref={iframe}
          key={retry}
          tabIndex={-1}
          src={previewOrigin + '/ui/preview.html'}
          title="分镜合成预览"
          sandbox="allow-scripts allow-same-origin"
          allow="autoplay"
        />
        {(!loaded || error) && (
          <div className="cc-review-status">
            {error || '正在加载成片…'}
            {error && (
              <button
                type="button"
                className="button"
                onClick={() => {
                  setLoaded(false);
                  setError('');
                  setRetry((v) => v + 1);
                }}
              >
                重试
              </button>
            )}
          </div>
        )}
      </div>
      <div className="cc-review-time">
        <span>{timecodeFrames(frame, sequence.fps)}</span>
        <input
          type="range"
          aria-label="串播进度"
          min={0}
          max={total - 1}
          step={1}
          value={frame}
          disabled={!loaded}
          onPointerDown={pause}
          onChange={(e) => {
            pause();
            jump(Number(e.target.value));
          }}
        />
        <span>{timecodeFrames(total, sequence.fps)}</span>
      </div>
      <footer className="cc-animatic-foot">
        <div className="cc-animatic-controls">
          <button
            type="button"
            className="cc-animatic-icon"
            aria-label="上一镜头"
            title="上一镜头（←）"
            disabled={previous < 0}
            onClick={() => jump(shots[previous].start)}
          >
            <ChevronLeft size={14} />
          </button>
          <button
            type="button"
            className="cc-animatic-play"
            disabled={!loaded}
            aria-label={playing ? '暂停串播' : '继续串播'}
            title="播放 / 暂停（空格）"
            onClick={toggle}
          >
            {playing ? <Pause size={14} /> : <Play size={14} />}
          </button>
          <button
            type="button"
            className="cc-animatic-icon"
            aria-label="下一镜头"
            title="下一镜头（→）"
            disabled={next >= shots.length}
            onClick={() => jump(shots[next].start)}
          >
            <ChevronRight size={14} />
          </button>
          <button
            type="button"
            className="cc-animatic-icon"
            title="从头串播"
            aria-label="从头串播"
            onClick={() => {
              jump(0);
              wantsPlayback.current = true;
              send('play');
            }}
          >
            <RotateCcw size={13} />
          </button>
          <button
            type="button"
            className="cc-animatic-icon"
            aria-label={muted ? '取消静音' : '静音'}
            onClick={() => {
              setMuted(!muted);
              send('mute', { muted: !muted });
            }}
          >
            {muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
          </button>
        </div>
        <div className="cc-animatic-strip" role="tablist" aria-label="分镜进度条" ref={strip}>
          {segments}
        </div>
      </footer>
    </dialog>,
    document.body,
  );
}
