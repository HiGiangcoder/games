import { useEffect } from 'react';
import { Link } from 'react-router-dom';

export function NotFoundPage() {
  useEffect(() => {
    document.title = 'Not Found — ORZ Games';
  }, []);

  return (
    <main
      className="container"
      style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        textAlign: 'center',
        gap: '14px',
        padding: '64px 20px',
      }}
    >
      <span
        style={{
          fontFamily: 'var(--font-mono)',
          fontSize: '0.9rem',
          color: 'var(--accent-primary)',
          letterSpacing: '0.12em',
        }}
      >
        404
      </span>
      <h1 style={{ margin: 0, fontSize: '2rem', letterSpacing: '-0.02em' }}>Game not found</h1>
      <p style={{ margin: 0, color: 'var(--text-secondary)', maxWidth: '400px' }}>
        The page or game you are looking for does not exist or may have moved.
      </p>
      <Link to="/" className="btn btn-primary" style={{ marginTop: '8px' }}>
        ← Back to Arcade Hub
      </Link>
    </main>
  );
}
