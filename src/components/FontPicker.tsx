import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Loader2, Search, Type, Upload, X } from 'lucide-react';
import type { FontCategory, FontEntry, FontSource } from '../core/types';
import { FONT_CATEGORY_LABELS, resolveFontFamilyCss } from '../core/fonts';
import './FontPicker.css';

export interface FontPickerProps {
  value: string;
  fonts: readonly FontEntry[];
  disabled?: boolean;
  onChange: (family: string) => void;
  onImportFont?: () => Promise<FontEntry | null>;
}

const CATEGORY_ORDER: readonly (FontCategory | 'all')[] = [
  'all',
  'sans',
  'serif',
  'display',
  'handwriting',
  'mono',
];

const SOURCE_BADGE_LABELS: Record<FontSource, string> = {
  builtin: '内置',
  custom: '自定义',
  system: '系统',
};

const GROUP_SECTIONS: readonly { source: FontSource; title: string }[] = [
  { source: 'builtin', title: '内置精选' },
  { source: 'custom', title: '已导入字体' },
  { source: 'system', title: '系统字体' },
];

export function FontPicker({ value, fonts, disabled = false, onChange, onImportFont }: FontPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<FontCategory | 'all'>('all');
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [focusedIndex, setFocusedIndex] = useState(-1);
  const [popoverStyle, setPopoverStyle] = useState<React.CSSProperties>({});

  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const normalizedValue = (value || 'sans').trim();

  const currentEntry = useMemo(() => {
    const lower = normalizedValue.toLowerCase();
    return fonts.find((f) => f.family.toLowerCase() === lower);
  }, [fonts, normalizedValue]);

  const filteredGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matches = fonts.filter((entry) => {
      if (category !== 'all' && entry.category !== category) return false;
      if (!q) return true;
      const catLabel = FONT_CATEGORY_LABELS[entry.category] || '';
      return (
        entry.name.toLowerCase().includes(q) ||
        entry.family.toLowerCase().includes(q) ||
        (entry.previewSample?.toLowerCase().includes(q) ?? false) ||
        catLabel.toLowerCase().includes(q)
      );
    });

    return GROUP_SECTIONS.map((section) => ({
      ...section,
      items: matches.filter((entry) => entry.source === section.source),
    })).filter((group) => group.items.length > 0);
  }, [fonts, query, category]);

  const flatItems = useMemo(
    () => filteredGroups.flatMap((group) => group.items),
    [filteredGroups],
  );

  const updatePopoverPosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const popoverWidth = Math.max(296, Math.min(340, rect.width + 64));
    const estimatedHeight = 408;
    const margin = 8;

    const spaceBelow = window.innerHeight - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const openUpward = spaceBelow < 260 && spaceAbove > spaceBelow;

    const maxHeight = Math.max(
      200,
      Math.min(estimatedHeight, (openUpward ? spaceAbove : spaceBelow) - 6),
    );

    let left = rect.right - popoverWidth;
    if (left < margin) left = rect.left;
    if (left + popoverWidth > window.innerWidth - margin) {
      left = Math.max(margin, window.innerWidth - popoverWidth - margin);
    }

    const nextStyle: React.CSSProperties = {
      width: `${popoverWidth}px`,
      maxHeight: `${maxHeight}px`,
      left: `${Math.round(left)}px`,
    };
    if (openUpward) {
      nextStyle.bottom = `${Math.round(window.innerHeight - rect.top + 5)}px`;
    } else {
      nextStyle.top = `${Math.round(rect.bottom + 5)}px`;
    }
    setPopoverStyle(nextStyle);
  }, []);

  useEffect(() => {
    if (!open) return;
    updatePopoverPosition();
    setImportError(null);
    setFocusedIndex(-1);

    const rafId = window.requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      setOpen(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    const handleReposition = () => updatePopoverPosition();

    window.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open, updatePopoverPosition]);

  const handleSelect = useCallback(
    (entry: FontEntry) => {
      onChange(entry.family);
      setOpen(false);
    },
    [onChange],
  );

  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (!flatItems.length) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setFocusedIndex((prev) => (prev + 1) % flatItems.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setFocusedIndex((prev) => (prev <= 0 ? flatItems.length - 1 : prev - 1));
    } else if (event.key === 'Enter' && focusedIndex >= 0 && focusedIndex < flatItems.length) {
      event.preventDefault();
      handleSelect(flatItems[focusedIndex]);
    }
  };

  const handleImportClick = async () => {
    if (!onImportFont || importing) return;
    setImporting(true);
    setImportError(null);
    try {
      const imported = await onImportFont();
      if (imported) {
        onChange(imported.family);
        setOpen(false);
      }
    } catch (err) {
      setImportError(err instanceof Error ? err.message : '字体导入失败');
    } finally {
      setImporting(false);
    }
  };

  const triggerLabel = currentEntry?.name || normalizedValue;
  const triggerSource: FontSource = currentEntry?.source || 'system';
  const triggerFontCss = resolveFontFamilyCss(currentEntry?.family || normalizedValue);

  let runningFlatIdx = -1;

  return (
    <div className="fp-root">
      <button
        ref={triggerRef}
        type="button"
        className={`fp-trigger ${open ? 'open' : ''}`}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={triggerLabel}
        onClick={() => {
          if (disabled) return;
          setOpen((prev) => !prev);
        }}
      >
        <span className="fp-trigger-main">
          <span className="fp-trigger-label" style={{ fontFamily: triggerFontCss }}>
            {triggerLabel}
          </span>
          <span className={`fp-badge fp-badge-${triggerSource}`}>
            {SOURCE_BADGE_LABELS[triggerSource]}
          </span>
        </span>
        <ChevronDown size={13} className="fp-chevron" />
      </button>

      {open &&
        createPortal(
          <div
            ref={popoverRef}
            className="fp-popover"
            style={popoverStyle}
            role="dialog"
            aria-label="字体选择器"
          >
            <div className="fp-search-wrap">
              <Search size={12} className="fp-search-icon" />
              <input
                ref={searchInputRef}
                type="text"
                className="fp-search-input"
                placeholder="搜索字体名称、分类或风格..."
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setFocusedIndex(-1);
                }}
                onKeyDown={handleSearchKeyDown}
              />
              {query && (
                <button
                  type="button"
                  className="fp-search-clear"
                  aria-label="清空搜索"
                  onClick={() => {
                    setQuery('');
                    searchInputRef.current?.focus();
                  }}
                >
                  <X size={11} />
                </button>
              )}
            </div>

            <div className="fp-cats" role="tablist" aria-label="字体分类">
              {CATEGORY_ORDER.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  role="tab"
                  aria-selected={category === cat}
                  className={`fp-cat-pill ${category === cat ? 'active' : ''}`}
                  onClick={() => {
                    setCategory(cat);
                    setFocusedIndex(-1);
                  }}
                >
                  {FONT_CATEGORY_LABELS[cat]}
                </button>
              ))}
            </div>

            <div className="fp-list" role="listbox" aria-label="可用字体列表">
              {filteredGroups.length === 0 ? (
                <div className="fp-empty">
                  <Type size={16} />
                  <span>未找到匹配的字体</span>
                </div>
              ) : (
                filteredGroups.map((group) => (
                  <div key={group.source} className="fp-group">
                    <div className="fp-group-header">
                      <span>{group.title}</span>
                      <span className="fp-group-count">{group.items.length}</span>
                    </div>
                    {group.items.map((entry) => {
                      runningFlatIdx += 1;
                      const itemIdx = runningFlatIdx;
                      const isSelected = entry.family.toLowerCase() === normalizedValue.toLowerCase();
                      const isFocused = itemIdx === focusedIndex;
                      const previewCss = resolveFontFamilyCss(entry.family);
                      const sample = entry.previewSample || entry.family;
                      const scopeTag =
                        entry.source === 'custom'
                          ? entry.scope === 'project'
                            ? '工程'
                            : '个人'
                          : null;

                      return (
                        <button
                          key={entry.id}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          className={`fp-item ${isSelected ? 'selected' : ''} ${isFocused ? 'focused' : ''}`}
                          onMouseEnter={() => setFocusedIndex(itemIdx)}
                          onClick={() => handleSelect(entry)}
                        >
                          <span className="fp-item-body">
                            <span className="fp-item-name" style={{ fontFamily: previewCss }}>
                              {entry.name}
                            </span>
                            <span className="fp-item-sample" style={{ fontFamily: previewCss }}>
                              {sample}
                            </span>
                          </span>
                          <span className="fp-item-meta">
                            {scopeTag && <span className="fp-item-tag">{scopeTag}</span>}
                            {isSelected && <Check size={13} className="fp-check" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ))
              )}
            </div>

            {importError && <div className="fp-error">{importError}</div>}

            {onImportFont && (
              <div className="fp-footer">
                <button
                  type="button"
                  className="fp-import-btn"
                  disabled={importing}
                  onClick={() => void handleImportClick()}
                >
                  {importing ? (
                    <>
                      <Loader2 size={12} className="fp-spin" />
                      <span>正在导入字体...</span>
                    </>
                  ) : (
                    <>
                      <Upload size={12} />
                      <span>导入本地字体 (.ttf / .otf / .woff2)</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
