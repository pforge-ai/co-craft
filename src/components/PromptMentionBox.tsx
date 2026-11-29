import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AudioLines, Film, Image as ImageIcon, Loader2, Sparkles } from 'lucide-react';
import {
  matchPromptAtTrigger,
  suggestDirectorPromptTemplates,
  type IndexedPromptRef,
} from '../core/promptRefs';
import type { CanvasGeneratorAction } from '../core/types';

export interface PromptMentionBoxProps {
  use: 'image' | 'video' | 'speech';
  action?: CanvasGeneratorAction;
  value: string;
  onChange: (next: string) => void;
  onCommit?: (next: string) => void;
  onRun?: () => void;
  refs: readonly IndexedPromptRef[];
  hasLastFrame?: boolean;
  placeholder?: string;
  rows?: number;
  ariaLabel?: string;
  compact?: boolean;
  showTemplates?: boolean;
  showPolish?: boolean;
  /** External request to insert a specific token at current caret (increment `seq` to trigger) */
  insertRequest?: { token: string; seq: number } | null;
  onHoverRef?: (nodeKey: string | null) => void;
}

export function PromptMentionBox({
  use,
  action,
  value,
  onChange,
  onCommit,
  onRun,
  refs,
  hasLastFrame = false,
  placeholder,
  rows = 3,
  ariaLabel = '提示词输入框',
  compact = false,
  showTemplates = true,
  showPolish = true,
  insertRequest,
  onHoverRef,
}: PromptMentionBoxProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [cursor, setCursor] = useState(value.length);
  const [focused, setFocused] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  const [polishing, setPolishing] = useState(false);
  const [polishError, setPolishError] = useState('');

  const atMatch = useMemo(() => {
    if (!focused || refs.length === 0) return null;
    const m = matchPromptAtTrigger(value, cursor);
    if (!m || dismissedAt === m.start) return null;
    return m;
  }, [focused, refs.length, value, cursor, dismissedAt]);

  const filteredRefs = useMemo(() => {
    if (!atMatch) return [];
    const q = atMatch.query.trim().toLowerCase();
    if (!q) return refs;
    return refs.filter(
      (r) =>
        r.shortLabel.toLowerCase().includes(q) ||
        r.token.toLowerCase().includes(q) ||
        r.label.toLowerCase().includes(q) ||
        (r.is3DPrevis && '3d预演'.includes(q)),
    );
  }, [atMatch, refs]);

  const showPopover = Boolean(atMatch && filteredRefs.length > 0);

  useEffect(() => {
    setActiveIdx(0);
  }, [atMatch?.query, filteredRefs.length]);

  // Support clicking an upstream chip outside the box to insert `@图1` / `@视频1` at caret
  const lastInsertSeq = useRef(0);
  useEffect(() => {
    if (!insertRequest || insertRequest.seq === lastInsertSeq.current) return;
    lastInsertSeq.current = insertRequest.seq;
    const el = textareaRef.current;
    const pos = el ? (el.selectionStart ?? value.length) : value.length;
    const end = el ? (el.selectionEnd ?? pos) : value.length;
    const before = value.slice(0, pos);
    const after = value.slice(end);
    const needLeadSpace = before.length > 0 && !/[\s，,。：:（(]$/.test(before);
    const needTrailSpace = after.length > 0 && !/^[\s，,。：:）)]/.test(after);
    const inserted = `${needLeadSpace ? ' ' : ''}${insertRequest.token}${needTrailSpace ? ' ' : ''}`;
    const next = `${before}${inserted}${after}`;
    const nextCaret = before.length + inserted.length;
    onChange(next);
    onCommit?.(next);
    setCursor(nextCaret);
    requestAnimationFrame(() => {
      const ta = textareaRef.current;
      if (ta) {
        ta.focus();
        ta.setSelectionRange(nextCaret, nextCaret);
      }
    });
  }, [insertRequest, value, onChange, onCommit]);

  const applyMention = (ref: IndexedPromptRef) => {
    if (!atMatch) return;
    const before = value.slice(0, atMatch.start);
    const after = value.slice(atMatch.end);
    const needTrailSpace = after.length === 0 || !/^[\s，,。：:]/.test(after);
    const insertText = `${ref.token}${needTrailSpace ? ' ' : ''}`;
    const next = `${before}${insertText}${after}`;
    const nextCaret = before.length + insertText.length;
    onChange(next);
    setCursor(nextCaret);
    setDismissedAt(null);
    onHoverRef?.(null);
    requestAnimationFrame(() => {
      const ta = textareaRef.current;
      if (ta) {
        ta.focus();
        ta.setSelectionRange(nextCaret, nextCaret);
      }
    });
  };

  const templates = useMemo(() => {
    if (!showTemplates || use === 'speech') return [];
    return suggestDirectorPromptTemplates({
      use,
      action,
      refs,
      hasLastFrame,
    });
  }, [showTemplates, use, action, refs, hasLastFrame]);

  const handlePolish = async () => {
    if (polishing || use === 'speech') return;
    setPolishing(true);
    setPolishError('');
    try {
      const res = await window.cocraft.call<{ prompt: string; modelName?: string }>('prompt.polish', {
        use,
        draft: value,
        refs: refs.map((r) => ({
          token: r.token,
          kind: r.kind,
          label: r.label,
          slot: r.slot,
          is3DPrevis: r.is3DPrevis,
        })),
      });
      if (res?.prompt) {
        onChange(res.prompt);
        onCommit?.(res.prompt);
      }
    } catch (err) {
      const msg = String(err)
        .replace(/^.*?Error:\s*/, '')
        .trim();
      setPolishError(msg || 'AI 润色失败，请检查文本模型配置');
    } finally {
      setPolishing(false);
    }
  };

  return (
    <div className={`pm-box ${compact ? 'compact' : ''}`}>
      <div className="pm-input-wrap">
        <textarea
          ref={textareaRef}
          className={compact ? 'cc-gen-prompt pm-textarea' : 'pm-textarea'}
          rows={rows}
          aria-label={ariaLabel}
          placeholder={
            placeholder ||
            (refs.length > 0
              ? `输入 @ 引用已连入的${refs.map((r) => r.shortLabel).slice(0, 3).join('/')}，或直接点下方快捷模板…`
              : use === 'video'
                ? '描述镜头动作、运镜与氛围…'
                : '描述画面主体、构图与光影风格…')
          }
          value={value}
          onFocus={(e) => {
            setFocused(true);
            setCursor(e.currentTarget.selectionStart ?? value.length);
          }}
          onBlur={() => {
            setTimeout(() => {
              setFocused(false);
              onHoverRef?.(null);
            }, 140);
            onCommit?.(value);
          }}
          onChange={(e) => {
            const nextVal = e.target.value;
            const pos = e.target.selectionStart ?? nextVal.length;
            setCursor(pos);
            setDismissedAt(null);
            setPolishError('');
            onChange(nextVal);
          }}
          onSelect={(e) => {
            setCursor(e.currentTarget.selectionStart ?? value.length);
          }}
          onKeyUp={(e) => {
            setCursor(e.currentTarget.selectionStart ?? value.length);
          }}
          onKeyDown={(e) => {
            if (showPopover) {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIdx((i) => (i + 1) % filteredRefs.length);
                return;
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIdx((i) => (i - 1 + filteredRefs.length) % filteredRefs.length);
                return;
              }
              if (e.key === 'Enter' || e.key === 'Tab') {
                e.preventDefault();
                const chosen = filteredRefs[activeIdx] || filteredRefs[0];
                if (chosen) applyMention(chosen);
                return;
              }
              if (e.key === 'Escape') {
                e.preventDefault();
                if (atMatch) setDismissedAt(atMatch.start);
                onHoverRef?.(null);
                return;
              }
            }
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && onRun) {
              e.preventDefault();
              onRun();
            }
          }}
        />

        {showPopover && (
          <div
            className="pm-popover"
            role="listbox"
            aria-label="引用已挂载素材"
            onMouseDown={(e) => e.preventDefault()}
          >
            <div className="pm-pop-head">选择要引用的素材</div>
            {filteredRefs.map((ref, idx) => (
              <button
                key={`${ref.kind}-${ref.index}-${ref.assetId || ref.nodeKey || idx}`}
                type="button"
                role="option"
                aria-selected={idx === activeIdx}
                className={`pm-pop-item ${idx === activeIdx ? 'active' : ''}`}
                onMouseEnter={() => {
                  setActiveIdx(idx);
                  onHoverRef?.(ref.nodeKey || null);
                }}
                onMouseLeave={() => onHoverRef?.(null)}
                onClick={() => applyMention(ref)}
              >
                <span className="pm-pop-thumb">
                  {ref.thumbSrc ? (
                    <img src={ref.thumbSrc} alt="" />
                  ) : ref.kind === 'video' ? (
                    <Film size={12} />
                  ) : ref.kind === 'audio' ? (
                    <AudioLines size={12} />
                  ) : (
                    <ImageIcon size={12} />
                  )}
                </span>
                <span className={`pm-pop-token kind-${ref.kind}`}>{ref.token}</span>
                <span className="pm-pop-label">{ref.label}</span>
                {ref.is3DPrevis && <span className="pm-pop-tag">3D预演</span>}
              </button>
            ))}
          </div>
        )}
      </div>

      {(templates.length > 0 || (showPolish && use !== 'speech')) && (
        <div className="pm-helper-row">
          <div className="pm-templates" role="group" aria-label="一键导演提示词模板">
            {templates.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                className="pm-tpl-chip"
                title={`${tpl.hint}\n\n${tpl.prompt}`}
                onClick={() => {
                  setPolishError('');
                  onChange(tpl.prompt);
                  onCommit?.(tpl.prompt);
                }}
              >
                {tpl.label}
              </button>
            ))}
          </div>
          {showPolish && use !== 'speech' && (
            <button
              type="button"
              className="pm-polish-btn"
              disabled={polishing}
              title="调用已配置的文本模型，结合当前挂载素材将想法润色为带 @ 引用的专业提示词"
              onClick={() => void handlePolish()}
            >
              {polishing ? <Loader2 size={10} className="pm-spin" /> : <Sparkles size={10} />}
              {polishing ? '润色中' : 'AI 润色'}
            </button>
          )}
        </div>
      )}

      {polishError && <div className="pm-polish-err">{polishError}</div>}
    </div>
  );
}
