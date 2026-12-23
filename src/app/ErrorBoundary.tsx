import { Component, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
  /** The page always opens its stored build, so a plain reload could never leave a broken one for a waiting fix. */
  reload: () => void;
}

export class ErrorBoundary extends Component<Props, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="app">
        <main className="page">
          <div className="card">
            <h2>Κάτι πήγε στραβά</h2>
            <p>Ανανέωσε τη σελίδα για να συνεχίσεις.</p>
            <button type="button" className="btn btn-primary" onClick={this.props.reload}>
              Ανανέωση
            </button>
          </div>
        </main>
      </div>
    );
  }
}
