import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Link } from 'react-router-dom';

interface ErrorBoundaryProps {
  children: ReactNode;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'An unexpected error occurred while running this game.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[Game ErrorBoundary]', error, info.componentStack);
  }

  private handleRetry = () => {
    this.setState({ hasError: false, message: '' });
    this.props.onReset?.();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            textAlign: 'center',
            gap: '14px',
            padding: '48px 24px',
            maxWidth: '460px',
          }}
        >
          <div style={{ fontSize: '2.2rem' }} aria-hidden="true">
            ⚠️
          </div>
          <h2 style={{ margin: 0, fontSize: '1.25rem' }}>This game hit a snag</h2>
          <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.92rem' }}>
            {this.state.message}
          </p>
          <div style={{ display: 'flex', gap: '10px', marginTop: '6px' }}>
            <button type="button" className="btn btn-primary" onClick={this.handleRetry}>
              Reload Game
            </button>
            <Link to="/" className="btn">
              Back to Hub
            </Link>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
