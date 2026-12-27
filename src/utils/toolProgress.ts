import type { ToolCallRecord } from '../types';

const read = ['read_file', 'read_document'];
const write = ['write_file', 'edit_file'];
const groupable = new Set([...read, ...write, 'list_dir', 'grep_files', 'web_search', 'fetch_url']);
type Item = { kind: 'single'; tc: ToolCallRecord } |
  { kind: 'batch'; key: string; name: string; items: ToolCallRecord[] };

// Collapsing a write must never hide a pending decision or an error.
export function groupConsecutiveTools(calls: ToolCallRecord[]) {
  const out: Item[] = [];
  for (const tc of calls) {
    const last = out.at(-1);
    if (tc.status === 'done' && groupable.has(tc.name)) {
      if (last?.kind === 'batch' && last.name === tc.name) {
        last.items.push(tc);
        continue;
      }
      if (last?.kind === 'single' && last.tc.name === tc.name && last.tc.status === 'done') {
        out[out.length - 1] = { kind: 'batch', name: tc.name, key: 'batch-' + last.tc.id, items: [last.tc,tc] };
        continue;
      }
    }
    out.push({kind:'single',tc});
  }
  return out;
}

export function groupLabel(name: string, calls: ToolCallRecord[]) {
  const n = calls.length;
  if (read.includes(name) || write.includes(name)) {
    const paths = calls.map(t => t.filePath || t.args?.path);
    if (paths.every(p => typeof p === 'string' && p))
      return (read.includes(name) ? '已阅读 ' : '已修改 ') + new Set(paths).size + ' 个文件';
  }
  if (name === 'web_search') return '已搜索网页 ' + n + ' 次';
  if (name === 'fetch_url') return '已抓取网页 ' + n + ' 次';
  if (name === 'grep_files') return '已检索代码 ' + n + ' 次';
  if (name === 'list_dir') return '已浏览目录 ' + n + ' 次';
  return '已执行 ' + n + ' 次 ' + name;
}

export function activeWork(tc?: ToolCallRecord) {
  if (!tc) return '';
  if (tc.status === 'pending_approval') return '等待审批';
  if (tc.status !== 'running') return '';
  if (tc.name === 'run_command') {
    const cmd = String(tc.args?.command || '');
    if (/\b(typecheck|tsc)\b/i.test(cmd)) return '正在运行类型检查';
    if (/\b(test|vitest|pytest|jest)\b/i.test(cmd)) return '正在运行测试';
    return '正在执行命令';
  }
  if (read.includes(tc.name)) return '正在阅读文件';
  if (write.includes(tc.name)) return '正在修改文件';
  if (tc.name === 'grep_files') return '正在检索代码';
  if (tc.name === 'ask_user') return '等待你的回答';
  if (tc.name === 'start_background_process') return '正在启动后台任务';
  return '正在执行 ' + tc.name;
}

export function elapsed(calls: ToolCallRecord[], now: number) {
  return Math.max(0, Math.max(...calls.map(t => t.finishedAt ?? now)) - Math.min(...calls.map(t => t.startedAt)));
}
