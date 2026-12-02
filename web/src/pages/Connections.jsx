import { useSession } from '../session.jsx';
import { useBranding } from '../branding.jsx';
import MemberLayout from './MemberLayout.jsx';
import ConnectedAccounts from './ConnectedAccounts.jsx';

// /me/connections: where each member links their own accounts (their GitHub login, their Google mailbox, their X
// handle) so their work counts for them. Connect and verify flows come back here.
export default function Connections() {
  const { user } = useSession();
  const { branding } = useBranding();
  return (
    <MemberLayout>
      <div className="page-head">
        <h1>Connections</h1>
        <p className="muted">
          Link the accounts your own work happens in, so it counts for you. Only you can connect your accounts.
          {user.role === 'admin' ? ' Team-wide setup (apps, credentials, which repositories count) is under Admin > Connectors.' : ' Your admin sets up each service for the team.'}
        </p>
      </div>
      <ConnectedAccounts productName={branding.productName} />
    </MemberLayout>
  );
}
