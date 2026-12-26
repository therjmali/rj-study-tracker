import * as React from 'react';

import { cn } from '../lib/utils';

const LAYOUT_TOKEN_RE = /^(?:(?:sm|md|lg|xl|2xl):)?(?:flex(?:-1|-auto|-initial|-none)?|shrink(?:-0)?|grow(?:-0)?|w-|min-w-|max-w-|mt-|mb-|my-|col-span-)/;
const NON_COLOR_TEXT_RE = /^(?:(?:sm|md|lg|xl|2xl):)?text-(?:xs|sm|base|lg|xl|[2-9]?xl|left|center|right|justify|\[[0-9.]+(?:px|rem|em)\]$)/;

function formatIsoDmy(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const m = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

function splitInputClasses(className?: string) {
  const layout: string[] = [];
  const inner: string[] = [];
  const overlay: string[] = [];
  let hasCustomColor = false;
  let customPadX = '';
  for (const tok of (className || '').split(/\s+/).filter(Boolean)) {
    if (LAYOUT_TOKEN_RE.test(tok)) {
      layout.push(tok);
    } else {
      inner.push(tok);
      if (tok.startsWith('px-') || tok.startsWith('pl-')) customPadX = tok;
      if (tok.startsWith('font-') || tok.startsWith('text-')) {
        if (!NON_COLOR_TEXT_RE.test(tok)) {
          hasCustomColor = true;
          overlay.push(tok);
        } else if (/^(?:(?:sm|md|lg|xl|2xl):)?text-(?:xs|sm|base|lg|\[[0-9.]+(?:px|rem|em)\]$)/.test(tok)) {
          overlay.push(tok);
        }
      }
    }
  }
  return {
    layoutCls: layout.length > 0 ? layout.join(' ') : 'w-full',
    innerCls: inner.join(' '),
    overlayCls: overlay.join(' '),
    hasCustomColor,
    customPadX,
  };
}

const BASE_CLS =
  'flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-base shadow-sm transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 md:text-sm';

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<'input'>>(
  ({ className, type, value, onClick, ...props }, ref) => {
    const innerRef = React.useRef<HTMLInputElement | null>(null);
    const setRefs = React.useCallback(
      (el: HTMLInputElement | null) => {
        innerRef.current = el;
        if (typeof ref === 'function') ref(el);
        else if (ref) (ref as React.MutableRefObject<HTMLInputElement | null>).current = el;
      },
      [ref],
    );

    if (type === 'date' && value !== undefined) {
      const formatted = formatIsoDmy(value);
      const { layoutCls, innerCls, overlayCls, hasCustomColor, customPadX } = splitInputClasses(className);
      return (
        <div className={cn('relative inline-flex items-center', layoutCls)}>
          <input
            type="date"
            value={value}
            onClick={(e) => {
              onClick?.(e);
              try {
                (e.currentTarget as HTMLInputElement & { showPicker?: () => void }).showPicker?.();
              } catch { /* ignore browsers blocking programmatic picker */ }
            }}
            className={cn(BASE_CLS, innerCls, 'w-full dmy-date-native cursor-pointer')}
            ref={setRefs}
            {...props}
          />
          <span
            aria-hidden="true"
            className={cn(
              'pointer-events-none absolute inset-y-0 left-0 right-8 flex items-center truncate select-none tabular-nums',
              customPadX || 'px-3',
              !hasCustomColor && (formatted ? 'text-foreground' : 'text-muted-foreground'),
              hasCustomColor && !formatted && 'opacity-55',
              overlayCls,
            )}
          >
            {formatted || 'DD/MM/YYYY'}
          </span>
        </div>
      );
    }

    return (
      <input
        type={type}
        value={value}
        onClick={onClick}
        className={cn(BASE_CLS, className)}
        ref={setRefs}
        {...props}
      />
    );
  },
);
Input.displayName = 'Input';

export { Input };
