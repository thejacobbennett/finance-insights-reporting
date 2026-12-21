import type { KeyboardEvent } from 'react';

/** Selection props shared by the dashboard charts. */
export interface Selectable {
  /** Currently selected data point, if any; others render dimmed. */
  selected?: string;
  /** Clicking the selected point again passes undefined (clears it). */
  onSelect?: (value: string | undefined) => void;
}

/** Makes an SVG element a keyboard-accessible toggle for one data point. */
export function pointProps(value: string, label: string, { selected, onSelect }: Selectable) {
  if (!onSelect) return {};
  const toggle = () => onSelect(selected === value ? undefined : value);
  return {
    role: 'button',
    tabIndex: 0,
    'aria-pressed': selected === value,
    'aria-label': label,
    // Focus ring for keyboard users only, not after a mouse click.
    className: 'cursor-pointer outline-none focus-visible:outline-2 focus-visible:outline-[#53565A]',
    onClick: toggle,
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggle();
      }
    },
  };
}

/** Opacity for a point given the current selection. */
export const dim = (value: string, selected?: string) => (selected && selected !== value ? 0.3 : 1);
