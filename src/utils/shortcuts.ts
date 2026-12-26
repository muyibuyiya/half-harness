import type { ShortcutActionId } from '../types';

export const DEFAULT_SHORTCUTS: Record<ShortcutActionId, string> = {
  search: 'Ctrl+K',
  newChat: 'Ctrl+N',
  settings: 'Ctrl+,',
  toggleSidebar: 'Ctrl+B',
  toggleTerminal: 'Ctrl+J',
  navBack: 'Alt+ArrowLeft',
  navForward: 'Alt+ArrowRight',
  prevConv: 'Alt+ArrowUp',
  nextConv: 'Alt+ArrowDown'
};

export const SHORTCUT_META: Array<{
  id: ShortcutActionId;
  group: '导航' | '工作区';
  label: string;
}> = [
  { id: 'search', group: '导航', label: '打开全局搜索 / 对话选择器' },
  { id: 'newChat', group: '导航', label: '新建对话' },
  { id: 'settings', group: '导航', label: '打开设置面板' },
  { id: 'navBack', group: '导航', label: '后退到上一个浏览的对话' },
  { id: 'navForward', group: '导航', label: '前进到下一个对话' },
  { id: 'prevConv', group: '导航', label: '选择列表上一个对话' },
  { id: 'nextConv', group: '导航', label: '选择列表下一个对话' },
  { id: 'toggleSidebar', group: '工作区', label: '展开 / 收起左侧边栏' },
  { id: 'toggleTerminal', group: '工作区', label: '展开 / 收起内置终端' }
];

export function formatKeyEventToCombo(e: KeyboardEvent): string | null {
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return null;
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');

  let key = e.key;
  if (key.length === 1) key = key.toUpperCase();
  if (key === ' ') key = 'Space';
  parts.push(key);
  return parts.join('+');
}

export function matchesShortcut(e: KeyboardEvent, combo: string | undefined): boolean {
  if (!combo || !combo.trim()) return false;
  const tokens = combo.split('+').map((t) => t.trim());
  const wantCtrl = tokens.includes('Ctrl');
  const wantAlt = tokens.includes('Alt');
  const wantShift = tokens.includes('Shift');
  const mainKey = tokens[tokens.length - 1];

  if ((e.ctrlKey || e.metaKey) !== wantCtrl) return false;
  if (e.altKey !== wantAlt) return false;
  if (e.shiftKey !== wantShift) return false;

  const actualKey = e.key.length === 1 ? e.key.toUpperCase() : e.key === ' ' ? 'Space' : e.key;
  return actualKey.toLowerCase() === mainKey.toLowerCase();
}

export function prettyShortcutLabel(combo: string): string {
  const isMac = typeof window !== 'undefined' && window.halfHarness?.platform === 'darwin';
  return combo
    .replace(/\bCtrl\b/g, isMac ? '⌘' : 'Ctrl')
    .replace(/\bAlt\b/g, isMac ? '⌥' : 'Alt')
    .replace('ArrowLeft', '←')
    .replace('ArrowRight', '→')
    .replace('ArrowUp', '↑')
    .replace('ArrowDown', '↓')
    .replace(/\+/g, ' + ');
}
