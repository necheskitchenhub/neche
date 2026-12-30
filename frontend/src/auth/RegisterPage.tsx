import { useEffect, useState } from 'react';
import { Lock, Mail, User, Phone, ArrowRight, ShieldCheck, CheckCircle2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/AuthContext';
import { authApi } from '../lib/api';

export function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
const [birthMonth, setBirthMonth] = useState('');
const [birthYear, setBirthYear] = useState('');

  const [otpCode, setOtpCode] = useState('');
  const [otpSentTo, setOtpSentTo] = useState('');
  const [verificationToken, setVerificationToken] = useState('');
  const [verifiedPhone, setVerifiedPhone] = useState('');
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [otpNotice, setOtpNotice] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const phoneVerified = Boolean(verificationToken && verifiedPhone);

  const resetPhoneVerification = () => {
    setVerificationToken('');
    setVerifiedPhone('');
    setOtpSentTo('');
    setOtpCode('');
    setOtpNotice('');
    setError('');
  };

  const handleSendOtp = async () => {
    if (!phone.trim()) {
      setError('Enter your WhatsApp phone number first.');
      return;
    }
    setError('');
    setOtpNotice('');
    setSendingOtp(true);
    try {
      const res = await authApi.sendOtp(phone.trim(), 'register');
      setOtpSentTo(res.phone);
      setPhone(res.phone);
      setOtpCode('');
      setCooldown(res.cooldown_seconds || 60);
      setOtpNotice(
        res.dev_mode
          ? `Verification code generated for ${res.phone} (dev mode: check backend console).`
          : `We sent a 6-digit verification code to ${res.phone} on WhatsApp.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send WhatsApp code. Please try again.');
    } finally {
      setSendingOtp(false);
    }
  };

  const handleVerifyOtp = async () => {
    const cleanCode = otpCode.replace(/\D/g, '');
    if (cleanCode.length !== 6) {
      setError('Enter the 6-digit code sent to your WhatsApp.');
      return;
    }
    setError('');
    setVerifyingOtp(true);
    try {
      const res = await authApi.verifyOtp(otpSentTo || phone.trim(), cleanCode, 'register');
      setVerificationToken(res.verification_token);
      setVerifiedPhone(res.phone);
      setPhone(res.phone);
      setOtpNotice('WhatsApp number verified.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid verification code. Please try again.');
    } finally {
      setVerifyingOtp(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phoneVerified) {
      setError('Please verify your WhatsApp phone number before creating your account.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      await register(name.trim(), email.trim(), password, verifiedPhone, verificationToken, Number(birthMonth) || undefined, Number(birthYear) || undefined);
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="app-shell customer-auth-shell customer-auth">
      <main className="customer-auth-card">
        <a className="customer-auth-brand" href="/" onClick={(e) => { e.preventDefault(); navigate('/'); }}>
          <img src="/logo.png" alt="" />
          <span><strong>neche's kitchen</strong><small>CUSTOMER ACCOUNT</small></span>
        </a>
        <div className="customer-auth-heading">
          <span>JOIN THE KITCHEN</span>
          <h1>Create your account</h1>
          <p>Verify your WhatsApp number to track orders, earn loyalty points and check out faster.</p>
        </div>
        <form className="customer-auth-form" onSubmit={submit}>
          <label>
            <span>Full name</span>
            <div>
              <User size={16} />
              <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" autoComplete="name" />
            </div>
          </label>

          <label>
            <span>WhatsApp phone number</span>
            <div>
              <Phone size={16} />
              <input
                required
                type="tel"
                value={phone}
                disabled={phoneVerified}
                onChange={(e) => {
                  setPhone(e.target.value);
                  if (otpSentTo) {
                    setOtpSentTo('');
                    setOtpCode('');
                    setOtpNotice('');
                  }
                }}
                placeholder="0803 000 0000"
                autoComplete="tel"
              />
            </div>
          </label>

          {!phoneVerified ? (
            <div style={{ display: 'grid', gap: 10 }}>
              <button
                type="button"
                className="outline-btn"
                onClick={handleSendOtp}
                disabled={sendingOtp || cooldown > 0 || !phone.trim()}
                style={{ width: '100%', justifyContent: 'center' }}
              >
                <ShieldCheck size={16} />
                {sendingOtp
                  ? 'Sending code…'
                  : cooldown > 0
                    ? `Resend code in ${cooldown}s`
                    : otpSentTo
                      ? 'Resend WhatsApp code'
                      : 'Send verification code via WhatsApp'}
              </button>

              {otpSentTo && (
                <div style={{ display: 'grid', gap: 8, padding: 12, borderRadius: 12, border: '1px solid rgba(233,196,106,0.28)', background: 'rgba(255,255,255,0.04)' }}>
                  <label style={{ margin: 0 }}>
                    <span>6-digit WhatsApp code</span>
                    <div>
                      <ShieldCheck size={16} />
                      <input
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="123456"
                      />
                    </div>
                  </label>
                  <button
                    type="button"
                    className="primary-btn"
                    onClick={handleVerifyOtp}
                    disabled={verifyingOtp || otpCode.length !== 6}
                    style={{ width: '100%', justifyContent: 'center' }}
                  >
                    {verifyingOtp ? 'Verifying…' : 'Verify code'}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '10px 12px', borderRadius: 10, border: '1px solid rgba(74, 222, 128, 0.35)', background: 'rgba(34, 197, 94, 0.1)', fontSize: 13 }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#bbf7d0', fontWeight: 600 }}>
                <CheckCircle2 size={16} /> Verified on WhatsApp
              </span>
              <button
                type="button"
                onClick={resetPhoneVerification}
                style={{ background: 'none', border: 'none', color: '#e9c46a', fontWeight: 600, cursor: 'pointer', fontSize: 12 }}
              >
                Change
              </button>
            </div>
          )}

          {otpNotice && !error && (
            <p role="status" style={{ color: '#cfe3d4', fontSize: 12, margin: 0 }}>{otpNotice}</p>
          )}

          <label>
            <span>Email address</span>
            <div>
              <Mail size={16} />
              <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" />
            </div>
          </label>
          <label>
            <span>Password</span>
            <div>
              <Lock size={16} />
              <input required minLength={8} type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" autoComplete="new-password" />
            </div>
          </label>
          <label>
            <span>Confirm password</span>
            <div>
              <Lock size={16} />
              <input required minLength={8} type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} placeholder="Re-enter your password" autoComplete="new-password" />
            </div>
          </label>
          {confirmPassword && password !== confirmPassword && (
            <p role="alert" style={{ color: '#f0a35e', fontSize: 12, margin: 0 }}>Passwords do not match.</p>
          )}
          <div className="birthday-fields" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '13px' }}>
            <label style={{ display: 'grid', gap: 6 }}>
              <span>Birth month</span>
              <div>
                <input type="number" min="1" max="12" value={birthMonth} onChange={(e) => setBirthMonth(e.target.value)} placeholder="MM" />
              </div>
            </label>
            <label style={{ display: 'grid', gap: 6 }}>
              <span>Birth year</span>
              <div>
                <input type="number" min="1900" max="2100" value={birthYear} onChange={(e) => setBirthYear(e.target.value)} placeholder="YYYY" />
              </div>
            </label>
          </div>
          {error && (
            <div className="auth-error-card" role="alert">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.6, color: '#fca5a5' }}>
                Account error
              </span>
              <p style={{ margin: '6px 0 0', fontSize: 13, color: '#fecaca', lineHeight: 1.5 }}>{error}</p>
            </div>
          )}
          <button className="primary-btn" type="submit" disabled={submitting || !phoneVerified}>
            {submitting ? 'Creating…' : 'Create account'} <ArrowRight size={16} />
          </button>
        </form>
        <p style={{ marginTop: 14, fontSize: 13, textAlign: 'center' }}>
          Already have an account?{' '}
          <a href="/login" onClick={(e) => { e.preventDefault(); navigate('/login'); }} style={{ color: '#e9c46a', fontWeight: 700 }}>Sign in</a>
        </p>
        <p style={{ marginTop: 10, fontSize: 13, textAlign: 'center' }}>
          <a href="/reset-password" onClick={(e) => { e.preventDefault(); navigate('/reset-password'); }} style={{ color: '#e9c46a' }}>Forgot your password?</a>
        </p>
      </main>
    </div>
  );
}
