import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'An unexpected simulation error occurred.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-surface text-on-surface flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-surface-container border border-error/50 rounded-md p-6 flex flex-col gap-4">
            <h1 className="font-headline text-2xl font-bold text-on-error-container">Simulation Recovery</h1>
            <p className="font-body text-sm text-on-surface-variant break-words">{this.state.message}</p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="px-4 py-2 rounded bg-primary text-on-primary font-label text-sm font-semibold self-start hover:bg-on-primary-container"
            >
              Return to Simulation
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
