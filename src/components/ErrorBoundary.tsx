import React from 'react';
import { AlertTriangle, Home, RotateCw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  fallbackTitle?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string | null;
}

function getSafeErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    const clean = error.message.trim();
    if (clean && clean.length <= 220) {
      return clean;
    }
  }
  return 'An unexpected rendering error occurred while displaying this view.';
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: null,
  };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: getSafeErrorMessage(error),
    };
  }

  public componentDidCatch(error: Error, info: React.ErrorInfo): void {
    // Keep diagnostic details in the developer console only.
    console.error('[ErrorBoundary] Uncaught render error:', error, info.componentStack);
  }

  private handleReload = (): void => {
    window.location.reload();
  };

  private handleReturnToOverview = (): void => {
    this.setState({ hasError: false, errorMessage: null });
    window.location.assign('/');
  };

  public render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const title = this.props.fallbackTitle ?? 'Something went wrong';

    return (
      <div className="flex min-h-screen items-center justify-center bg-[#050914] px-4 py-12 text-slate-100">
        <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-[#0B1120] p-6 shadow-2xl">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-red-500/30 bg-red-500/10 text-red-400">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base font-semibold text-slate-100">{title}</h1>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                The Payvora Admin Console encountered an unexpected error and safely halted this
                view to prevent inconsistent state.
              </p>
            </div>
          </div>

          {this.state.errorMessage ? (
            <div className="mt-4 rounded-lg border border-slate-800 bg-[#060913] px-3 py-2.5 text-xs text-slate-300 break-words">
              {this.state.errorMessage}
            </div>
          ) : null}

          <div className="mt-5 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-blue-500"
            >
              <RotateCw className="h-3.5 w-3.5" />
              Reload Console
            </button>
            <button
              type="button"
              onClick={this.handleReturnToOverview}
              className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-900/70 px-4 text-xs font-semibold text-slate-200 transition-colors hover:border-slate-600 hover:bg-slate-800"
            >
              <Home className="h-3.5 w-3.5" />
              Return to Overview
            </button>
          </div>
        </div>
      </div>
    );
  }
}
