import type { ReactElement } from 'react';

export interface IssueBoardIconProps {
  readonly size?: number;
  readonly className?: string;
}

/**
 * Original geometric Kanban / issue-board icon shared across the sidebar entry,
 * start-page card, and panel header. Uses `currentColor` for light/dark theme adaptation.
 */
export function IssueBoardIcon({ size = 18, className }: IssueBoardIconProps): ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <rect
        x="3"
        y="3.5"
        width="18"
        height="17"
        rx="3"
        stroke="currentColor"
        strokeWidth="1.8"
      />
      <rect x="6.25" y="7" width="3" height="10" rx="1" fill="currentColor" />
      <rect x="10.5" y="7" width="3" height="6" rx="1" fill="currentColor" opacity="0.72" />
      <rect x="14.75" y="7" width="3" height="8" rx="1" fill="currentColor" />
    </svg>
  );
}
