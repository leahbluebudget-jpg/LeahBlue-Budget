import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import logoImg from '../assets/Money Flow 360 Logo.png';
import PasswordInput from '../components/PasswordInput.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { verifyActivationToken } from '../services/api.js';

const MIN_PASSWORD_LENGTH = 15;
const MAX_PASSWORD_BYTES = 72;

function getUtf8ByteLength(value) {
  return new TextEncoder().encode(value).length;
}

function Register() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { register } = useAuth();

  const tokenParam = searchParams.get('token') || '';
  const emailParam = searchParams.get('email') || '';

  const [email, setEmail] = useState(emailParam);
  const [password, setPassword] = useState('');
  const [accessKey, setAccessKey] = useState(tokenParam);
  const [isTokenVerified, setIsTokenVerified] = useState(false);
  const [isVerifyingToken, setIsVerifyingToken] = useState(Boolean(tokenParam));
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [isAccessKeyError, setIsAccessKeyError] = useState(false);

  useEffect(() => {
    if (!tokenParam) {
      setIsVerifyingToken(false);
      return;
    }

    let isMounted = true;
    async function verify() {
      setIsVerifyingToken(true);
      setError('');
      try {
        const result = await verifyActivationToken(tokenParam);
        if (!isMounted) return;
        if (result && result.valid) {
          setIsTokenVerified(true);
          setAccessKey(tokenParam);
          if (result.email) {
            setEmail(result.email);
          } else if (emailParam) {
            setEmail(emailParam);
          }
        }
      } catch (err) {
        if (!isMounted) return;
        setIsTokenVerified(false);
        setIsAccessKeyError(true);
        setError(err.message || 'This activation link is invalid or has already been used.');
      } finally {
        if (isMounted) setIsVerifyingToken(false);
      }
    }

    verify();
    return () => {
      isMounted = false;
    };
  }, [tokenParam, emailParam]);

  const passwordLength = password.length;
  const passwordBytes = getUtf8ByteLength(password);
  const isPasswordTooLong = passwordBytes > MAX_PASSWORD_BYTES;
  const meetsMinLength = passwordLength >= MIN_PASSWORD_LENGTH && !isPasswordTooLong;

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setIsAccessKeyError(false);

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

    setIsSubmitting(true);

    try {
      await register(email, password, accessKey, tokenParam);
      navigate('/onboarding');
    } catch (err) {
      setIsAccessKeyError(err.status === 403);
      setError(err.message || 'Unable to register. Please verify your activation link or token.');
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
          <h1 className="card-title">Create your account</h1>
          <p className="card-headline">Every paycheck accounted for. Every dollar with a purpose.</p>
          <p className="card-subtitle">
            {isTokenVerified
              ? 'Your purchase is verified! Create a secure password to unlock your budget planner.'
              : 'Enter your Activation Token from your purchase email to unlock your budget planner.'}
          </p>
        </header>

        {isTokenVerified && (
          <div className="badge-verified-purchase" style={{ marginBottom: '1.25rem' }}>
            ✓ Purchase Verified — Create your password to get started
          </div>
        )}

        {isVerifyingToken && (
          <div className="empty-state" style={{ padding: '0.85rem', marginBottom: '1rem' }}>
            Verifying your purchase activation link...
          </div>
        )}

        {error && (
          <div className="alert-error" style={{ marginBottom: '1rem' }}>
            <div>{error}</div>
            {isAccessKeyError && (
              <a
                className="alert-link"
                href={
                  import.meta.env.VITE_STAN_STORE_PRODUCT_URL ||
                  'https://stan.store/LeahBlue/p/moneyflow-360'
                }
                target="_blank"
                rel="noopener noreferrer"
                style={{ display: 'inline-block', marginTop: '0.35rem' }}
              >
                Purchase access on Stan Store
              </a>
            )}
          </div>
        )}

        <form className="form-stack" onSubmit={handleSubmit}>
          <div className="field-group">
            <label className="field-label" htmlFor="register-email">
              Email
            </label>
            <input
              id="register-email"
              className="field-input"
              type="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              readOnly={isTokenVerified}
              style={isTokenVerified ? { backgroundColor: 'var(--surface-beige)', cursor: 'not-allowed' } : {}}
              required
            />
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="register-password">
              Password / Passphrase
            </label>
            <PasswordInput
              id="register-password"
              className="field-input"
              placeholder="At least 15 characters (e.g., 3–4 word passphrase)"
              minLength={MIN_PASSWORD_LENGTH}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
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

          {!isTokenVerified && (
            <div className="field-group">
              <label className="field-label" htmlFor="register-access-key">
                Activation Token
              </label>
              <input
                id="register-access-key"
                className="field-input"
                type="text"
                placeholder="Enter your activation token from your purchase email"
                value={accessKey}
                onChange={(e) => setAccessKey(e.target.value)}
                required
              />
            </div>
          )}

          <button className="btn-primary" type="submit" disabled={isSubmitting || isVerifyingToken}>
            {isSubmitting ? 'Creating Account...' : 'Create Account'}
          </button>
        </form>

        <footer className="card-footer">
          Already have an account? <Link to="/">Back to Login</Link>
        </footer>
      </div>
    </section>
  );
}

export default Register;
