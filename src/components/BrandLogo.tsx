import brand from '../../assets/brand.json';

type Props = {
  size?: number;
  variant?: 'mark' | 'badge' | 'lockup';
  className?: string;
};

export function BrandLogo({ size = 20, variant = 'mark', className }: Props) {
  const badge = variant === 'badge';
  const lockup = variant === 'lockup';
  const [left, right] = size <= 24 ? brand.micro : brand.mark;
  const ink = 'var(--hh-logo-ink, #000)';
  const accent = 'var(--hh-logo-accent, ' + ink + ')';
  return (
    <svg
      width={lockup ? Math.round((size * 328) / 48) : size}
      height={size}
      viewBox={lockup ? '0 0 328 48' : '0 0 64 64'}
      role="img"
      aria-label="Half Harness"
      className={['hh-brand', className].filter(Boolean).join(' ')}
      xmlns="http://www.w3.org/2000/svg"
    >
      {badge && <rect x="1" y="1" width="62" height="62" rx="15" fill="var(--hh-logo-tile, #eef2f7)" />}
      <g transform={badge ? 'translate(9 9) scale(.72)' : lockup ? 'scale(.75)' : undefined}>
        <path d={left} fill={ink} />
        <path d={right} fill={accent} />
      </g>
      {lockup && (
        <g transform="translate(61 6)" fill={ink} fillRule="evenodd">
          {brand.word.map(({ x, d }, i) => (
            <path key={x} fill={i < 4 ? ink : accent} transform={'translate(' + x + ')'} d={d} />
          ))}
        </g>
      )}
    </svg>
  );
}
