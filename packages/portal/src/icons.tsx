// Icons of 16 by 16, drawn in the color of the text.

import type { ReactNode } from 'react';

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      className="icon"
      viewBox="0 0 16 16"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export const BackIcon = () => (
  <Icon>
    <path d="M9.5 3.5 5 8l4.5 4.5M5.5 8H14" />
  </Icon>
);
export const DownIcon = () => (
  <Icon>
    <path d="m4.5 6.5 3.5 3.5 3.5-3.5" />
  </Icon>
);
export const FilesIcon = () => (
  <Icon>
    <path d="M9 2H4.5A1.5 1.5 0 0 0 3 3.5v9A1.5 1.5 0 0 0 4.5 14h7a1.5 1.5 0 0 0 1.5-1.5V6zM9 2v4h4" />
  </Icon>
);
export const ReloadIcon = () => (
  <Icon>
    <path d="M13 8a5 5 0 1 1-1.5-3.6L13 6M13 2.8V6H9.8" />
  </Icon>
);
export const OpenIcon = () => (
  <Icon>
    <path d="M9.5 2.5h4v4M13.5 2.5 8 8M7 3.5H4A1.5 1.5 0 0 0 2.5 5v7A1.5 1.5 0 0 0 4 13.5h7a1.5 1.5 0 0 0 1.5-1.5V9" />
  </Icon>
);
export const CopyIcon = () => (
  <Icon>
    <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
    <path d="M10.5 5.5V4A1.5 1.5 0 0 0 9 2.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5" />
  </Icon>
);
export const DownloadIcon = () => (
  <Icon>
    <path d="M8 2.5v7.5M4.8 7 8 10.2 11.2 7M2.5 13.5h11" />
  </Icon>
);
export const ThemeIcon = () => (
  <Icon>
    <circle cx="8" cy="8" r="5.5" />
    <path d="M8 2.5v11a5.5 5.5 0 0 0 0-11z" fill="currentColor" />
  </Icon>
);

/** The mark of the project: one line goes in, a spectrum comes out. */
export function Mark({ size }: { size: number }) {
  return (
    <svg className="icon" viewBox="0 0 32 32" width={size} height={size} aria-hidden="true">
      <g fill="none" strokeLinecap="round" strokeWidth="2.4">
        <path d="M1 19.5 11 16" stroke="currentColor" strokeWidth="2" />
        <path d="M20.5 14.5 31 11.5" stroke="var(--hue-architecture)" />
        <path d="M21.5 17H31" stroke="var(--hue-interfaces)" />
        <path d="M22.5 19.5 31 22.5" stroke="var(--hue-processes)" />
        <path d="M23.5 22 30.5 27.5" stroke="var(--hue-catalog)" />
        <path
          d="M16 5 26.5 25H5.5Z"
          fill="var(--card)"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  );
}
