import { Component, type ErrorInfo, type ReactNode } from 'react';
import { GlassButton } from './liquid-glass/glass-button';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'An unexpected error occurred.',
    };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('ErrorBoundary caught error:', error, errorInfo);
  }

  public render(): ReactNode {
    if (this.state.hasError) {
      let friendly = 'Something went wrong while loading VocalWave.';
      if (this.state.message.includes('Missing or insufficient permissions')) {
        friendly = 'Your session lacks permission to access that cloud record. Try signing in again.';
      } else if (this.state.message.includes('Quota exceeded')) {
        friendly = 'Cloud database daily quota was exceeded. Local offline studio storage still works.';
      }

      return (
        <div className="min-h-dvh bg-black text-zinc-100 flex items-center justify-center p-6">
          <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#09090b] p-6 space-y-4">
            <h1 className="font-display text-lg font-semibold text-white">
              Unable to complete request
            </h1>
            <p className="text-sm text-zinc-400 leading-relaxed">{friendly}</p>
            <GlassButton
              size="md"
              material="tinted"
              className="bg-white text-black"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.reload();
              }}
            >
              Reload VocalWave
            </GlassButton>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
