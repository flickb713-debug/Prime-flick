import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'An unexpected application error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Application ErrorBoundary caught:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      let parsedDetail: string | null = null;
      try {
        const parsed = JSON.parse(this.state.errorMessage) as {
          error?: string;
          operationType?: string;
          path?: string;
        };
        if (parsed.error) {
          parsedDetail = `${parsed.error}${parsed.path ? ` (${parsed.operationType ?? 'op'} on ${parsed.path})` : ''}`;
        }
      } catch {
        parsedDetail = null;
      }

      return (
        <div className="min-h-screen bg-[#09090D] text-white flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-[#121218] border border-white/[0.08] rounded-2xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3">
              <div className="w-2.5 h-2.5 rounded-full bg-[#DC143C]" />
              <h1 className="text-lg font-display font-bold tracking-tight">Something went wrong</h1>
            </div>
            <p className="text-sm text-zinc-400 leading-relaxed">
              {parsedDetail ?? this.state.errorMessage}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#DC143C] hover:bg-[#b91032] text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              Reload PRIME FLICK
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
