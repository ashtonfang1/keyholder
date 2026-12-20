import type { ReactNode } from 'react';

export type IconName =
  | 'phone'
  | 'phoneOff'
  | 'mic'
  | 'micOff'
  | 'arrowRight'
  | 'arrowUpRight'
  | 'shield'
  | 'wrench'
  | 'key'
  | 'alert'
  | 'check'
  | 'copy'
  | 'x'
  | 'spark'
  | 'volume'
  | 'volumeOff'
  | 'clock'
  | 'message'
  | 'headset'
  | 'refresh'
  | 'terminal'
  | 'search'
  | 'lock'
  | 'chevron'
  | 'bolt';

const PATHS: Record<IconName, ReactNode> = {
  phone: <path d="M5 4h4l2 5-2.5 1.5a12 12 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1z" />,
  phoneOff: (
    <>
      <path d="M5 4h4l2 5-2.5 1.5a12 12 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1z" />
      <path d="M3 3l18 18" />
    </>
  ),
  mic: (
    <>
      <rect x="9" y="3" width="6" height="12" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0" />
      <path d="M12 18v3" />
      <path d="M8.5 21h7" />
    </>
  ),
  micOff: (
    <>
      <path d="M9 9v3a3 3 0 0 0 5.1 2.1" />
      <path d="M15 10.5V6a3 3 0 0 0-5.7-1.3" />
      <path d="M5 11a7 7 0 0 0 11.5 5.4" />
      <path d="M19 11a7 7 0 0 1-.6 2.8" />
      <path d="M12 18v3" />
      <path d="M8.5 21h7" />
      <path d="M4 4l16 16" />
    </>
  ),
  arrowRight: (
    <>
      <path d="M4 12h15" />
      <path d="M13 6l6 6-6 6" />
    </>
  ),
  arrowUpRight: (
    <>
      <path d="M7 17L17 7" />
      <path d="M8 7h9v9" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3l7 3v6c0 4.2-2.9 7.6-7 9-4.1-1.4-7-4.8-7-9V6l7-3z" />
      <path d="M9 12l2.2 2.2L15.2 10" />
    </>
  ),
  wrench: (
    <>
      <path d="M14.8 6.2a4 4 0 0 0-5.2 5.1L4.8 16.1a1.7 1.7 0 0 0 2.4 2.4l4.8-4.8a4 4 0 0 0 5.1-5.2l-2.4 2.4-2-2 2.1-2.7z" />
    </>
  ),
  key: (
    <>
      <circle cx="8" cy="15" r="4" />
      <path d="M11 12l9-9" />
      <path d="M17 6l3 3" />
      <path d="M14 9l2 2" />
    </>
  ),
  alert: (
    <>
      <path d="M12 4l9 16H3l9-16z" />
      <path d="M12 10v4" />
      <path d="M12 17h.01" />
    </>
  ),
  check: <path d="M5 12.5l4.2 4.2L19 7" />,
  copy: (
    <>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15V6a2 2 0 0 1 2-2h9" />
    </>
  ),
  x: (
    <>
      <path d="M6 6l12 12" />
      <path d="M18 6L6 18" />
    </>
  ),
  spark: (
    <>
      <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z" />
      <path d="M18.5 16l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7.7-2z" />
    </>
  ),
  volume: (
    <>
      <path d="M4 10v4h4l5 4V6l-5 4H4z" />
      <path d="M16 9a4 4 0 0 1 0 6" />
      <path d="M18.5 6.5a8 8 0 0 1 0 11" />
    </>
  ),
  volumeOff: (
    <>
      <path d="M4 10v4h4l5 4V6l-5 4H4z" />
      <path d="M16.5 9.5l5 5" />
      <path d="M21.5 9.5l-5 5" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  message: (
    <>
      <path d="M4 6h16v11H9l-5 4V6z" />
      <path d="M8 10h8" />
      <path d="M8 13.5h5" />
    </>
  ),
  headset: (
    <>
      <path d="M4 13a8 8 0 0 1 16 0" />
      <path d="M4 13v4a2 2 0 0 0 2 2h1v-6H5" />
      <path d="M20 13v4a2 2 0 0 1-2 2h-1v-6h2" />
    </>
  ),
  refresh: (
    <>
      <path d="M20 11a8 8 0 0 0-14.2-4.5L4 8.5" />
      <path d="M4 4v4.5h4.5" />
      <path d="M4 13a8 8 0 0 0 14.2 4.5L20 15.5" />
      <path d="M20 20v-4.5h-4.5" />
    </>
  ),
  terminal: (
    <>
      <path d="M5 7l5 5-5 5" />
      <path d="M12 17h7" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="6" />
      <path d="M20 20l-4.2-4.2" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </>
  ),
  chevron: <path d="M9 6l6 6-6 6" />,
  bolt: <path d="M13 3L5 14h6l-1 7 8-11h-6l1-7z" />
};

export function Icon({ name, size = 18, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  );
}

export function Emblem({ size = 36, className }: { size?: number; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 44 44" aria-hidden="true" focusable="false">
      <rect x="2" y="2" width="40" height="40" rx="13" fill="currentColor" />
      <path
        d="M7.5 22a14.5 14.5 0 0 1 5-10.9"
        fill="none"
        stroke="var(--mark-ink, #0b1120)"
        strokeWidth="2.4"
        strokeLinecap="round"
        opacity="0.45"
      />
      <path
        d="M36.5 22a14.5 14.5 0 0 0-5-10.9"
        fill="none"
        stroke="var(--mark-ink, #0b1120)"
        strokeWidth="2.4"
        strokeLinecap="round"
        opacity="0.45"
      />
      <circle cx="22" cy="18.2" r="5.4" fill="var(--mark-ink, #0b1120)" />
      <path d="M19.4 21.5L16.8 30.2h10.4l-2.6-8.7z" fill="var(--mark-ink, #0b1120)" />
      <circle cx="13.5" cy="31.5" r="1.7" fill="var(--mark-ink, #0b1120)" opacity="0.55" />
      <circle cx="30.5" cy="31.5" r="1.7" fill="var(--mark-ink, #0b1120)" opacity="0.55" />
    </svg>
  );
}
