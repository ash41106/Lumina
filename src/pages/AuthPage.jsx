import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import { AlertCircle, ArrowRight, Check, Eye, EyeOff, Loader2, Lock, Mail, User } from 'lucide-react';
import Logo from '../components/Logo';
import { Counter } from '../components/ui';
import { useAuth } from '../auth';
import { useLiveRun } from '../liveRun';
import { ThemeToggle } from '../theme';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function passwordStrength(p) {
  let s = 0;
  if (p.length >= 8) s++;
  if (p.length >= 12) s++;
  if (/[a-z]/.test(p) && /[A-Z]/.test(p)) s++;
  if (/\d/.test(p) && /[^A-Za-z0-9]/.test(p)) s++;
  return { score: s, label: ['Too short', 'Weak', 'Fair', 'Good', 'Strong'][s], color: ['var(--line)', '#f43f5e', '#f59e0b', '#84cc16', '#10b981'][s] };
}

export function PasswordField({ id, label, value, onChange, error, autoComplete, meter }) {
  const [show, setShow] = useState(false);
  const st = passwordStrength(value);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="input-wrap">
        <Lock size={16} />
        <input id={id} className={`input ${error ? 'err' : ''}`} type={show ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete} aria-invalid={!!error} />
        <button type="button" className="toggle" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'}>{show ? <EyeOff size={16} /> : <Eye size={16} />}</button>
      </div>
      {meter && value && (
        <>
          <div className="strength">{[1, 2, 3, 4].map((i) => <i key={i} style={{ background: i <= st.score ? st.color : undefined }} />)}</div>
          <span className="small dim">{st.label}{st.score < 3 ? ' · longer passwords with mixed characters are stronger' : ''}</span>
        </>
      )}
      {error && <span className="field-err" role="alert">{error}</span>}
    </div>
  );
}

export default function AuthPage({ mode }) {
  const isSignup = mode === 'signup';
  const { login, signup } = useAuth();
  const location = useLocation();
  const { live } = useLiveRun(10);
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (v) => { setForm((f) => ({ ...f, [k]: v })); setErrors((e) => ({ ...e, [k]: undefined })); setFormError(''); };

  const submit = async (ev) => {
    ev.preventDefault();
    const e = {};
    if (isSignup && !form.name.trim()) e.name = 'Enter your name';
    if (!EMAIL_RE.test(form.email.trim())) e.email = 'Enter a valid email address';
    if (isSignup ? form.password.length < 8 : !form.password) e.password = isSignup ? 'Use at least 8 characters' : 'Enter your password';
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      if (isSignup) await signup(form.name, form.email, form.password);
      else await login(form.email, form.password);
      // GuestOnly redirects to the workspace once the user is set.
    } catch (err) {
      if (err.field) setErrors({ [err.field]: err.message }); else setFormError(err.message);
      setBusy(false);
    }
  };

  return (
    <div className="auth">
      <div className="auth-main">
        <div className="auth-top"><Logo /><ThemeToggle /></div>
        <motion.form key={mode} className="auth-form" onSubmit={submit} noValidate initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}>
          <h1>{isSignup ? 'Create your workspace' : 'Welcome back'}</h1>
          <p className="sub">{isSignup ? 'Your settings and review decisions are saved to your account.' : 'Sign in to pick up where you left off.'}</p>
          {formError && <div className="alert err" role="alert" data-testid="form-error"><AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} /> {formError}</div>}
          {isSignup && (
            <div className="field">
              <label htmlFor="name">Full name</label>
              <div className="input-wrap"><User size={16} /><input id="name" className={`input ${errors.name ? 'err' : ''}`} value={form.name} onChange={(e) => set('name')(e.target.value)} autoComplete="name" autoFocus /></div>
              {errors.name && <span className="field-err" role="alert">{errors.name}</span>}
            </div>
          )}
          <div className="field">
            <label htmlFor="email">Work email</label>
            <div className="input-wrap"><Mail size={16} /><input id="email" type="email" className={`input ${errors.email ? 'err' : ''}`} value={form.email} onChange={(e) => set('email')(e.target.value)} autoComplete="email" autoFocus={!isSignup} /></div>
            {errors.email && <span className="field-err" role="alert">{errors.email}</span>}
          </div>
          <PasswordField id="password" label="Password" value={form.password} onChange={set('password')} error={errors.password} autoComplete={isSignup ? 'new-password' : 'current-password'} meter={isSignup} />
          <button className="btn primary lg block" disabled={busy} type="submit">
            {busy ? <Loader2 size={17} style={{ animation: 'spin 1s linear infinite' }} /> : <>{isSignup ? 'Create account' : 'Sign in'} <ArrowRight size={17} /></>}
          </button>
          <p className="auth-alt">
            {isSignup ? 'Already have an account? ' : 'New to Lumina? '}
            <Link to={isSignup ? '/login' : '/signup'} state={location.state}>{isSignup ? 'Sign in' : 'Create a workspace'}</Link>
          </p>
        </motion.form>
        <span className="small dim">Passwords are hashed with scrypt and never stored in plain text.</span>
      </div>

      <aside className="auth-side">
        <div>
          <h2>One clean catalogue from every supplier you work with.</h2>
          <div className="auth-points">
            <div><Check size={18} /> Duplicate hotels merged with a model that explains every decision.</div>
            <div><Check size={18} /> Room types and tour packages mapped so prices compare like for like.</div>
            <div><Check size={18} /> Listings ranked by the best real offer, not just the lowest number.</div>
          </div>
        </div>
        <div>
          <div className="row small" style={{ marginBottom: 10, color: 'rgba(255,255,255,.65)' }}><span className="live-dot" /> Computed in your browser just now{live ? ` · seed ${live.seed}` : ''}</div>
          <div className="auth-live">
            <div><b>{live ? <Counter value={live.run.records.length} /> : '—'}</b><span>listings read</span></div>
            <div><b>{live ? <Counter value={live.resolved.entities.length} /> : '—'}</b><span>unique hotels</span></div>
            <div><b>{live ? <Counter value={live.resolved.metrics.f1 * 100} decimals={1} suffix="%" /> : '—'}</b><span>match accuracy</span></div>
          </div>
        </div>
      </aside>
    </div>
  );
}
