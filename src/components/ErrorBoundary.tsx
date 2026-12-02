import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('Application ErrorBoundary caught error:', error);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    let displayMessage = this.state.message;
    try {
      const parsed = JSON.parse(this.state.message);
      if (parsed && typeof parsed.error === 'string') {
        displayMessage = parsed.error;
      }
    } catch {
      // Plain error message
    }

    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F7F8F7] dark:bg-[#0C110F] p-6">
        <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#141B18] border border-[#E4E7E4] dark:border-[#25312C] p-6 shadow-sm space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#FDF2F2] dark:bg-[#2A1617] text-[#C23B2B] dark:text-[#F87171] flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base font-bold text-[#141A17] dark:text-[#EEF3F0]">
                Something went wrong
              </h1>
              <p className="text-sm text-[#5A6660] dark:text-[#97A8A0] mt-1 break-words leading-relaxed">
                {displayMessage}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#0F6B4A] dark:bg-[#15845C] text-white text-sm font-semibold hover:bg-[#0B553A] dark:hover:bg-[#11704D] flex items-center justify-center gap-2 transition"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Reload Application</span>
          </button>
        </div>
      </div>
    );
  }
}
