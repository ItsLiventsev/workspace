import type { JSX } from 'preact';

export type IconName =
  | 'panel'
  | 'search'
  | 'sun'
  | 'moon'
  | 'system'
  | 'sliders'
  | 'help'
  | 'plus'
  | 'arrow-right'
  | 'arrow-left'
  | 'cloud'
  | 'file'
  | 'board'
  | 'star'
  | 'eye'
  | 'pencil'
  | 'download'
  | 'printer'
  | 'archive'
  | 'history'
  | 'sparkles'
  | 'palette'
  | 'puzzle'
  | 'tree'
  | 'list'
  | 'chevron-down'
  | 'panel-right'
  | 'comment'
  | 'link'
  | 'home';

export interface IconProps {
  name: IconName;
  size?: number;
  class?: string;
}

const PATHS: Record<IconName, JSX.Element> = {
  home: (
    <>
      <path d="M3.5 10.8 12 3.5l8.5 7.3" />
      <path d="M5.5 9.5V20h13V9.5" />
      <path d="M9.8 20v-5.2h4.4V20" />
    </>
  ),
  panel: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <line x1="9" y1="4" x2="9" y2="20" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <line x1="16.5" y1="16.5" x2="21" y2="21" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <line x1="12" y1="2.5" x2="12" y2="5" />
      <line x1="12" y1="19" x2="12" y2="21.5" />
      <line x1="2.5" y1="12" x2="5" y2="12" />
      <line x1="19" y1="12" x2="21.5" y2="12" />
      <line x1="5.3" y1="5.3" x2="7.1" y2="7.1" />
      <line x1="16.9" y1="16.9" x2="18.7" y2="18.7" />
      <line x1="5.3" y1="18.7" x2="7.1" y2="16.9" />
      <line x1="16.9" y1="7.1" x2="18.7" y2="5.3" />
    </>
  ),
  moon: <path d="M20.5 14.2A8.5 8.5 0 1 1 9.8 3.5a7 7 0 0 0 10.7 10.7z" />,
  system: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" stroke="none" />
    </>
  ),
  sliders: (
    <>
      <line x1="4" y1="6" x2="20" y2="6" />
      <circle cx="9" cy="6" r="2.2" fill="var(--hn-surface, #fff)" />
      <line x1="4" y1="12" x2="20" y2="12" />
      <circle cx="15" cy="12" r="2.2" fill="var(--hn-surface, #fff)" />
      <line x1="4" y1="18" x2="20" y2="18" />
      <circle cx="7" cy="18" r="2.2" fill="var(--hn-surface, #fff)" />
    </>
  ),
  help: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9.2a2.6 2.6 0 1 1 3.7 2.3c-.8.4-1.2 1-1.2 1.9" />
      <circle cx="12" cy="17" r="0.6" fill="currentColor" />
    </>
  ),
  plus: (
    <>
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </>
  ),
  'arrow-right': (
    <>
      <line x1="4" y1="12" x2="19" y2="12" />
      <polyline points="13 6 19 12 13 18" />
    </>
  ),
  'arrow-left': (
    <>
      <line x1="20" y1="12" x2="5" y2="12" />
      <polyline points="11 6 5 12 11 18" />
    </>
  ),
  cloud: (
    <path d="M7 18.5h10.2a3.8 3.8 0 0 0 .6-7.55A5.8 5.8 0 0 0 6.4 9.6 4.5 4.5 0 0 0 7 18.5z" />
  ),
  file: (
    <>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <polyline points="14 3 14 8 19 8" />
      <line x1="9" y1="13" x2="15" y2="13" />
      <line x1="9" y1="17" x2="13" y2="17" />
    </>
  ),
  star: (
    <polygon points="12 3.5 14.6 9 20.5 9.7 16.2 13.8 17.3 19.6 12 16.8 6.7 19.6 7.8 13.8 3.5 9.7 9.4 9" />
  ),
  eye: (
    <>
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  pencil: (
    <>
      <path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3z" />
      <line x1="13.5" y1="7.5" x2="16.5" y2="10.5" />
    </>
  ),
  download: (
    <>
      <path d="M12 4v11" />
      <polyline points="7 10 12 15 17 10" />
      <path d="M5 20h14" />
    </>
  ),
  printer: (
    <>
      <path d="M7 8V4h10v4" />
      <rect x="4" y="8" width="16" height="8" rx="2" />
      <path d="M7 14h10v6H7z" />
    </>
  ),
  archive: (
    <>
      <rect x="3" y="4" width="18" height="5" rx="1" />
      <path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9" />
      <line x1="10" y1="13" x2="14" y2="13" />
    </>
  ),
  history: (
    <>
      <path d="M4 12a8 8 0 1 0 2.3-5.7" />
      <polyline points="4 4 4 8 8 8" />
      <polyline points="12 8 12 12 15 14" />
    </>
  ),
  sparkles: (
    <>
      <path d="M11 3l1.8 4.7L17.5 9.5l-4.7 1.8L11 16l-1.8-4.7L4.5 9.5l4.7-1.8z" />
      <path d="M18.5 14l.9 2.3 2.3.9-2.3.9-.9 2.3-.9-2.3-2.3-.9 2.3-.9z" />
    </>
  ),
  palette: (
    <>
      <path d="M12 3a9 9 0 1 0 0 18c1.4 0 2.4-.9 2.4-2.1 0-.6-.2-1.1-.6-1.5-.4-.4-.6-.9-.6-1.5 0-1.2.9-2.1 2.1-2.1h1.7A3 3 0 0 0 21 12.8 9 9 0 0 0 12 3z" />
      <circle cx="7.6" cy="11" r="1" fill="currentColor" stroke="none" />
      <circle cx="10.4" cy="7.4" r="1" fill="currentColor" stroke="none" />
      <circle cx="15" cy="7.6" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  puzzle: (
    <path d="M9 4h4a1 1 0 0 1 1 1v1.6a2 2 0 1 1 0 4V12h1.9a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-4v-2a2 2 0 0 0-4 0v2H6a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1h1.4a2 2 0 1 0 0-4H6a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z" />
  ),
  board: (
    <>
      <rect x="3" y="4" width="18" height="14" rx="2" />
      <path d="M8 21h8M12 18v3" />
      <rect x="6.5" y="7.5" width="5" height="4" rx="1" />
      <circle cx="15.5" cy="9.5" r="2" />
      <path d="M7 15h10" />
    </>
  ),
  tree: (
    <>
      <rect x="9" y="3" width="6" height="4" rx="1" />
      <rect x="3" y="17" width="6" height="4" rx="1" />
      <rect x="15" y="17" width="6" height="4" rx="1" />
      <path d="M12 7v3M6 17v-2a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v2" />
    </>
  ),
  list: (
    <>
      <line x1="8" y1="6" x2="21" y2="6" />
      <line x1="8" y1="12" x2="21" y2="12" />
      <line x1="8" y1="18" x2="21" y2="18" />
      <circle cx="4" cy="6" r="1" fill="currentColor" stroke="none" />
      <circle cx="4" cy="12" r="1" fill="currentColor" stroke="none" />
      <circle cx="4" cy="18" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  'chevron-down': <polyline points="6 9 12 15 18 9" />,
  'panel-right': (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <line x1="15" y1="4" x2="15" y2="20" />
    </>
  ),
  comment: (
    <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8A2.5 2.5 0 0 1 17.5 16H11l-4.5 4v-4H6.5A2.5 2.5 0 0 1 4 13.5z" />
  ),
  link: (
    <>
      <path d="M10 14a4.2 4.2 0 0 0 5.9 0l3-3a4.2 4.2 0 0 0-5.9-5.9l-1.2 1.2" />
      <path d="M14 10a4.2 4.2 0 0 0-5.9 0l-3 3a4.2 4.2 0 0 0 5.9 5.9l1.2-1.2" />
    </>
  ),
};

/** Встроенная SVG-иконка (24×24, stroke=currentColor) — без внешних зависимостей. */
export function Icon({ name, size = 18, class: cls }: IconProps): JSX.Element {
  return (
    <svg
      class={cls ? `icon ${cls}` : 'icon'}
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
