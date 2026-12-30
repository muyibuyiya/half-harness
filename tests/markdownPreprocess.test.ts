import { describe, expect, it } from 'vitest';
import { isLikelyFilePath, preprocessMarkdown } from '../src/components/MarkdownRenderer';
import { splitDisplayPath } from '../src/components/FileTypeIcon';

describe('preprocessMarkdown', () => {
  it('does not corrupt closing ** followed by CJK opening parenthesis', () => {
    expect(preprocessMarkdown('**改法**（`valorant-dump/Vfx.cs`）：')).toBe(
      '**改法**（`valorant-dump/Vfx.cs`）：'
    );
    expect(preprocessMarkdown('**2,007**（分布在 200 个皮肤）')).toBe(
      '**2,007**（分布在 200 个皮肤）'
    );
    expect(preprocessMarkdown('**只重跑含曲线的 664 个 binding**（新脚本）')).toBe(
      '**只重跑含曲线的 664 个 binding**（新脚本）'
    );
  });

  it('fixes CJK punctuation CommonMark boundary edge cases around paired bold spans', () => {
    expect(preprocessMarkdown('**时间：**2026')).toBe('**时间：** 2026');
    expect(preprocessMarkdown('前**「词」**后')).toBe('前 **「词」** 后');
    expect(preprocessMarkdown('说明**（重点）**结束')).toBe('说明 **（重点）** 结束');
  });

  it('trims accidental inner spaces inside bold markers', () => {
    expect(preprocessMarkdown('**改法 **（说明）')).toBe('**改法**（说明）');
    expect(preprocessMarkdown('** 6,680 **（无异常）')).toBe('**6,680**（无异常）');
  });

  it('leaves inline code and fenced code blocks untouched', () => {
    expect(preprocessMarkdown('示例 `**改法**（` 与 `**时间：**2026`')).toBe(
      '示例 `**改法**（` 与 `**时间：**2026`'
    );
    const fenced = '```md\n    **改法**（\n**时间：**2026\n```';
    expect(preprocessMarkdown(fenced)).toBe(fenced);
  });
});

describe('file link detection and display splitting', () => {
  it('recognizes Windows absolute paths, spaced paths, and relative paths', () => {
    expect(isLikelyFilePath('D:\\HH\\pascal-relay\\README.md')).toBe(true);
    expect(isLikelyFilePath('D:\\AGY\\Half Harness\\HANDOVER.md')).toBe(true);
    expect(isLikelyFilePath('valorant-dump/Vfx.cs')).toBe(true);
    expect(isLikelyFilePath('src/components/TopTitleBar.tsx')).toBe(true);
    expect(isLikelyFilePath('%TEMP%')).toBe(false);
    expect(isLikelyFilePath('https://example.com/readme.md')).toBe(false);
  });

  it('splits basename, directory path, and extension cleanly', () => {
    expect(splitDisplayPath('D:\\HH\\pascal-relay\\README.md')).toEqual({
      baseName: 'README.md',
      dirPath: 'D:\\HH\\pascal-relay',
      ext: 'md'
    });
    expect(splitDisplayPath('src/components/RightDrawer.tsx')).toEqual({
      baseName: 'RightDrawer.tsx',
      dirPath: 'src/components',
      ext: 'tsx'
    });
    expect(splitDisplayPath('HANDOVER.md')).toEqual({
      baseName: 'HANDOVER.md',
      dirPath: '',
      ext: 'md'
    });
  });
});
