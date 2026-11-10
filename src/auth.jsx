import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Loader2 } from 'lucide-react';

export async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method, credentials: 'same-origin',
      headers: method === 'GET' ? {} : { 'Content-Type': 'application/json' },
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
    });
  } catch {
    throw Object.assign(new Error('Cannot reach the server. Check that Lumina is running.'), { status: 0 });
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const message = data?.error || (res.status >= 500 ? 'The server is unavailable. Check that Lumina is running.' : 'Something went wrong');
    throw Object.assign(new Error(message), { status: res.status, field: data?.field });
  }
  return data;
}

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    api('/auth/me').then((d) => setUser(d.user)).catch(() => setUser(null)).finally(() => setLoading(false));
  }, []);
  const login = useCallback(async (email, password) => setUser((await api('/auth/login', { method: 'POST', body: { email, password } })).user), []);
  const signup = useCallback(async (name, email, password) => setUser((await api('/auth/signup', { method: 'POST', body: { name, email, password } })).user), []);
  const logout = useCallback(async () => { await api('/auth/logout', { method: 'POST' }).catch(() => {}); setUser(null); }, []);
  const value = useMemo(() => ({ user, setUser, loading, login, signup, logout }), [user, loading, login, signup, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const Splash = () => <div className="splash"><Loader2 size={22} style={{ animation: 'spin 1s linear infinite' }} /></div>;

export function Protected({ children }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Splash />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return children;
}

export function GuestOnly({ children }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Splash />;
  if (user) return <Navigate to={location.state?.from || '/app/overview'} replace />;
  return children;
}
