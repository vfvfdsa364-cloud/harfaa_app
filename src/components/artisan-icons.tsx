import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement>;

/**
 * Handcrafted custom vector glyph set authored specifically for Harfaa.
 * Uses Iraqi architectural chamfered geometry, subtle engraving accents,
 * and purposeful craft lines rather than generic stock icons.
 */

export function HarfaaHomeIcon({ className = "size-5", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" {...props}>
      <path d="M3.5 10.75 12 3.75l8.5 7" />
      <path d="M6 9.5v9.25c0 .7.55 1.25 1.25 1.25h9.5c.7 0 1.25-.55 1.25-1.25V9.5" />
      <path d="M10 20v-5.25a2 2 0 0 1 4 0V20" />
      <path d="M12 6.8v1.4" strokeWidth={1.5} opacity={0.75} />
    </svg>
  );
}

export function HarfaaPinIcon({ className = "size-5", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" {...props}>
      <path d="M12 20.75c3.8-3.9 6.75-7.1 6.75-10.5a6.75 6.75 0 1 0-13.5 0c0 3.4 2.95 6.6 6.75 10.5Z" />
      <path d="M12 7.25 14.5 9.75 12 12.25 9.5 9.75Z" strokeWidth={1.7} />
    </svg>
  );
}

export function HarfaaClipboardIcon({ className = "size-5", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" {...props}>
      <path d="M8.5 4.75h7l.75 2.25h-8.5l.75-2.25Z" />
      <path d="M7.5 6H6a1.75 1.75 0 0 0-1.75 1.75v11.5C4.25 20.2 5.05 21 6 21h12c.95 0 1.75-.8 1.75-1.75V7.75A1.75 1.75 0 0 0 18 6h-1.5" />
      <path d="M8.25 11.75h7.5" />
      <path d="M8.25 15.75h4.75" />
      <circle cx="15.5" cy="15.75" r="0.9" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function HarfaaWalletIcon({ className = "size-5", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" {...props}>
      <path d="M4.25 7.5 6.25 5.25h11.5l1.5 2.25" />
      <rect x="3.5" y="7.5" width="17" height="12" rx="2.75" />
      <path d="M15.25 11.5h5.25v4h-5.25a2 2 0 0 1 0-4Z" />
      <circle cx="15.5" cy="13.5" r="0.85" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function HarfaaBookmarkIcon({ className = "size-5", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" {...props}>
      <path d="M6.25 4.25h11.5v16L12 16.4l-5.75 3.85v-16Z" />
      <path d="M9.5 8.5h5" strokeWidth={1.6} opacity={0.75} />
    </svg>
  );
}

export function HarfaaWrenchIcon({ className = "size-5", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" {...props}>
      <path d="M14.7 6.3a4.6 4.6 0 0 0-5.85 5.85L4.4 16.6a1.9 1.9 0 0 0 2.7 2.7l4.45-4.45a4.6 4.6 0 0 0 5.85-5.85l-2.65 2.65-2.7-.05-.05-2.7 2.7-2.6Z" />
      <circle cx="6.25" cy="17.75" r="0.8" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function HarfaaInboxIcon({ className = "size-5", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" {...props}>
      <path d="M4.5 13.25 6.4 5.5h11.2l1.9 7.75v5.25a1.5 1.5 0 0 1-1.5 1.5H6a1.5 1.5 0 0 1-1.5-1.5v-5.25Z" />
      <path d="M4.5 13.25h4.4l1.35 2.25h3.5l1.35-2.25h4.4" />
      <path d="M9.5 9.25h5" strokeWidth={1.5} opacity={0.75} />
    </svg>
  );
}

export function HarfaaProfileIcon({ className = "size-5", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" {...props}>
      <path d="M12 4.25a3.6 3.6 0 1 1 0 7.2 3.6 3.6 0 0 1 0-7.2Z" />
      <path d="M5.25 19.5c.85-3.35 3.45-5.25 6.75-5.25s5.9 1.9 6.75 5.25" />
      <path d="M9.5 17.75h5" strokeWidth={1.5} opacity={0.65} />
    </svg>
  );
}

export function HarfaaSettingsIcon({ className = "size-5", ...props }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" {...props}>
      <path
        d="M10.6 3.1h2.8l.45 2.05c.6.18 1.18.42 1.75.7l1.7-1.15 2 2-1.15 1.7c.28.57.52 1.15.7 1.75l2.05.45v2.8l-2.05.45c-.18.6-.42 1.18-.7 1.75l1.15 1.7-2 2-1.7-1.15c-.57.28-1.15.52-1.75.7l-.45 2.05h-2.8l-.45-2.05c-.6-.18-1.18-.42-1.75-.7l-1.7 1.15-2-2 1.15-1.7c-.28-.57-.52-1.15-.7-1.75L3.1 13.4v-2.8l2.05-.45c.18-.6.42-1.18.7-1.75L4.7 6.7l2-2 1.7 1.15c.57-.28 1.15-.52 1.75-.7L10.6 3.1Z"
        fill="currentColor"
        fillOpacity={0.14}
      />
      <circle cx="12" cy="12" r="5.35" strokeWidth={1.1} opacity={0.45} />
      <circle cx="12" cy="12" r="3.1" strokeWidth={1.8} />
      <circle cx="12" cy="12" r="1.05" fill="currentColor" stroke="none" />
    </svg>
  );
}

/**
 * Handcrafted octagonal craft shield seal representing Harfaa's verified architecture & protection.
 */
export function HarfaaShieldSealIcon({ className = "size-5", ...props }: IconProps) {
  return (
    <span className="harfaa-seal" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round" className={className} {...props}>
        <path d="M12 2.75 19.25 5.8v5.55c0 4.65-2.95 8.15-7.25 9.9-4.3-1.75-7.25-5.25-7.25-9.9V5.8L12 2.75Z" />
        <path d="M12 5.4 16.85 7.45v3.8c0 3.25-2 5.75-4.85 7.05-2.85-1.3-4.85-3.8-4.85-7.05v-3.8L12 5.4Z" strokeWidth={1.25} opacity={0.6} />
        <path d="m9.25 11.9 1.85 1.85 3.7-3.7" strokeWidth={2.05} />
      </svg>
    </span>
  );
}
