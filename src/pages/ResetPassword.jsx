import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import logoImg from '../assets/Money Flow 360 Logo.png';
import PasswordInput from '../components/PasswordInput.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { resetPassword, verifyResetToken } from '../services/api.js';

const MIN_PASSWORD_LENGTH = 15;
const MAX_PASSWORD_BYTES = 72;

function getUtf8ByteLength(value) {
  return new TextEncoder().encode(value).length;
}

function ResetPassword() {
  const { token } = useParams();
  const navigate = useNavigate();
  const { logout } = useAuth();

  const [tokenStatus, setTokenStatus] = useState('verifying'); // 'verifying' | 'valid' | 'invalid'
  const [tokenError, setTokenError] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  useEffect(() => {
    if (!token) {
      setTokenStatus('invalid');
      setTokenError(
        'This password reset link is invalid or incomplete. Please request a new reset link.',
      );
      return;
    }

    let isMounted = true;
    setTokenStatus('verifying');
    setTokenError('');

    async function validateToken() {
      try {
        const result = await verifyResetToken(token);
        if (!isMounted) return;
        if (result && result.valid) {
          setTokenStatus('valid');
        } else {
          setTokenStatus('invalid');
          setTokenError(
            result?.message ||
              'This password reset link is invalid, expired, or has already been used. Please request a new reset link.',
          );
        }
      } catch (err) {
        if (!isMounted) return;
        setTokenStatus('invalid');
        setTokenError(
          err.message ||
            'This password reset link is invalid, expired, or has already been used. Please request a new reset link.',
        );
      }
    }

    validateToken();
    return () => {
      isMounted = false;
    };
  }, [token]);

  useEffect(() => {
    if (!successMessage) return undefined;
    const redirectTimer = setTimeout(() => {
      navigate('/login', { replace: true });
    }, 3000);
    return () => clearTimeout(redirectTimer);
  }, [successMessage, navigate]);

  const passwordLength = password.length;
  const passwordBytes = getUtf8ByteLength(password);
  const isPasswordTooLong = passwordBytes > MAX_PASSWORD_BYTES;
  const meetsMinLength = passwordLength >= MIN_PASSWORD_LENGTH && !isPasswordTooLong;

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setSuccessMessage('');

    if (!token) {
      setError('Password reset token is missing from the link.');
      return;
    }

    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(
        `Password must be at least ${MIN_PASSWORD_LENGTH} characters long. Try a memorable 3–4 word passphrase.`,
      );
      return;
    }

    if (getUtf8ByteLength(password) > MAX_PASSWORD_BYTES) {
      setError(
        `Password is too long (maximum ${MAX_PASSWORD_BYTES} bytes). Please shorten your passphrase slightly.`,
      );
      return;
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match. Please verify and try again.');
      return;
    }

    setIsSubmitting(true);

    try {
      const response = await resetPassword(token, password);
      logout();
      setSuccessMessage(
        response.message ||
          'Password reset successfully. Please sign in with your email and new password.',
      );
    } catch (err) {
      setError(
        err.message || 'Unable to reset password. The link may have expired or is invalid.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section className="auth-container">
      <div className="card">
        <div className="auth-logo-wrap">
          <img src={logoImg} alt="MoneyFlow 360 By Leah Blue" className="auth-brand-logo" />
        </div>
        <header className="card-header">
          <span className="brand-eyebrow">MoneyFlow 360</span>
          <h1 className="card-title">Choose New Password</h1>
          <p className="card-subtitle">
            {tokenStatus === 'invalid'
              ? 'This password reset link is no longer active.'
              : 'Create a new secure passphrase (at least 15 characters) to regain access to your account.'}
          </p>
        </header>

        {successMessage ? (
          <div className="form-stack">
            <div className="alert-success" style={{ marginBottom: '1rem' }}>
              {successMessage}
            </div>
            <p className="field-help" style={{ textAlign: 'center', marginBottom: '1rem' }}>
              Your previous session has been cleared. Redirecting you to the sign-in page...
            </p>
            <Link
              to="/login"
              className="btn-primary"
              style={{ textAlign: 'center', textDecoration: 'none' }}
            >
              Sign In with New Password
            </Link>
          </div>
        ) : tokenStatus === 'verifying' ? (
          <div className="empty-state" style={{ padding: '1rem', textAlign: 'center' }}>
            Verifying your password reset link...
          </div>
        ) : tokenStatus === 'invalid' ? (
          <div className="form-stack">
            <div className="alert-error" style={{ marginBottom: '1rem' }}>
              {tokenError}
            </div>
            <Link
              to="/forgot-password"
              className="btn-primary"
              style={{ textAlign: 'center', textDecoration: 'none' }}
            >
              Request a New Reset Link
            </Link>
          </div>
        ) : (
          <>
            {error && (
              <div className="alert-error" style={{ marginBottom: '1rem' }}>
                {error}
              </div>
            )}

            <form className="form-stack" onSubmit={handleSubmit}>
              <div className="field-group">
                <label className="field-label" htmlFor="reset-new-password">
                  New Password / Passphrase
                </label>
                <PasswordInput
                  id="reset-new-password"
                  className="field-input"
                  placeholder="At least 15 characters (e.g., 3–4 word passphrase)"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  minLength={MIN_PASSWORD_LENGTH}
                  autoComplete="new-password"
                  required
                />
                <div
                  className="field-help"
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '0.35rem',
                    marginTop: '0.35rem',
                  }}
                >
                  <span>Tip: Use a memorable 3–4 word passphrase (spaces allowed).</span>
                  <span
                    style={{
                      fontWeight: 600,
                      color: isPasswordTooLong
                        ? 'var(--danger, #b42318)'
                        : meetsMinLength
                          ? 'var(--success, #2f6f4e)'
                          : 'var(--text-muted)',
                    }}
                  >
                    {isPasswordTooLong
                      ? `Too long: ${passwordBytes}/${MAX_PASSWORD_BYTES} bytes`
                      : meetsMinLength
                        ? `✓ ${passwordLength} chars (${passwordBytes}/${MAX_PASSWORD_BYTES} bytes)`
                        : `${passwordLength} / ${MIN_PASSWORD_LENGTH} characters`}
                  </span>
                </div>
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor="reset-confirm-password">
                  Confirm New Password
                </label>
                <PasswordInput
                  id="reset-confirm-password"
                  className="field-input"
                  placeholder="Repeat new password or passphrase"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  minLength={MIN_PASSWORD_LENGTH}
                  autoComplete="new-password"
                  required
                />
              </div>

              <button className="btn-primary" type="submit" disabled={isSubmitting}>
                {isSubmitting ? 'Updating Password...' : 'Save New Password'}
              </button>
            </form>
          </>
        )}

        <footer className="card-footer" style={{ marginTop: '1.5rem', textAlign: 'center' }}>
          Remember your credentials? <Link to="/login">Log in here</Link>
        </footer>
      </div>
    </section>
  );
}

export default ResetPassword;

