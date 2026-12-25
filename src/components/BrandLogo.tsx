import React from 'react';

export const BrandLogo: React.FC<{
  size?: number;
  variant?: 'mark' | 'badge';
  className?: string;
}> = ({ size = 20, variant = 'mark', className = '' }) => {
  // Sculptural Fluid Arch H inspired by organic parabolic arch geometry:
  // slender ascending pillars, poised bridge waist, soaring parabolic underside arch with tapered feet.
  const pathD =
    'M 21.8 11.2 ' +
    'C 22.3 20.5, 25.0 27.0, 32.0 27.0 ' +
    'C 39.0 27.0, 41.7 20.5, 42.2 11.2 ' +
    'C 42.4 8.8, 44.5 7.8, 46.5 8.8 ' +
    'C 48.2 9.6, 48.7 11.8, 48.1 15.2 ' +
    'C 46.5 24.5, 47.2 37.5, 53.6 50.6 ' +
    'C 54.5 52.4, 53.2 54.6, 51.0 54.4 ' +
    'C 48.5 54.1, 46.3 51.8, 44.2 47.4 ' +
    'C 40.9 40.4, 37.0 34.4, 32.0 34.4 ' +
    'C 27.0 34.4, 23.1 40.4, 19.8 47.4 ' +
    'C 17.7 51.8, 15.5 54.1, 13.0 54.4 ' +
    'C 10.8 54.6, 9.5 52.4, 10.4 50.6 ' +
    'C 16.8 37.5, 17.5 24.5, 15.9 15.2 ' +
    'C 15.3 11.8, 15.8 9.6, 17.5 8.8 ' +
    'C 19.5 7.8, 21.6 8.8, 21.8 11.2 Z';

  if (variant === 'badge') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        aria-label="Half Harness"
      >
        <defs>
          <linearGradient id="hh-badge-bg" x1="8" y1="4" x2="56" y2="60" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="100%" stopColor="#EDF1F7" />
          </linearGradient>
        </defs>
        <rect
          x="2"
          y="2"
          width="60"
          height="60"
          rx="16"
          fill="url(#hh-badge-bg)"
          stroke="rgba(15, 23, 42, 0.09)"
          strokeWidth="1.2"
        />
        <g transform="translate(8.3, 8.0) scale(0.74)">
          <path d={pathD} fill="#16181E" />
        </g>
      </svg>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Half Harness"
    >
      <path d={pathD} fill="currentColor" />
    </svg>
  );
};
