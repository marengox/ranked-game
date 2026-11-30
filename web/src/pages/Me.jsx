import { Link } from 'react-router-dom';
import { useSession } from '../session.jsx';
import { Badge, Button, Card } from '../ui.jsx';
import { BrandMark, useBranding } from '../branding.jsx';
import MyEvents from './MyEvents.jsx';

const CONNECTIONS = [
  { id: 'github', label: 'GitHub', reads: 'Merged pull requests in your company’s organisations' },
  { id: 'google', label: 'Google', reads: 'Customer email threads and meetings (Gmail, Calendar), read-only' },
  { id: 'x', label: 'X', reads: 'Your public posts' },
  { id: 'linkedin', label: 'LinkedIn', reads: 'Your posts' },
];

export default function Me() {
  const { user, signIns, signOut } = useSession();
  const { branding } = useBranding();
  return (
    <div className="page-narrow">
      <header className="topbar">
        <div className="brand"><BrandMark small /> {branding.productName}</div>
        <div className="row">
          {user.role === 'admin' && <Link className="btn btn-ghost" to="/admin">Admin</Link>}
          <Button kind="ghost" onClick={signOut}>Sign out</Button>
        </div>
      </header>
      <Card title={user.name || user.email} description={user.name ? user.email : null} actions={<Badge tone={user.role === 'admin' ? 'accent' : 'neutral'}>{user.role}</Badge>}>
        <p className="muted small">Signed in with {signIns.map((s) => s.provider).join(', ') || 'none'}.</p>
      </Card>
      <Card title="Connected accounts" description={`Connect the accounts your work happens in. ${branding.productName} only reads; you can disconnect at any time.`}>
        <ul className="list">
          {CONNECTIONS.map((c) => (
            <li key={c.id} className="list-row">
              <div>
                <strong>{c.label}</strong>
                <div className="muted small">{c.reads}</div>
              </div>
              <Button kind="secondary" disabled title="Available once an admin turns this connector on">Connect</Button>
            </li>
          ))}
        </ul>
        <p className="muted small">Connectors are being built. Your admin turns them on in the admin dashboard.</p>
      </Card>
      <MyEvents />
    </div>
  );
}
