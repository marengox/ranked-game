import { useEffect, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { api } from './api.js';
import { useSession } from './session.jsx';
import { Loading } from './ui.jsx';
import { BrandMark, useBranding } from './branding.jsx';
import Setup from './pages/Setup.jsx';
import Login from './pages/Login.jsx';
import Me from './pages/Me.jsx';
import Connections from './pages/Connections.jsx';
import AdminLayout from './pages/admin/AdminLayout.jsx';
import Overview from './pages/admin/Overview.jsx';
import Company from './pages/admin/Company.jsx';
import Access from './pages/admin/Access.jsx';
import Members from './pages/admin/Members.jsx';
import Audit from './pages/admin/Audit.jsx';
import Branding from './pages/admin/Branding.jsx';
import AI from './pages/admin/AI.jsx';
import Prompts from './pages/admin/Prompts.jsx';
import Connectors from './pages/admin/Connectors.jsx';
import Context from './pages/admin/Context.jsx';
import Players from './pages/admin/Players.jsx';
import Seasons from './pages/admin/Seasons.jsx';
import Rules from './pages/admin/Rules.jsx';
import Events from './pages/admin/Events.jsx';
import Logs from './pages/admin/Logs.jsx';
import System from './pages/admin/System.jsx';

function Home() {
  const { user } = useSession();
  const { branding } = useBranding();
  const [setup, setSetup] = useState(null);
  useEffect(() => {
    if (user === null) api('/api/setup/status').then(setSetup).catch(() => setSetup({ complete: true }));
  }, [user]);
  if (user === undefined || (user === null && !setup)) return <Loading />;
  if (user) return <Navigate to={user.role === 'admin' ? '/admin' : '/me'} replace />;
  if (!setup.complete) {
    return (
      <div className="center-page">
        <div className="auth-card">
          <BrandMark />
          <h1>Welcome to {branding.productName}</h1>
          <p className="muted">This instance is not set up yet. Open the setup link printed in the server logs:</p>
          <pre className="code-block">docker compose logs app | grep setup</pre>
          <p className="muted small">Lost it? Run <code>docker compose exec app npm run setup-link</code> for a new one.</p>
        </div>
      </div>
    );
  }
  return <Navigate to="/login" replace />;
}

function RequireUser({ admin = false, children }) {
  const { user } = useSession();
  if (user === undefined) return <Loading />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(window.location.pathname)}`} replace />;
  if (admin && user.role !== 'admin') return <Navigate to="/me" replace />;
  return children;
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/setup" element={<Setup />} />
      <Route path="/login" element={<Login />} />
      <Route path="/me" element={<RequireUser><Me /></RequireUser>} />
      <Route path="/me/connections" element={<RequireUser><Connections /></RequireUser>} />
      <Route path="/admin" element={<RequireUser admin><AdminLayout /></RequireUser>}>
        <Route index element={<Overview />} />
        <Route path="company" element={<Company />} />
        <Route path="branding" element={<Branding />} />
        <Route path="access" element={<Access />} />
        <Route path="members" element={<Members />} />
        <Route path="players" element={<Players />} />
        <Route path="seasons" element={<Seasons />} />
        <Route path="rules" element={<Rules />} />
        <Route path="events" element={<Events />} />
        <Route path="logs" element={<Logs />} />
        <Route path="ai" element={<AI />} />
        <Route path="prompts" element={<Prompts />} />
        <Route path="connectors" element={<Connectors />} />
        <Route path="context" element={<Context />} />
        <Route path="audit" element={<Audit />} />
        <Route path="system" element={<System />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
