import { NavLink, Outlet } from 'react-router-dom';
import { useSession } from '../../session.jsx';
import { Button } from '../../ui.jsx';
import { BrandMark, useBranding } from '../../branding.jsx';
import { WORLDS, worldOfDate } from '../../theme.js';

const NAV = [
  { to: '/admin', label: 'Overview', end: true },
  { to: '/admin/company', label: 'Company' },
  { to: '/admin/branding', label: 'Branding' },
  { to: '/admin/access', label: 'Sign-in & access' },
  { to: '/admin/members', label: 'Members' },
  { to: '/admin/players', label: 'Players' },
  { to: '/admin/seasons', label: 'Seasons & goals' },
  { to: '/admin/rules', label: 'Rules' },
  { to: '/admin/events', label: 'Events' },
  { to: '/admin/logs', label: 'Logs' },
  { to: '/admin/ai', label: 'AI providers' },
  { to: '/admin/prompts', label: 'Prompts' },
  { to: '/admin/context', label: 'Judge context' },
  { to: '/admin/connectors', label: 'Connectors' },
  { to: '/admin/audit', label: 'Audit log' },
  { to: '/admin/system', label: 'System' },
];

export default function AdminLayout() {
  const { user, signOut, googleWarning } = useSession();
  const { branding } = useBranding();
  const world = WORLDS[document.documentElement.dataset.art] ?? WORLDS[worldOfDate()];
  return (
    <div className="admin">
      <aside className="sidebar">
        <div className="brand"><BrandMark small /> {branding.productName} <span className="badge badge-neutral">Admin</span></div>
        <a className="btn btn-primary btn-play" href="/play/">Play</a>
        <nav>
          {NAV.map((n) => <NavLink key={n.to} to={n.to} end={n.end} className="nav-link">{n.label}</NavLink>)}
        </nav>
        <div className="sidebar-foot">
          <div className="world">World: <b>{world.name}</b></div>
          <div className="small"><strong>{user.name || user.email}</strong></div>
          <div className="row">
            <NavLink className="btn btn-ghost btn-sm" to="/me" end>Profile</NavLink>
            <NavLink className="btn btn-ghost btn-sm" to="/me/connections">My connections{googleWarning && <span className="badge badge-warn" aria-label="Reconnect Google" title="Reconnect Google">!</span>}</NavLink>
            <Button kind="ghost" className="btn btn-ghost btn-sm" onClick={signOut}>Sign out</Button>
          </div>
        </div>
      </aside>
      <main className="content"><Outlet /></main>
    </div>
  );
}
