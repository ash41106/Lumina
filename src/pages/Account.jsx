import { useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import { Card } from '../components/ui';
import { api, useAuth } from '../auth';
import { PasswordField } from './AuthPage';

const Notice = ({ n }) => (n ? <div className={`alert ${n.ok ? 'ok' : 'err'}`} role="status">{n.ok ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />} {n.text}</div> : null);
const Spinner = () => <Loader2 size={15} style={{ animation: 'spin 1s linear infinite' }} />;

export default function Account() {
  const { user, setUser } = useAuth();
  const [name, setName] = useState(user.name);
  const [profile, setProfile] = useState({});
  const [pw, setPw] = useState({ current: '', next: '' });
  const [pwState, setPwState] = useState({});
  const [del, setDel] = useState('');
  const [delState, setDelState] = useState({});

  const saveProfile = async (e) => {
    e.preventDefault();
    setProfile({ busy: true });
    try { setUser((await api('/auth/profile', { method: 'PUT', body: { name } })).user); setProfile({ note: { ok: true, text: 'Name updated.' } }); }
    catch (err) { setProfile({ note: { text: err.message } }); }
  };
  const savePassword = async (e) => {
    e.preventDefault();
    if (pw.next.length < 8) return setPwState({ errors: { next: 'Use at least 8 characters' } });
    setPwState({ busy: true });
    try { await api('/auth/password', { method: 'PUT', body: pw }); setPw({ current: '', next: '' }); setPwState({ note: { ok: true, text: 'Password changed. Other devices have been signed out.' } }); }
    catch (err) { setPwState(err.field ? { errors: { [err.field]: err.message } } : { note: { text: err.message } }); }
  };
  const deleteAccount = async (e) => {
    e.preventDefault();
    setDelState({ busy: true });
    try { await api('/auth/account', { method: 'DELETE', body: { password: del } }); setUser(null); }
    catch (err) { setDelState(err.field ? { errors: { [err.field]: err.message } } : { note: { text: err.message } }); }
  };

  return (
    <div className="settings">
      <Card>
        <h3>Profile</h3>
        <p className="sub">Signed in as {user.email} · member since {new Date(user.createdAt).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })}</p>
        <form onSubmit={saveProfile}>
          <Notice n={profile.note} />
          <div className="field"><label htmlFor="acc-name">Full name</label><input id="acc-name" className="input plain" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></div>
          <button className="btn primary" disabled={profile.busy || !name.trim() || name.trim() === user.name}>{profile.busy ? <Spinner /> : 'Save name'}</button>
        </form>
      </Card>
      <Card delay={0.05}>
        <h3>Password</h3>
        <p className="sub">Changing your password signs you out everywhere except this browser.</p>
        <form onSubmit={savePassword}>
          <Notice n={pwState.note} />
          <PasswordField id="pw-current" label="Current password" value={pw.current} onChange={(v) => setPw({ ...pw, current: v })} error={pwState.errors?.current} autoComplete="current-password" />
          <PasswordField id="pw-next" label="New password" value={pw.next} onChange={(v) => setPw({ ...pw, next: v })} error={pwState.errors?.next} autoComplete="new-password" meter />
          <button className="btn primary" disabled={pwState.busy || !pw.current || !pw.next}>{pwState.busy ? <Spinner /> : 'Change password'}</button>
        </form>
      </Card>
      <Card delay={0.1}>
        <h3>Delete account</h3>
        <p className="sub">Permanently removes your account, saved settings and review decisions. This cannot be undone.</p>
        <form onSubmit={deleteAccount}>
          <Notice n={delState.note} />
          <PasswordField id="del-pw" label="Confirm with your password" value={del} onChange={setDel} error={delState.errors?.password} autoComplete="current-password" />
          <button className="btn danger" disabled={delState.busy || !del}>{delState.busy ? <Spinner /> : 'Delete my account'}</button>
        </form>
      </Card>
    </div>
  );
}
