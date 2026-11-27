import React from "react";
const paths: Record<string, React.ReactNode> = {
  stack: (
    <>
      <path d="m2 8 10-5 10 5-10 5zM2 12l10 5 10-5M2 16l10 5 10-5" />
    </>
  ),
  book: (
    <>
      <path d="M3 4c4-1 7 0 9 2 2-2 5-3 9-2v15c-4-1-7 0-9 2-2-2-5-3-9-2zM12 6v15" />
    </>
  ),
  grid: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </>
  ),
  search: (
    <>
      <circle cx="10" cy="10" r="6.6" />
      <path d="m15 15 6 6" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2" />
    </>
  ),
  moon: <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />,
  share: (
    <>
      <circle cx="18" cy="5" r="2.7" />
      <circle cx="6" cy="12" r="2.7" />
      <circle cx="18" cy="19" r="2.7" />
      <path d="m8.4 10.7 7.2-4.4m-7.2 7 7.2 4.4" />
    </>
  ),
  close: <path d="m6 6 12 12M18 6 6 18" />,
  save: <path d="M6 3h12v18l-6-4-6 4z" />,
  arrow: <path d="M5 12h14m-6-6 6 6-6 6" />,
  chev: <path d="m9 5 7 7-7 7" />,
  expand: <path d="M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6" />,
  play: <path d="m7 4 13 8-13 8z" />,
  pause: <path d="M8 4v16m8-16v16" />,
  reset: (
    <>
      <path d="M3 10a9 9 0 1 1 1 8M3 4v6h6" />
    </>
  ),
  back: <path d="m15 5-7 7 7 7" />,
  time: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 6v6l4 2" />
    </>
  ),
  menu: <path d="M3 6h18M3 12h18M3 18h18" />,
  check: <path d="m4 12 5 6L21 5" />,
  route: (
    <>
      <circle cx="5" cy="5" r="2" />
      <circle cx="19" cy="19" r="2" />
      <path d="M7 5h8a4 4 0 0 1 0 8H9a3 3 0 0 0 0 6h8" />
    </>
  ),
  panel: <path d="M3 4h18v16H3zM9 4v16" />,
  code: <path d="m8 7-5 5 5 5m8-10 5 5-5 5m-3-14-2 18" />,
  cap: (
    <>
      <path d="m2 9 10-5 10 5-10 5zm4 3v5l6 3 6-3v-5" />
    </>
  ),
  compass: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m16.2 7.8-2.4 6-6 2.4 2.4-6z" />
    </>
  ),
  bolt: <path d="M13 2 4 14h7l-1 8 9-12h-7z" />,
};
export function Icon({ name, size = 18 }: { name: string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name] || paths.stack}
    </svg>
  );
}
