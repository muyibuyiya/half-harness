import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  areaName?: string;
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  errorStack: string;
}

/**
 * Resilient local/global React Error Boundary so an unexpected rendering exception
 * inside any pane, modal, or drawer degrades gracefully with one-click recovery
 * instead of blanking the entire workbench.
 */
export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '', errorStack: '' };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const err = error instanceof Error ? error : new Error(String(error));
    return {
      hasError: true,
      errorMessage: err.message || '渲染发生未知错误',
      errorStack: err.stack || ''
    };
  }

  override componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    console.error(`[Half Harness ErrorBoundary:${this.props.areaName ?? 'root'}]`, error, info);
  }

  private handleReset = () => {
    this.setState({ hasError: false, errorMessage: '', errorStack: '' });
  };

  override render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <div
        className="flex h-full w-full flex-col items-center justify-center p-6 text-center"
        style={{ backgroundColor: 'var(--hh-bg)', color: 'var(--hh-fg)' }}
      >
        <div
          className="w-full max-w-md rounded-2xl p-5 text-left"
          style={{
            backgroundColor: 'var(--hh-card)',
            border: '1px solid var(--hh-border)',
            boxShadow: 'var(--hh-shadow-md)'
          }}
        >
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
              style={{ backgroundColor: 'var(--hh-red-bg)', color: 'var(--hh-red)' }}
            >
              <AlertTriangle className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[13.5px] font-semibold">
                {this.props.areaName ? `${this.props.areaName} 遇到渲染异常` : '界面遇到渲染异常'}
              </div>
              <div className="truncate text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                其他面板与后台任务不受影响
              </div>
            </div>
          </div>

          <div
            className="hh-code-font mt-3 rounded-xl px-3 py-2 text-[11.5px] break-words"
            style={{
              backgroundColor: 'var(--hh-well)',
              border: '1px solid var(--hh-border)',
              color: 'var(--hh-red)'
            }}
          >
            {this.state.errorMessage}
          </div>

          {this.state.errorStack && (
            <details className="mt-2">
              <summary className="cursor-pointer text-[11px]" style={{ color: 'var(--hh-fg-muted)' }}>
                查看详细堆栈
              </summary>
              <pre
                className="hh-code-font mt-1.5 max-h-36 overflow-auto whitespace-pre-wrap rounded-lg p-2 text-[10px]"
                style={{ backgroundColor: 'var(--hh-well)', color: 'var(--hh-fg-secondary)' }}
              >
                {this.state.errorStack}
              </pre>
            </details>
          )}

          <div className="mt-4 flex justify-end">
            <button
              type="button"
              onClick={this.handleReset}
              className="inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-[12px] font-semibold"
              style={{ backgroundColor: 'var(--hh-accent)', color: 'var(--hh-accent-fg)' }}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              重新加载此区域
            </button>
          </div>
        </div>
      </div>
    );
  }
}
