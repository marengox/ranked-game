import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from './api.js';

const SessionContext = createContext(null);
export const useSession = () => useContext(SessionContext);

export function SessionProvider({ children }) {
  const [state, setState] = useState({ user: undefined, signIns: [] });
  const refresh = useCallback(async () => {
    try {
      const me = await api('/api/me');
      setState({ user: me.user, signIns: me.signIns, googleWarning: me.googleWarning });
    } catch {
      setState({ user: null, signIns: [] });
    }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);
  const signOut = async () => {
    await api('/api/auth/logout', { method: 'POST', body: {} });
    window.location.assign('/login');
  };
  return <SessionContext.Provider value={{ ...state, refresh, signOut }}>{children}</SessionContext.Provider>;
}
