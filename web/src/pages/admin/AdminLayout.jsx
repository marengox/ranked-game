import { NavLink, Outlet, Link } from 'react-router-dom';
import { useSession } from '../../session.jsx';
import { Button } from '../../ui.jsx';
import { BrandMark, useBranding } from '../../branding.jsx';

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
  { to: '/admin/ai', label: 'AI providers' },
  { to: '/admin/prompts', label: 'Prompts' },
  { to: '/admin/audit', label: 'Audit log' },
  { to: '/admin/system', label: 'System' },
];
const SOON = ['Connectors', 'Judge context'];

export default function AdminLayout() {
  const { user, signOut } = useSession();
  const { branding } = useBranding();
  return (
    <div className="admin">
      <aside className="sidebar">
        <div className="brand"><BrandMark small /> {branding.productName} <span className="badge badge-neutral">Admin</span></div>
        <nav>
          {NAV.map((n) => <NavLink key={n.to} to={n.to} end={n.end} className="nav-link">{n.label}</NavLink>)}
          <div className="nav-group">Coming next</div>
          {SOON.map((s) => <span key={s} className="nav-link disabled">{s}</span>)}
        </nav>
        <div className="sidebar-foot">
          <div className="small"><strong>{user.name || user.email}</strong></div>
          <div className="row">
            <Link className="btn btn-ghost btn-sm" to="/me">My account</Link>
            <Button kind="ghost" className="btn btn-ghost btn-sm" onClick={signOut}>Sign out</Button>
          </div>
        </div>
      </aside>
      <main className="content"><Outlet /></main>
    </div>
  );
}
