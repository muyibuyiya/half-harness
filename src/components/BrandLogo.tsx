import brand from '../../assets/brand.json';

const ink = 'var(--hh-logo-ink, #000)';
const accent = 'var(--hh-logo-accent, ' + ink + ')';

function Wordmark() {
  return (
    <g fillRule="evenodd">
      {brand.word.map(({ x, d }, i) => (
        <path key={x} fill={i < 4 ? ink : accent} transform={`translate(${x} 0)`} d={d} />
      ))}
    </g>
  );
}

// Use only the running build's prerelease identifier, never the user's update preference.
export function titleBrandStage(version: string) {
  const stage = /^v?\d+\.\d+\.\d+-(beta|rc)(?:\.\d+)?$/i.exec(version.split('+')[0])?.[1].toLowerCase();
  return stage === 'beta' || stage === 'rc' ? stage : null;
}

export function PrereleaseLogo({ stage }: { stage: 'beta' | 'rc' }) {
  const [left, right] = brand.prerelease.micro;
  const { symbol, width, letters } = brand.prerelease[stage];
  const color = `var(--hh-${stage}, ${ink})`;
  // Compact lockup: 16px symbol, 77px wordmark and a fixed-width outlined label.
  return (
    <svg
      className="hh-brand shrink-0"
      width={100 + width}
      height="16"
      viewBox={`0 0 ${100 + width} 16`}
      role="img"
      aria-label={`Half Harness ${stage === 'beta' ? 'Beta' : 'RC'}`}
      xmlns="http://www.w3.org/2000/svg"
    >
      <g transform="scale(.25)">
        <path d={left} fill={ink} />
        <path d={right} fill={accent} />
        {stage === 'beta' ? (
          <path d={symbol} fill={color} />
        ) : (
          <path d={symbol} fill="none" stroke={color} strokeWidth="6" strokeLinejoin="round" strokeLinecap="round" />
        )}
      </g>
      <svg x="19" y="1" width="77" height="14" viewBox="0 0 264 48">
        <g transform="translate(0 6)"><Wordmark /></g>
      </svg>
      <g transform="translate(100 0)" fillRule="evenodd">
        <rect y=".5" width={width} height="15" rx="7.5" fill={`var(--hh-${stage}-bg, var(--hh-selected))`} />
        {letters.map(({ x, d }) => (
          <path key={x} transform={`translate(${x} 4)`} fill={color} d={d} />
        ))}
      </g>
    </svg>
  );
}

type Props = {
  size?: number;
  variant?: 'mark' | 'badge' | 'lockup';
  className?: string;
};

export function BrandLogo({ size = 20, variant = 'mark', className }: Props) {
  const badge = variant === 'badge';
  const lockup = variant === 'lockup';
  const [left, right] = size <= 24 ? brand.micro : brand.mark;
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
        <g transform="translate(61 6)">
          <Wordmark />
        </g>
      )}
    </svg>
  );
}
