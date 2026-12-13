import { Link, NavLink } from 'react-router-dom';
import { useSession } from '../session.jsx';
import { Button } from '../ui.jsx';
import { BrandMark, useBranding } from '../branding.jsx';

// The member's own pages (everyone, admins included): their profile and events, and the accounts they connect.
// Team-wide setup (credentials, apps, who plays) stays in the admin dashboard.
export default function MemberLayout({ children }) {
  const { user, signOut, googleWarning } = useSession();
  const { branding } = useBranding();
  return (
    <div className="page-narrow">
      <header className="topbar">
        <div className="brand"><BrandMark small /> {branding.productName}</div>
        <div className="row">
          <a className="btn btn-primary btn-play" href="/play/">Play</a>
          {user.role === 'admin' && <Link className="btn btn-ghost" to="/admin">Admin</Link>}
          <Button kind="ghost" onClick={signOut}>Sign out</Button>
        </div>
      </header>
      <nav className="subnav" aria-label="Your account">
        <NavLink to="/me" end>Profile</NavLink>
        <NavLink to="/me/connections">Connections{googleWarning && <span className="badge badge-warn" aria-label="Reconnect Google" title="Reconnect Google">!</span>}</NavLink>
      </nav>
      {children}
    </div>
  );
}
