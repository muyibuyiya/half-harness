import { brandAccent } from '../brandColor';
import { useEffect } from 'react';
import type { HarnessConfig } from '../types';

/**
 * Synchronizes document root theme attributes, glass tint, typography,
 * and custom accent CSS variables whenever appearance config changes.
 */
export function useThemeCssVars(config: HarnessConfig | null): void {
  useEffect(() => {
    if (!config) return;
    const root = document.documentElement;
    root.setAttribute('data-theme', config.theme);
    root.setAttribute('data-glass-tint', config.glassTint || 'prism');
    const glassOpacity =
      typeof config.glassOpacity === 'number' && Number.isFinite(config.glassOpacity)
        ? Math.max(15, Math.min(95, config.glassOpacity))
        : 45;
    root.style.setProperty('--hh-glass-alpha-scale', (glassOpacity / 45).toFixed(3));
    root.setAttribute('data-contrast', config.highContrast ? 'high' : 'default');
    root.style.setProperty('--hh-font-size', `${config.fontSize || 14}px`);
    root.style.setProperty('--hh-font-weight', String(config.fontWeight || 400));

    if (config.fontFamily === 'mono') {
      root.style.setProperty(
        '--hh-font-sans',
        '"SF Mono", "JetBrains Mono", "Cascadia Code", Consolas, "PingFang SC", monospace'
      );
    } else if (config.fontFamily === 'system') {
      root.style.setProperty(
        '--hh-font-sans',
        'system-ui, "Segoe UI", "PingFang SC", "Microsoft YaHei UI", sans-serif'
      );
    } else if (config.fontFamily === 'custom' && config.customFontFamily?.trim()) {
      root.style.setProperty(
        '--hh-font-sans',
        `"${config.customFontFamily.trim()}", "MiSans VF", "PingFang SC", sans-serif`
      );
    } else if (config.fontFamily === 'inter') {
      root.style.setProperty(
        '--hh-font-sans',
        '"Inter", "MiSans VF", "PingFang SC", "Microsoft YaHei UI", sans-serif'
      );
    } else {
      root.style.setProperty(
        '--hh-font-sans',
        '"MiSans VF", "MiSans", "Inter", "Segoe UI", "PingFang SC", "Microsoft YaHei UI", sans-serif'
      );
    }

    if (/^#[0-9a-fA-F]{6}$/.test(config.accentColor || '')) {
      const hex = config.accentColor;
      const r = parseInt(hex.slice(1, 3), 16);
      const g = parseInt(hex.slice(3, 5), 16);
      const b = parseInt(hex.slice(5, 7), 16);
      root.style.setProperty('--hh-accent', hex);
      root.style.setProperty('--hh-accent-soft', `rgba(${r}, ${g}, ${b}, 0.13)`);
    } else {
      root.style.removeProperty('--hh-accent');
      root.style.removeProperty('--hh-accent-soft');
    }
    if (config.theme === 'liquid' || config.theme === 'frosted') {
      const accent = getComputedStyle(root).getPropertyValue('--hh-accent').trim();
      root.style.setProperty('--hh-brand-color', brandAccent(accent, config.glassTint === 'obsidian'));
    } else {
      root.style.removeProperty('--hh-brand-color');
    }
  }, [
    config?.theme,
    config?.glassTint,
    config?.glassOpacity,
    config?.highContrast,
    config?.fontSize,
    config?.fontWeight,
    config?.fontFamily,
    config?.customFontFamily,
    config?.accentColor
  ]);
}
