import type { SVGProps } from 'react';

export interface HalfSkyIconProps extends SVGProps<SVGSVGElement> {
  size?: number | string;
  strokeWidth?: number | string;
}

/**
 * Custom brand icon for HalfSky: rounded screen viewfinder corners framing
 * a crisp diagonal pointer. Designed to match Lucide's 24x24 optical weight.
 */
export function HalfSkyIcon({
  size = 18,
  strokeWidth = 1.85,
  className,
  ...rest
}: HalfSkyIconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      {...rest}
    >
      {/* Rounded viewfinder corners */}
      <path d="M3.5 8V6a2.5 2.5 0 0 1 2.5-2.5h2" />
      <path d="M16 3.5h2A2.5 2.5 0 0 1 20.5 6v2" />
      <path d="M8 20.5H6A2.5 2.5 0 0 1 3.5 18v-2" />
      <path d="M20.5 16v2a2.5 2.5 0 0 1-2.5 2.5h-2" />
      {/* Diagonal pointer */}
      <path
        d="M8.5 8.5l7.7 2.9-3.2 1.6-1.6 3.2-2.9-7.7Z"
        fill="currentColor"
        fillOpacity="0.16"
      />
    </svg>
  );
}
