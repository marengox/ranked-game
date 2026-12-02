import { Link } from 'react-router-dom';
import { useSession } from '../session.jsx';
import { Badge, Button, Card } from '../ui.jsx';
import { BrandMark, useBranding } from '../branding.jsx';
import ConnectedAccounts from './ConnectedAccounts.jsx';
import MyEvents from './MyEvents.jsx';

export default function Me() {
  const { user, signIns, signOut } = useSession();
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
      <Card title={user.name || user.email} description={user.name ? user.email : null} actions={<Badge tone={user.role === 'admin' ? 'accent' : 'neutral'}>{user.role}</Badge>}>
        <p className="muted small">Signed in with {signIns.map((s) => s.provider).join(', ') || 'none'}.</p>
      </Card>
      <ConnectedAccounts productName={branding.productName} />
      <MyEvents />
    </div>
  );
}
