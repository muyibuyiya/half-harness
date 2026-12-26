declare const __APP_VERSION__: string | undefined;

/**
 * Single source of truth for the Half Harness application version,
 * injected at build/test time from package.json via Vite & esbuild define.
 */
export const APP_VERSION: string =
  typeof __APP_VERSION__ === 'string' && __APP_VERSION__.trim()
    ? __APP_VERSION__
    : '1.2.0';
