import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { UsageRecord } from './types';

const MAX_RECORDS = 5000;

export class UsageStore {
  private records: UsageRecord[] = [];

  constructor(private filePath: string) {
    this.load();
  }

  private load(): void {
    if (!existsSync(this.filePath)) return;
    try {
      const parsed = JSON.parse(readFileSync(this.filePath, 'utf8'));
      if (Array.isArray(parsed)) {
        this.records = parsed;
      }
    } catch {
      this.records = [];
    }
  }

  private save(): void {
    mkdirSync(path.dirname(this.filePath), { recursive: true });
    writeFileSync(this.filePath, JSON.stringify(this.records), 'utf8');
  }

  record(item: UsageRecord): void {
    this.records.push(item);
    if (this.records.length > MAX_RECORDS) {
      this.records = this.records.slice(-MAX_RECORDS);
    }
    this.save();
  }

  list(): UsageRecord[] {
    return [...this.records].sort((a, b) => b.timestamp - a.timestamp);
  }

  clear(): UsageRecord[] {
    this.records = [];
    this.save();
    return [];
  }

  exportCsv(): string {
    const header = [
      'Timestamp',
      'Project',
      'Provider',
      'Protocol',
      'Model',
      'InputTokens',
      'OutputTokens',
      'TotalTokens',
      'DurationMs',
      'TokPerSec',
      'EstimatedCostUSD'
    ].join(',');
    const esc = (v: string | number | undefined) => {
      const s = String(v ?? '');
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const rows = this.list().map((r) =>
      [
        new Date(r.timestamp).toISOString(),
        r.projectName,
        r.endpointName,
        r.protocol,
        r.model,
        r.inputTokens,
        r.outputTokens,
        r.inputTokens + r.outputTokens,
        r.durationMs,
        r.tokPerSec,
        r.estimatedCostUsd ?? ''
      ]
        .map(esc)
        .join(',')
    );
    return [header, ...rows].join('\n');
  }
}
