import { useState } from 'react';
import { ChefHat, Lock, Mail, ArrowRight } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { authApi } from '../lib/api';

/**
 * Password reset landing page. The emailed link points here with
 * ?token=<raw-token>; the raw token is only ever sent to the account
 * email and is exchanged server-side (backend stores its SHA-256 hash).
 * Without a token it acts as the "forgot password" request form.
 */
export function ResetPasswordPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setDone('');
    setSubmitting(true);
    try {
      if (token) {
        if (password !== confirm) throw new Error('Passwords do not match.');
        await authApi.resetPassword(token, password);
        setDone('Password updated. You can now sign in with your new password.');
      } else {
        const res = await authApi.forgotPassword(email.trim());
        setDone(res.message || 'If an account exists for that email, a password reset link has been sent.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="app-shell" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24 }}>
      <main className="panel" style={{ width: 'min(440px, 100%)', padding: 32 }}>
        <div className="brand" style={{ marginBottom: 20 }}>
          <div className="brand-mark"><img src="/logo.png" alt="Neche's Kitchen" style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 'inherit' }} /></div>
          <div>
            <strong>neche’s kitchen</strong>
            <small>{token ? 'SET A NEW PASSWORD' : 'PASSWORD RESET'}</small>
          </div>
        </div>
        <h2 style={{ margin: '0 0 6px' }}>{token ? 'Choose a new password' : 'Forgot your password?'}</h2>
        <p style={{ marginTop: 0 }}>
          {token
            ? 'Enter a new password (at least 8 characters) for your account.'
            : 'Enter your account email and we will send a secure reset link if an account exists.'}
        </p>
        <form onSubmit={submit} style={{ display: 'grid', gap: 14, marginTop: 18 }}>
          {!token && (
            <>
              <label className="field-label" style={{ margin: 0 }}>Email address</label>
              <div className="searchbox" style={{ width: '100%' }}><Mail size={16} /><input style={{ flex: 1 }} required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" /></div>
            </>
          )}
          {token && (
            <>
              <label className="field-label" style={{ margin: 0 }}>New password</label>
              <div className="searchbox" style={{ width: '100%' }}><Lock size={16} /><input style={{ flex: 1 }} required type="password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" autoComplete="new-password" /></div>
              <label className="field-label" style={{ margin: 0 }}>Confirm new password</label>
              <div className="searchbox" style={{ width: '100%' }}><Lock size={16} /><input style={{ flex: 1 }} required type="password" minLength={8} value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="••••••••" autoComplete="new-password" /></div>
            </>
          )}
          {error && <p role="alert" style={{ color: '#f0a35e', margin: 0 }}>{error}</p>}
          {done && <p role="status" style={{ color: '#9fd6ae', margin: 0 }}>{done}</p>}
          <button className="primary-btn full-btn" type="submit" disabled={submitting}>
            {submitting ? 'Sending…' : token ? 'Update password' : 'Send reset link'} <ArrowRight size={16} />
          </button>
        </form>
        <button className="outline-btn" style={{ marginTop: 10 }} onClick={() => navigate('/login')}>{done ? 'Go to sign in →' : '← Back to sign in'}</button>
      </main>
    </div>
  );
}
