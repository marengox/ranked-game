import { Link } from 'react-router-dom';
import { useSession } from '../session.jsx';
import { Badge, Card, useResource } from '../ui.jsx';
import { ConnectionBadge, connectionRows } from './ConnectedAccounts.jsx';
import MemberLayout from './MemberLayout.jsx';
import MyEvents from './MyEvents.jsx';

// Which of the member's accounts are connected, with a way to the Connections page.
function ConnectionsSummary() {
  const { data } = useResource('/api/me/connections');
  if (!data) return null;
  const all = connectionRows(data.connections);
  const done = all.filter(({ conn }) => conn && conn.status !== 'error');
  const todo = all.length - done.length;
  return (
    <Card title="Connections" description={all.length ? `${done.length} of ${all.length} connected` : 'Nothing to connect yet.'}
      actions={<Link className={`btn ${todo ? 'btn-primary' : 'btn-secondary'} btn-sm`} to="/me/connections">{todo ? 'Connect accounts' : 'Manage'}</Link>}>
      {all.length > 0 && (
        <div className="row wrap">
          {all.map(({ target, label, email, conn }) => (
            <span key={target} style={{ overflowWrap: 'anywhere' }}>
              {label}{email && <> · {email}</>} <ConnectionBadge conn={conn} />
            </span>
          ))}
        </div>
      )}
      {todo > 0 && <p className="muted small" style={{ marginTop: 12 }}>Work from an account that is not connected does not count for you.</p>}
    </Card>
  );
}

export default function Me() {
  const { user, signIns } = useSession();
  return (
    <MemberLayout>
      <Card title={user.name || user.email} description={user.name ? user.email : null} actions={<Badge tone={user.role === 'admin' ? 'accent' : 'neutral'}>{user.role}</Badge>}>
        <p className="muted small">Signed in with {signIns.map((s) => s.provider).join(', ') || 'none'}.</p>
      </Card>
      <ConnectionsSummary />
      <MyEvents />
    </MemberLayout>
  );
}
