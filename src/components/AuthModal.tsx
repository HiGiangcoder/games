import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { registerAccount, signIn } from '@/lib/auth';
import './AuthModal.css';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess?: (username: string) => void;
}

type AuthMode = 'login' | 'register';

export function AuthModal({ open, onClose, onSuccess }: AuthModalProps) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [privacyConsent, setPrivacyConsent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setError(null);
      setConfirmPassword('');
      setPrivacyConsent(false);
    }
  }, [open]);

  if (!open) {
    return null;
  }

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError(null);
    setConfirmPassword('');
    setPrivacyConsent(false);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    if (mode === 'register') {
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
      if (!privacyConsent) {
        setError('Please read and agree to the Privacy Policy before creating an account.');
        return;
      }
    }

    setBusy(true);
    try {
      const err =
        mode === 'register'
          ? await registerAccount(username, password, privacyConsent)
          : await signIn(username, password);
      if (err) {
        setError(err);
        return;
      }
      const cleanName = username.trim();
      setUsername('');
      setPassword('');
      setConfirmPassword('');
      setPrivacyConsent(false);
      onSuccess?.(cleanName);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="auth-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'register' ? 'Create Account' : 'Login'}
    >
      <form className="auth-modal" onSubmit={handleSubmit}>
        <div className="auth-tabs" role="tablist" aria-label="Account mode">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'login'}
            className={`auth-tab ${mode === 'login' ? 'auth-tab-active' : ''}`}
            onClick={() => switchMode('login')}
          >
            Login
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'register'}
            className={`auth-tab ${mode === 'register' ? 'auth-tab-active' : ''}`}
            onClick={() => switchMode('register')}
          >
            Register
          </button>
        </div>

        <h2 className="auth-title">{mode === 'register' ? 'Create Account' : 'Login'}</h2>
        <p className="auth-sub">
          {mode === 'register'
            ? 'Choose a unique username (3–20 chars) and password (min 6 chars). Messages are encrypted at rest with AES-256-GCM.'
            : 'Sign in with your existing ORZ Games account.'}
        </p>

        <label className="auth-field">
          <span>Username</span>
          <input
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            maxLength={20}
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
            maxLength={128}
            autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
          />
        </label>

        {mode === 'register' && (
          <>
            <label className="auth-field">
              <span>Confirm password</span>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                maxLength={128}
                autoComplete="new-password"
              />
            </label>

            <label className="auth-consent">
              <input
                type="checkbox"
                checked={privacyConsent}
                onChange={(e) => setPrivacyConsent(e.target.checked)}
              />
              <span>
                I have read and agree to the{' '}
                <Link to="/privacy" onClick={onClose}>
                  Privacy Policy &amp; Data Protection Notice
                </Link>{' '}
                (encrypted chat storage, cybersecurity access logs &amp; prohibited-content rules).
              </span>
            </label>
          </>
        )}

        {error && (
          <p className="auth-error" role="alert">
            {error}
          </p>
        )}

        <div className="auth-actions">
          <button
            type="submit"
            className="btn btn-primary"
            disabled={busy || (mode === 'register' && !privacyConsent)}
          >
            {busy ? 'Please wait…' : mode === 'register' ? 'Create Account' : 'Login'}
          </button>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
        </div>

        <p className="auth-switch">
          {mode === 'login' ? (
            <>
              New here?{' '}
              <button type="button" className="auth-link-btn" onClick={() => switchMode('register')}>
                Create an account
              </button>
            </>
          ) : (
            <>
              Already have an account?{' '}
              <button type="button" className="auth-link-btn" onClick={() => switchMode('login')}>
                Sign in
              </button>
            </>
          )}
        </p>
      </form>
    </div>
  );
}
