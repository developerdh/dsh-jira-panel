import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';

/**
 * Copies text to the clipboard with a legacy execCommand fallback for restricted webviews.
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback
  }
  try {
    if (typeof document === 'undefined') return false;
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    ta.style.pointerEvents = 'none';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

function resolvePortalContainer(anchorEl: HTMLElement | null): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const openDialog = anchorEl?.closest('dialog[open]') as HTMLElement | null;
  return openDialog ?? document.body;
}

/**
 * Returns true only when a scroll event's target can actually move `anchorEl`
 * (root viewport/document or an ancestor container of `anchorEl`).
 * Ignores unrelated sibling scroll containers such as the main chat stream.
 */
export function isScrollAffectingAnchor(
  target: EventTarget | null,
  anchorEl: HTMLElement | null,
): boolean {
  if (!anchorEl || !target) return false;
  if (typeof window !== 'undefined' && target === window) return true;
  if (
    typeof document !== 'undefined' &&
    (target === document || target === document.documentElement || target === document.body)
  ) {
    return true;
  }
  if (typeof Node !== 'undefined') {
    return target instanceof Node && target.contains(anchorEl);
  }
  const maybeNode = target as { contains?: (node: unknown) => boolean };
  return typeof maybeNode.contains === 'function' && maybeNode.contains(anchorEl);
}

export interface JiraTooltipProps {
  content: string | null | undefined;
  side?: 'top' | 'bottom';
  keepOnClick?: boolean;
  className?: string;
  children: ReactNode;
}

/**
 * Custom styled floating tooltip replacing native HTML `title` attributes.
 * Portaled into the nearest open `<dialog>` or `document.body` so overflow containers never clip it.
 */
export function JiraTooltip(props: JiraTooltipProps) {
  const { content, side = 'top', keepOnClick = false, className, children } = props;
  const anchorRef = useRef<HTMLSpanElement>(null);
  const tooltipRef = useRef<HTMLSpanElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; ready: boolean }>({
    top: 0,
    left: 0,
    ready: false,
  });

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const updatePosition = useCallback(() => {
    const anchorEl = anchorRef.current;
    const tipEl = tooltipRef.current;
    if (!anchorEl || !tipEl || typeof window === 'undefined') return;

    const anchor = anchorEl.getBoundingClientRect();
    const tip = tipEl.getBoundingClientRect();
    const gap = 7;
    const pad = 8;

    let placed: 'top' | 'bottom' = side;
    if (side === 'top' && anchor.top < tip.height + gap + pad) {
      placed = 'bottom';
    } else if (
      side === 'bottom' &&
      window.innerHeight - anchor.bottom < tip.height + gap + pad &&
      anchor.top > window.innerHeight - anchor.bottom
    ) {
      placed = 'top';
    }

    const rawTop = placed === 'top' ? anchor.top - tip.height - gap : anchor.bottom + gap;
    const top = Math.max(pad, Math.min(window.innerHeight - tip.height - pad, rawTop));
    const rawLeft = anchor.left + anchor.width / 2 - tip.width / 2;
    const left = Math.max(pad, Math.min(window.innerWidth - tip.width - pad, rawLeft));

    setPos({ top, left, ready: true });
  }, [side]);

  const scheduleOpen = useCallback(() => {
    if (!content) return;
    clearTimer();
    timerRef.current = setTimeout(() => {
      setPos((prev) => ({ ...prev, ready: false }));
      setOpen(true);
    }, 160);
  }, [content, clearTimer]);

  const closeNow = useCallback(() => {
    clearTimer();
    setOpen(false);
    setPos((prev) => (prev.ready ? { ...prev, ready: false } : prev));
  }, [clearTimer]);

  useEffect(() => {
    return () => clearTimer();
  }, [clearTimer]);

  useEffect(() => {
    if (!content) setOpen(false);
  }, [content]);

  useLayoutEffect(() => {
    if (!open || !content) return;
    updatePosition();
  }, [open, content, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') closeNow();
    };
    const onScroll = (e: Event) => {
      if (!isScrollAffectingAnchor(e.target, anchorRef.current)) return;
      closeNow();
    };
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open, closeNow]);

  const portalTarget = open && content ? resolvePortalContainer(anchorRef.current) : null;

  return (
    <span
      ref={anchorRef}
      className={className ? `jira_tooltipAnchor ${className}` : 'jira_tooltipAnchor'}
      onMouseEnter={scheduleOpen}
      onMouseLeave={closeNow}
      onFocus={(e) => {
        if (
          e.target instanceof HTMLElement &&
          typeof e.target.matches === 'function' &&
          !e.target.matches(':focus-visible')
        ) {
          return;
        }
        scheduleOpen();
      }}
      onBlur={closeNow}
      onPointerDown={() => {
        if (!keepOnClick) closeNow();
      }}
    >
      {children}
      {portalTarget &&
        createPortal(
          <span
            ref={tooltipRef}
            role="tooltip"
            className="jira_tooltip"
            style={{
              top: pos.top,
              left: pos.left,
              visibility: pos.ready ? 'visible' : 'hidden',
            }}
          >
            {content}
          </span>,
          portalTarget,
        )}
    </span>
  );
}

export interface JiraSelectOption {
  value: string;
  label: string;
  sublabel?: string;
}

export interface JiraSelectProps {
  value: string;
  options: readonly JiraSelectOption[];
  onChange: (value: string) => void;
  ariaLabel: string;
  active?: boolean;
  compact?: boolean;
  placement?: 'auto' | 'top' | 'bottom';
  className?: string;
  dataAttr?: string;
}

/**
 * Custom styled dropdown replacing native `<select>` elements across the plugin.
 */
export function JiraSelect(props: JiraSelectProps) {
  const {
    value,
    options,
    onChange,
    ariaLabel,
    active = false,
    compact = false,
    placement = 'auto',
    className,
    dataAttr,
  } = props;

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [menuStyle, setMenuStyle] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    minWidth: number;
    maxHeight: number;
  }>({ top: 0, left: 0, minWidth: 110, maxHeight: 220 });

  const selectedIndex = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  const selectedLabel = options[selectedIndex]?.label ?? '';

  const computeMenuPosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const gap = 4;
    const spaceBelow = window.innerHeight - rect.bottom - gap - 8;
    const spaceAbove = rect.top - gap - 8;
    const openUp =
      placement === 'top' || (placement === 'auto' && spaceBelow < 180 && spaceAbove > spaceBelow);
    const minWidth = Math.max(rect.width, compact ? 96 : 124);
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - minWidth - 8));

    if (openUp) {
      setMenuStyle({
        bottom: window.innerHeight - rect.top + gap,
        left,
        minWidth,
        maxHeight: Math.max(120, Math.min(240, spaceAbove)),
      });
    } else {
      setMenuStyle({
        top: rect.bottom + gap,
        left,
        minWidth,
        maxHeight: Math.max(120, Math.min(240, spaceBelow)),
      });
    }
  }, [placement, compact]);

  const openMenu = useCallback(() => {
    computeMenuPosition();
    setHighlightIdx(selectedIndex);
    setOpen(true);
  }, [computeMenuPosition, selectedIndex]);

  const closeMenu = useCallback(() => {
    setOpen(false);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      closeMenu();
    };
    const onResizeOrScroll = (e: Event) => {
      if (e.type === 'scroll') {
        if (menuRef.current?.contains(e.target as Node)) return;
        if (!isScrollAffectingAnchor(e.target, triggerRef.current)) return;
      }
      closeMenu();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('resize', onResizeOrScroll);
    window.addEventListener('scroll', onResizeOrScroll, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('resize', onResizeOrScroll);
      window.removeEventListener('scroll', onResizeOrScroll, true);
    };
  }, [open, closeMenu]);

  useEffect(() => {
    if (!open) return;
    const activeEl = menuRef.current?.querySelector<HTMLElement>('[data-highlighted="true"]');
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [open, highlightIdx]);

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openMenu();
      }
      return;
    }

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setHighlightIdx((i) => (i + 1) % Math.max(1, options.length));
        break;
      case 'ArrowUp':
        e.preventDefault();
        setHighlightIdx((i) => (i - 1 + options.length) % Math.max(1, options.length));
        break;
      case 'Home':
        e.preventDefault();
        setHighlightIdx(0);
        break;
      case 'End':
        e.preventDefault();
        setHighlightIdx(Math.max(0, options.length - 1));
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        if (options[highlightIdx]) {
          onChange(options[highlightIdx].value);
        }
        closeMenu();
        break;
      case 'Escape':
      case 'Tab':
        e.preventDefault();
        closeMenu();
        break;
      default:
        break;
    }
  };

  const portalTarget = open ? resolvePortalContainer(triggerRef.current) : null;

  const triggerClass = [
    'jira_selectTrigger',
    compact ? 'jira_selectTriggerCompact' : '',
    active ? 'jira_selectTriggerActive' : '',
    open ? 'jira_selectTriggerOpen' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={ariaLabel}
        className={triggerClass}
        {...(dataAttr ? { [dataAttr]: '' } : {})}
        onClick={() => (open ? closeMenu() : openMenu())}
        onKeyDown={handleKeyDown}
      >
        <span className="jira_selectLabel">{selectedLabel}</span>
        <svg
          className={open ? 'jira_selectChevron jira_selectChevronOpen' : 'jira_selectChevron'}
          width="11"
          height="11"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M6 9l6 6 6-6"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {portalTarget &&
        createPortal(
          <ul
            ref={menuRef}
            id={listId}
            role="listbox"
            aria-label={ariaLabel}
            className="jira_selectMenu"
            style={{
              top: menuStyle.top,
              bottom: menuStyle.bottom,
              left: menuStyle.left,
              minWidth: menuStyle.minWidth,
              maxHeight: menuStyle.maxHeight,
            }}
          >
            {options.map((opt, idx) => {
              const isSelected = opt.value === value;
              const isHighlighted = idx === highlightIdx;
              return (
                <li
                  key={`${opt.value}-${idx}`}
                  role="option"
                  aria-selected={isSelected}
                  data-highlighted={isHighlighted || undefined}
                  className={
                    isSelected
                      ? 'jira_selectOption jira_selectOptionSelected'
                      : isHighlighted
                        ? 'jira_selectOption jira_selectOptionHover'
                        : 'jira_selectOption'
                  }
                  onMouseEnter={() => setHighlightIdx(idx)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    onChange(opt.value);
                    closeMenu();
                    triggerRef.current?.focus();
                  }}
                >
                  <span className="jira_selectOptionText">{opt.label}</span>
                  {isSelected && (
                    <svg
                      className="jira_selectCheck"
                      width="12"
                      height="12"
                      viewBox="0 0 24 24"
                      fill="none"
                      aria-hidden="true"
                    >
                      <path
                        d="M5 13l4 4L19 7"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  )}
                </li>
              );
            })}
          </ul>,
          portalTarget,
        )}
    </>
  );
}

export interface JiraMultiSelectProps {
  values: readonly string[];
  options: readonly JiraSelectOption[];
  placeholder: string;
  ariaLabel: string;
  onChange: (nextValues: string[]) => void;
  exclusiveValues?: readonly string[];
  placement?: 'auto' | 'top' | 'bottom';
  className?: string;
  /** Optional custom trigger label override (e.g. header summary when unselected). */
  displayLabel?: string;
  /** Optional custom tooltip override; undefined preserves default auto-tooltip behavior. */
  tooltip?: string | null;
  /** Optional header summary text inside the dropdown menu (defaults to `已选 N 项`). */
  headerSummary?: string;
  /** Shown when there are no matching/available options. */
  emptyText?: string;
  /** Render an inline search input inside the dropdown menu. */
  searchable?: boolean;
  /** Allow clearing selections via the menu header button (defaults to true). */
  allowClear?: boolean;
  /** Lock selection to the sole option (single-project mode). */
  singleLocked?: boolean;
  /** Optional data attribute placed on the trigger button. */
  dataAttr?: string;
  /** Custom wrapper class for the JiraTooltip anchor (defaults to `jira_multiSelectAnchor`). */
  anchorClassName?: string;
  /** Optional active highlight override (defaults to `values.length > 0`). */
  active?: boolean;
}

/**
 * Custom styled multi-select dropdown for filter controls.
 * Clicking options toggles checkboxes while keeping the menu open for rapid multi-selection.
 */
export function JiraMultiSelect(props: JiraMultiSelectProps) {
  const {
    values,
    options,
    placeholder,
    ariaLabel,
    onChange,
    exclusiveValues = [],
    placement = 'auto',
    className,
    displayLabel: displayLabelOverride,
    tooltip: tooltipOverride,
    headerSummary,
    emptyText = '暂无可选项',
    searchable = false,
    allowClear = true,
    singleLocked = false,
    dataAttr,
    anchorClassName = 'jira_multiSelectAnchor',
    active: activeOverride,
  } = props;

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [menuStyle, setMenuStyle] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    minWidth: number;
    maxWidth: number;
    maxHeight: number;
  }>({ top: 0, left: 0, minWidth: 136, maxWidth: 280, maxHeight: 240 });

  const selectedSet = new Set(values);
  const exclusiveSet = new Set(exclusiveValues);

  const hasSublabels = options.some((o) => Boolean(o.sublabel && o.sublabel !== o.label));
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredOptions =
    searchable && normalizedQuery
      ? options.filter(
          (o) =>
            o.label.toLowerCase().includes(normalizedQuery) ||
            (o.sublabel?.toLowerCase().includes(normalizedQuery) ?? false),
        )
      : options;

  const selectedLabels = options.filter((o) => selectedSet.has(o.value)).map((o) => o.label);
  const computedDisplayLabel =
    selectedLabels.length === 0
      ? placeholder
      : selectedLabels.length === 1
        ? selectedLabels[0]
        : `${selectedLabels[0]} +${selectedLabels.length - 1}`;
  const displayLabel = displayLabelOverride ?? computedDisplayLabel;

  const defaultTooltipText =
    selectedLabels.length >= 2
      ? selectedLabels.join('、')
      : selectedLabels.length === 1 && selectedLabels[0].length > 8
        ? selectedLabels[0]
        : null;
  const tooltipText = tooltipOverride !== undefined ? tooltipOverride : defaultTooltipText;

  const toggleValue = useCallback(
    (targetVal: string) => {
      if (singleLocked) return;
      if (selectedSet.has(targetVal)) {
        onChange(values.filter((v) => v !== targetVal));
        return;
      }
      if (exclusiveSet.has(targetVal)) {
        onChange([targetVal]);
        return;
      }
      const next = values.filter((v) => !exclusiveSet.has(v));
      next.push(targetVal);
      onChange(next);
    },
    [singleLocked, values, onChange, selectedSet, exclusiveSet],
  );

  const computeMenuPosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const gap = 4;
    const spaceBelow = window.innerHeight - rect.bottom - gap - 8;
    const spaceAbove = rect.top - gap - 8;
    const openUp =
      placement === 'top' || (placement === 'auto' && spaceBelow < 180 && spaceAbove > spaceBelow);
    const maxWidth = Math.max(160, Math.min(280, window.innerWidth - 16));
    const minWidth = Math.min(maxWidth, Math.max(rect.width, hasSublabels ? 196 : 148));
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - minWidth - 8));

    if (openUp) {
      setMenuStyle({
        bottom: window.innerHeight - rect.top + gap,
        left,
        minWidth,
        maxWidth,
        maxHeight: Math.max(130, Math.min(260, spaceAbove)),
      });
    } else {
      setMenuStyle({
        top: rect.bottom + gap,
        left,
        minWidth,
        maxWidth,
        maxHeight: Math.max(130, Math.min(260, spaceBelow)),
      });
    }
  }, [placement, hasSublabels]);

  const openMenu = useCallback(() => {
    computeMenuPosition();
    setSearchQuery('');
    setHighlightIdx(0);
    setOpen(true);
  }, [computeMenuPosition]);

  const closeMenu = useCallback(() => {
    setOpen(false);
    setSearchQuery('');
  }, []);

  useEffect(() => {
    if (!open) return;
    if (searchable) {
      queueMicrotask(() => searchInputRef.current?.focus());
    }
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      closeMenu();
    };
    const onResizeOrScroll = (e: Event) => {
      if (e.type === 'scroll') {
        if (menuRef.current?.contains(e.target as Node)) return;
        if (!isScrollAffectingAnchor(e.target, triggerRef.current)) return;
      }
      closeMenu();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('resize', onResizeOrScroll);
    window.addEventListener('scroll', onResizeOrScroll, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('resize', onResizeOrScroll);
      window.removeEventListener('scroll', onResizeOrScroll, true);
    };
  }, [open, searchable, closeMenu]);

  useEffect(() => {
    if (highlightIdx >= filteredOptions.length) {
      setHighlightIdx(Math.max(0, filteredOptions.length - 1));
    }
  }, [filteredOptions.length, highlightIdx]);

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openMenu();
      }
      return;
    }

    const count = filteredOptions.length;
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        if (count > 0) setHighlightIdx((i) => (i + 1) % count);
        break;
      case 'ArrowUp':
        e.preventDefault();
        if (count > 0) setHighlightIdx((i) => (i - 1 + count) % count);
        break;
      case 'Home':
        e.preventDefault();
        setHighlightIdx(0);
        break;
      case 'End':
        e.preventDefault();
        setHighlightIdx(Math.max(0, count - 1));
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        if (filteredOptions[highlightIdx]) {
          toggleValue(filteredOptions[highlightIdx].value);
        }
        break;
      case 'Escape':
      case 'Tab':
        e.preventDefault();
        closeMenu();
        break;
      default:
        break;
    }
  };

  const portalTarget = open ? resolvePortalContainer(triggerRef.current) : null;
  const isActive = activeOverride ?? values.length > 0;
  const triggerClass = [
    'jira_selectTrigger',
    isActive ? 'jira_selectTriggerActive' : '',
    open ? 'jira_selectTriggerOpen' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  const triggerBtn = (
    <button
      ref={triggerRef}
      type="button"
      role="combobox"
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-controls={open ? listId : undefined}
      aria-label={ariaLabel}
      className={triggerClass}
      {...(dataAttr ? { [dataAttr]: '' } : {})}
      onClick={() => (open ? closeMenu() : openMenu())}
      onKeyDown={handleKeyDown}
    >
      <span className="jira_selectLabel">{displayLabel}</span>
      <svg
        className={open ? 'jira_selectChevron jira_selectChevronOpen' : 'jira_selectChevron'}
        width="11"
        height="11"
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M6 9l6 6 6-6"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );

  const canClear = allowClear && !singleLocked && values.length > 0;

  return (
    <>
      {tooltipText ? (
        <JiraTooltip content={tooltipText} side="bottom" className={anchorClassName}>
          {triggerBtn}
        </JiraTooltip>
      ) : (
        triggerBtn
      )}

      {portalTarget &&
        createPortal(
          <div
            ref={menuRef}
            className="jira_selectMenu jira_multiMenu"
            style={{
              top: menuStyle.top,
              bottom: menuStyle.bottom,
              left: menuStyle.left,
              minWidth: menuStyle.minWidth,
              maxWidth: menuStyle.maxWidth,
              maxHeight: menuStyle.maxHeight,
            }}
          >
            <div className="jira_multiMenuHead">
              <span className="jira_multiMenuCount">
                {headerSummary ?? `已选 ${values.length} 项`}
              </span>
              {allowClear && (
                <button
                  type="button"
                  className="jira_multiClearBtn"
                  disabled={!canClear}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    if (canClear) onChange([]);
                  }}
                >
                  清空
                </button>
              )}
            </div>
            {searchable && (
              <div className="jira_multiSearchWrap">
                <input
                  ref={searchInputRef}
                  type="text"
                  className="jira_multiSearchInput"
                  placeholder="搜索项目 KEY 或名称…"
                  aria-label="搜索可选项"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setHighlightIdx(0);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      closeMenu();
                      triggerRef.current?.focus();
                    }
                  }}
                />
              </div>
            )}
            <ul
              id={listId}
              role="listbox"
              aria-multiselectable="true"
              aria-label={ariaLabel}
              className="jira_multiList"
            >
              {filteredOptions.length === 0 ? (
                <li className="jira_multiEmpty" role="presentation">
                  {emptyText}
                </li>
              ) : (
                filteredOptions.map((opt, idx) => {
                  const isSelected = selectedSet.has(opt.value);
                  const isHighlighted = idx === highlightIdx;
                  const showSub = Boolean(opt.sublabel && opt.sublabel !== opt.label);
                  return (
                    <li
                      key={`${opt.value}-${idx}`}
                      role="option"
                      aria-selected={isSelected}
                      aria-disabled={singleLocked || undefined}
                      className={
                        isSelected
                          ? 'jira_selectOption jira_selectOptionSelected'
                          : isHighlighted
                            ? 'jira_selectOption jira_selectOptionHover'
                            : 'jira_selectOption'
                      }
                      onMouseEnter={() => setHighlightIdx(idx)}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        toggleValue(opt.value);
                      }}
                    >
                      <span className="jira_multiOptionMain">
                        <span
                          className={
                            isSelected
                              ? 'jira_multiCheckbox jira_multiCheckboxChecked'
                              : 'jira_multiCheckbox'
                          }
                          aria-hidden="true"
                        >
                          {isSelected && (
                            <svg width="10" height="10" viewBox="0 0 24 24" fill="none">
                              <path
                                d="M5 13l4 4L19 7"
                                stroke="currentColor"
                                strokeWidth="2.8"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </svg>
                          )}
                        </span>
                        <span className="jira_selectOptionText">{opt.label}</span>
                        {showSub && (
                          <span className="jira_selectOptionSub">{opt.sublabel}</span>
                        )}
                      </span>
                    </li>
                  );
                })
              )}
            </ul>
          </div>,
          portalTarget,
        )}
    </>
  );
}

export interface JiraModalDialogProps {
  open: boolean;
  title: string;
  onClose: () => void;
  dataAttr?: string;
  children: ReactNode;
}

/**
 * Native `<dialog>` modal following Modern Web Guidance:
 * - Top-layer `showModal()` with `::backdrop` and `overscroll-behavior: contain`
 * - `closedby="any"` + bounding-rect pointerdown/pointerup light-dismiss fallback
 */
export function JiraModalDialog(props: JiraModalDialogProps) {
  const { open, title, onClose, dataAttr, children } = props;
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      if (typeof dlg.showModal === 'function') {
        dlg.showModal();
      } else {
        dlg.setAttribute('open', '');
      }
    } else if (!open && dlg.open) {
      dlg.close();
    }
  }, [open]);

  // Light-dismiss fallback when `closedBy` is unsupported by the host browser
  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg || !open) return;
    if (typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype) {
      return;
    }
    const isOutside = (e: PointerEvent) => {
      const r = dlg.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) {
        dlg.close();
      }
      pressedOutside = false;
    };
    dlg.addEventListener('pointerdown', onDown);
    dlg.addEventListener('pointerup', onUp);
    return () => {
      dlg.removeEventListener('pointerdown', onDown);
      dlg.removeEventListener('pointerup', onUp);
    };
  }, [open]);

  if (!open) return null;

  return (
    <dialog
      ref={dialogRef}
      className="jira_dialog"
      aria-labelledby={titleId}
      onClose={onClose}
      {...({ closedby: 'any' } as Record<string, unknown>)}
      {...(dataAttr ? { [dataAttr]: '' } : {})}
    >
      <div className="jira_dialogHead">
        <h1 id={titleId} className="jira_dialogTitle">
          {title}
        </h1>
        <button
          type="button"
          className="jira_iconBtn"
          aria-label="关闭"
          onClick={() => dialogRef.current?.close()}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M18 6L6 18M6 6l12 12"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </div>
      <div className="jira_dialogBody">{children}</div>
    </dialog>
  );
}

export interface CopyIconButtonProps {
  text: string;
  label: string;
  copiedLabel: string;
  variant: 'key' | 'link';
  stopPropagation?: boolean;
  size?: 'sm' | 'md';
  side?: 'top' | 'bottom';
}

export function CopyIconButton(props: CopyIconButtonProps) {
  const {
    text,
    label,
    copiedLabel,
    variant,
    stopPropagation = false,
    size = 'md',
    side = 'top',
  } = props;
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
    };
  }, []);

  const handleClick = (e: MouseEvent<HTMLButtonElement>) => {
    if (stopPropagation) {
      e.stopPropagation();
    }
    void copyToClipboard(text).then((ok) => {
      if (!ok) return;
      setCopied(true);
      if (timerRef.current !== null) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), 1500);
    });
  };

  const iconSize = size === 'sm' ? 12 : 14;
  const btnClass = [
    'jira_iconBtn',
    size === 'sm' ? 'jira_iconBtnSm' : '',
    copied ? 'jira_copyBtnOk' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <JiraTooltip content={copied ? copiedLabel : label} side={side} keepOnClick>
      <button
        type="button"
        className={btnClass}
        aria-label={copied ? copiedLabel : label}
        onClick={handleClick}
      >
        {copied ? (
          <svg width={iconSize} height={iconSize} viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M5 13l4 4L19 7"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        ) : variant === 'key' ? (
          <svg width={iconSize} height={iconSize} viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <rect
              x="9"
              y="9"
              width="12"
              height="12"
              rx="2"
              stroke="currentColor"
              strokeWidth="1.8"
            />
            <path
              d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
        ) : (
          <svg width={iconSize} height={iconSize} viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )}
      </button>
    </JiraTooltip>
  );
}

export interface JiraPanelLoadingOverlayProps {
  label: string;
  offsetBottom?: boolean;
}

/**
 * Right-panel-scoped loading indicator (never viewport-centered, never a popup):
 * - 2px top indeterminate progress bar along the panel content edge
 * - Translucent panel-centered spinner pill over the active content stage
 */
export function JiraPanelLoadingOverlay(props: JiraPanelLoadingOverlayProps) {
  const { label, offsetBottom = false } = props;
  return (
    <>
      <div className="jira_loadingBar" aria-hidden="true">
        <div className="jira_loadingBarThumb" />
      </div>
      <div
        className={
          offsetBottom
            ? 'jira_loadingOverlay jira_loadingOverlayWithPager'
            : 'jira_loadingOverlay'
        }
        role="status"
        aria-live="polite"
      >
        <div className="jira_loadingPill">
          <svg
            className="jira_loadingSpinner jira_spin"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
          >
            <circle
              cx="12"
              cy="12"
              r="9"
              stroke="currentColor"
              strokeWidth="2.4"
              opacity="0.22"
            />
            <path
              d="M21 12a9 9 0 0 0-9-9"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
          </svg>
          <span>{label}</span>
        </div>
      </div>
    </>
  );
}
