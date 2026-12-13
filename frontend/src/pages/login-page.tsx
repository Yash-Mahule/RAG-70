/**
 * Login & self-registration page.
 *
 * - Client-side validation with inline errors and required-field markers.
 * - Password visibility toggle.
 * - Mode toggle between "Sign in" and "Create account" (`POST /auth/register`).
 * - Safe error messages (the backend returns generic auth failures).
 * - Expired-session banner when redirected by a 401 elsewhere.
 * - Redirects back to the page the user originally requested.
 */
import { FormEvent, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { apiClient, ApiClientError } from '../lib/api-client';
import { Alert, Button, Field, PasswordInput, TextInput } from '../components/ui';
import './page.css';

interface LocationState {
  from?: string;
}

export function LoginPage(): JSX.Element {
  const { login, expired, clearExpired } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as LocationState | null)?.from ?? '/dashboard';

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{
    username?: string;
    fullName?: string;
    email?: string;
    password?: string;
  }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  function switchMode(nextMode: 'login' | 'register'): void {
    setMode(nextMode);
    setErrors({});
    setFormError(null);
    clearExpired();
  }

  function validate(): boolean {
    const next: typeof errors = {};
    const trimmedEmail = email.trim();
    if (!trimmedEmail) next.email = 'Email is required.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) next.email = 'Enter a valid email address.';

    if (!password) {
      next.password = 'Password is required.';
    } else if (mode === 'register' && password.length < 10) {
      next.password = 'Password must be at least 10 characters and include a number or symbol.';
    }

    if (mode === 'register') {
      const trimmedUsername = username.trim().toLowerCase();
      if (!trimmedUsername) next.username = 'Username is required.';
      else if (trimmedUsername.length < 3 || !/^[a-z0-9._-]+$/.test(trimmedUsername)) {
        next.username = 'Use 3–32 lowercase letters, digits, dot, underscore, or hyphen.';
      }
      if (!fullName.trim()) next.fullName = 'Full name is required.';
    }

    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function onSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    setFormError(null);
    clearExpired();
    if (!validate()) return;
    setPending(true);
    try {
      if (mode === 'register') {
        await apiClient.registerUser({
          username: username.trim().toLowerCase(),
          email: email.trim(),
          password,
          fullName: fullName.trim(),
        });
      }
      await login(email.trim(), password);
      navigate(from, { replace: true });
    } catch (caught) {
      if (caught instanceof ApiClientError) {
        if (caught.details && caught.details.length > 0) {
          const fieldErrors: typeof errors = {};
          for (const item of caught.details) {
            if (item.field === 'email' || item.field === 'password' || item.field === 'username' || item.field === 'fullName') {
              fieldErrors[item.field] = item.issue;
            }
          }
          if (Object.keys(fieldErrors).length > 0) {
            setErrors(fieldErrors);
          }
          setFormError(`${caught.message} ${caught.details.map((d) => d.issue).join(' ')}`.trim());
        } else if (caught.code === 'RATE_LIMITED') {
          setFormError('Too many attempts. Wait a moment and try again.');
        } else if (caught.status === 401 || caught.code === 'UNAUTHENTICATED') {
          setFormError('Sign-in failed. Check your email and password.');
        } else {
          setFormError(caught.message);
        }
      } else {
        setFormError(mode === 'register' ? 'Account creation failed. Please try again.' : 'Sign-in failed. Please try again.');
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="page page--centered">
      <header className="page__header page__header--centered">
        <h1>{mode === 'register' ? 'Create account' : 'Sign in'}</h1>
        <p className="page__lead">
          {mode === 'register'
            ? 'Create a local account for the industrial troubleshooting workspace.'
            : 'Sign in to the industrial troubleshooting workspace. Sessions are tab-scoped and no credentials are stored on disk.'}
        </p>
      </header>

      <form className="card ui-form login-form" onSubmit={onSubmit} noValidate>
        {expired && (
          <Alert tone="warn">
            Your session has expired. Please sign in again to continue.
          </Alert>
        )}
        {formError && <Alert tone="error">{formError}</Alert>}

        {mode === 'register' && (
          <>
            <Field label="Full name" htmlFor="register-fullname" required error={errors.fullName}>
              <TextInput
                id="register-fullname"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                autoComplete="name"
                aria-required="true"
              />
            </Field>

            <Field
              label="Username"
              htmlFor="register-username"
              required
              error={errors.username}
              hint="3–32 lowercase letters, digits, dot, underscore, or hyphen."
            >
              <TextInput
                id="register-username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="off"
                aria-required="true"
              />
            </Field>
          </>
        )}

        <Field label="Email" htmlFor="login-email" required error={errors.email}>
          <TextInput
            id="login-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="username"
            aria-required="true"
          />
        </Field>

        <Field
          label="Password"
          htmlFor="login-password"
          required
          error={errors.password}
          hint={
            mode === 'register'
              ? 'At least 10 characters, including letters and at least one number or symbol.'
              : undefined
          }
        >
          <PasswordInput
            id="login-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
            aria-required="true"
          />
        </Field>

        <Button type="submit" variant="primary" loading={pending} className="login-form__submit">
          {mode === 'register'
            ? pending
              ? 'Creating account…'
              : 'Create account & sign in'
            : pending
              ? 'Signing in…'
              : 'Sign in'}
        </Button>

        <p className="page__note">
          {mode === 'login' ? (
            <>
              Need an account?{' '}
              <button
                type="button"
                className="linkish"
                onClick={() => switchMode('register')}
              >
                Create an account
              </button>
            </>
          ) : (
            <>
              Already have an account?{' '}
              <button
                type="button"
                className="linkish"
                onClick={() => switchMode('login')}
              >
                Sign in instead
              </button>
            </>
          )}
        </p>

        <p className="page__note">
          <Link to="/">Back to overview</Link>
        </p>
      </form>
    </div>
  );
}
