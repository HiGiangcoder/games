import { useEffect, useState, type FormEvent } from 'react';
import { signIn } from '@/lib/auth';
import './AuthModal.css';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess?: (username: string) => void;
}

export function AuthModal({ open, onClose, onSuccess }: AuthModalProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setError(null);
    }
  }, [open]);

  if (!open) {
    return null;
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      const err = await signIn(username, password);
      if (err) {
        setError(err);
        return;
      }
      setUsername('');
      setPassword('');
      onSuccess?.(username.trim());
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-overlay" role="dialog" aria-modal="true" aria-label="Login">
      <form className="auth-modal" onSubmit={handleSubmit}>
        <h2 className="auth-title">Login</h2>
        <p className="auth-sub">Pick a username + password. First time creates your account; next time signs you in.</p>
        <label className="auth-field">
          <span>Username</span>
          <input
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoFocus
            autoComplete="username"
          />
        </label>
        <label className="auth-field">
          <span>Password</span>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
          />
        </label>
        {error && <p className="auth-error">{error}</p>}
        <div className="auth-actions">
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Please wait…' : 'Login / Register'}</button>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </div>
  );
}
