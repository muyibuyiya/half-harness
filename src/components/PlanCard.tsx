import React, { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  CircleDot,
  ClipboardList,
  Loader2,
  MinusCircle,
  Play,
  X
} from 'lucide-react';
import type { ExecutionMode, PlanStepItem } from '../types';

export const PlanCard: React.FC<{
  title?: string;
  steps: PlanStepItem[];
  executionMode: ExecutionMode;
  running: boolean;
  onApproveAndExecute: () => void;
  onDismiss: () => void;
}> = ({ title, steps, executionMode, running, onApproveAndExecute, onDismiss }) => {
  const [collapsed, setCollapsed] = useState(false);
  if (steps.length === 0) return null;

  const doneCount = steps.filter((s) => s.status === 'done').length;

  return (
    <div
      className="mx-auto mb-2 w-full max-w-[768px] overflow-hidden rounded-2xl text-[12.5px]"
      style={{
        backgroundColor: 'var(--hh-card)',
        border:
          executionMode === 'plan'
            ? '1.5px solid var(--hh-accent)'
            : '1px solid var(--hh-border)',
        boxShadow: 'var(--hh-bevel)'
      }}
    >
      <div className="flex items-center justify-between gap-2 px-3.5 py-2">
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <ClipboardList className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--hh-accent)' }} />
          <span className="truncate font-semibold" style={{ color: 'var(--hh-fg)' }}>
            {title || (executionMode === 'plan' ? '执行计划草案（Plan Mode）' : '实时任务清单')}
          </span>
          <span
            className="tabular-nums shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-medium"
            style={{ backgroundColor: 'var(--hh-well)', color: 'var(--hh-fg-muted)' }}
          >
            {doneCount} / {steps.length}
          </span>
          {collapsed ? (
            <ChevronRight className="h-3.5 w-3.5 opacity-60" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5 opacity-60" />
          )}
        </button>

        <div className="flex shrink-0 items-center gap-1.5">
          {executionMode === 'plan' && !running && (
            <button
              type="button"
              onClick={onApproveAndExecute}
              className="hh-btn-primary px-3 py-1 text-[11.5px]"
            >
              <Play className="h-3 w-3" />
              批准计划并执行
            </button>
          )}
          <button type="button" onClick={onDismiss} title="隐藏清单" className="hh-btn-icon">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {!collapsed && (
        <div
          className="max-h-48 space-y-1.5 overflow-y-auto px-3.5 py-2.5"
          style={{ borderTop: '1px solid var(--hh-divider)' }}
        >
          {steps.map((step) => (
            <div key={step.id} className="flex items-start gap-2 leading-5">
              {step.status === 'done' ? (
                <CheckCircle2
                  className="mt-0.5 h-3.5 w-3.5 shrink-0"
                  style={{ color: 'var(--hh-green)' }}
                />
              ) : step.status === 'in_progress' ? (
                running ? (
                  <Loader2
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin"
                    style={{ color: 'var(--hh-accent)' }}
                  />
                ) : (
                  <CircleDot
                    className="mt-0.5 h-3.5 w-3.5 shrink-0"
                    style={{ color: 'var(--hh-accent)' }}
                  />
                )
              ) : step.status === 'skipped' ? (
                <MinusCircle
                  className="mt-0.5 h-3.5 w-3.5 shrink-0"
                  style={{ color: 'var(--hh-fg-subtle)' }}
                />
              ) : (
                <Circle
                  className="mt-0.5 h-3.5 w-3.5 shrink-0"
                  style={{ color: 'var(--hh-fg-subtle)' }}
                />
              )}
              <span
                className={step.status === 'done' || step.status === 'skipped' ? 'line-through opacity-65' : ''}
                style={{ color: step.status === 'in_progress' ? 'var(--hh-fg)' : 'var(--hh-fg-secondary)' }}
              >
                {step.title}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
