import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BrandLogo, PrereleaseLogo, titleBrandStage } from '../src/components/BrandLogo';

describe('title bar branding', () => {
  it.each([
    ['1.3.0-beta.1', 'beta'],
    ['1.3.0-beta.2+win.x64', 'beta'],
    ['v1.3.0-rc.1', 'rc'],
    ['1.3.0-RC', 'rc'],
    ['1.3.0', null],
    ['1.3.0+build-beta.1', null],
    ['1.3.0-dev.1', null],
    ['1.3.0-betatest', null]
  ])('selects the mark for %s', (version, expected) => {
    expect(titleBrandStage(version as string)).toBe(expected);
  });

  it('keeps the original stable wordmark and fits both stages in the compact header', () => {
    const stable = renderToStaticMarkup(createElement(BrandLogo, { variant: 'lockup', size: 16 }));
    expect(stable).toContain('aria-label="Half Harness"');
    expect(stable).not.toContain('<rect');
    for (const stage of ['beta', 'rc'] as const) {
      const logo = renderToStaticMarkup(createElement(PrereleaseLogo, { stage }));
      expect(logo).toContain(`aria-label="Half Harness ${stage === 'beta' ? 'Beta' : 'RC'}"`);
      expect(logo).toContain(`--hh-${stage}`);
      expect(logo).not.toContain('<rect');
      expect(Number(logo.match(/width="(\d+)"/)?.[1])).toBeLessThanOrEqual(100);
    }
  });
});
