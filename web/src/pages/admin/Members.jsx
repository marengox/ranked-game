import { useState } from 'react';
import { api } from '../../api.js';
import { useSession } from '../../session.jsx';
import { Badge, Button, Card, ErrorNote, Field, Loading, useResource, useToast } from '../../ui.jsx';

const when = (d) => (d ? new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : 'never');

export default function Members() {
  const { data, error, loading, set } = useResource('/api/admin/members');
  const { user: me } = useSession();
  const toast = useToast();
  const [invite, setInvite] = useState({ email: '', role: 'member' });
  const [inviteError, setInviteError] = useState(null);
  const [busy, setBusy] = useState(false);
  if (loading) return <Loading />;
  if (error) return <ErrorNote error={error} />;

  const act = async (fn, message) => {
    try {
      set(await fn());
      if (message) toast(message);
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  const sendInvite = async (e) => {
    e.preventDefault();
    setBusy(true);
    setInviteError(null);
    try {
      set(await api('/api/admin/invites', { method: 'POST', body: invite }));
      toast(`Invited ${invite.email}`);
      setInvite({ email: '', role: invite.role });
    } catch (err) {
      setInviteError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack-lg">
      <div className="page-head">
        <h1>Members</h1>
        <p className="muted">Everyone who can sign in. Choosing who plays comes with Players.</p>
      </div>
      <Card title="Invite someone" description="They can sign in with any enabled provider using this email.">
        <form className="invite-row" onSubmit={sendInvite}>
          <Field label="Email" error={inviteError?.fields?.email}>
            <input type="email" required value={invite.email} onChange={(e) => setInvite({ ...invite, email: e.target.value })} placeholder="name@company.com" />
          </Field>
          <Field label="Role">
            <select value={invite.role} onChange={(e) => setInvite({ ...invite, role: e.target.value })}>
              <option value="member">Member</option>
              <option value="admin">Admin</option>
            </select>
          </Field>
          <Button busy={busy}>Send invite</Button>
        </form>
        {inviteError && !inviteError.fields?.email && <ErrorNote error={inviteError} />}
      </Card>
      <Card title={`People (${data.users.length})`}>
        <table className="table">
          <thead><tr><th>Name</th><th>Signs in with</th><th>Last sign-in</th><th>Role</th><th>Status</th></tr></thead>
          <tbody>
            {data.users.map((u) => (
              <tr key={u.id} className={u.status === 'disabled' ? 'dim' : ''}>
                <td><strong>{u.name || u.email}</strong>{u.id === me.id && <Badge tone="accent">you</Badge>}<div className="muted small">{u.email}</div></td>
                <td>{u.providers.join(', ') || '-'}</td>
                <td>{when(u.lastLoginAt)}</td>
                <td>
                  <select value={u.role} onChange={(e) => act(() => api(`/api/admin/users/${u.id}`, { method: 'PATCH', body: { role: e.target.value } }), 'Role updated')}>
                    <option value="member">Member</option>
                    <option value="admin">Admin</option>
                  </select>
                </td>
                <td>
                  <Button kind="ghost" className="btn btn-ghost btn-sm" type="button"
                    onClick={() => act(() => api(`/api/admin/users/${u.id}`, { method: 'PATCH', body: { status: u.status === 'active' ? 'disabled' : 'active' } }), u.status === 'active' ? 'Disabled and signed out' : 'Re-enabled')}>
                    {u.status === 'active' ? 'Disable' : 'Enable'}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      {data.invites.length > 0 && (
        <Card title={`Pending invites (${data.invites.length})`}>
          <table className="table">
            <thead><tr><th>Email</th><th>Role</th><th>Invited</th><th /></tr></thead>
            <tbody>
              {data.invites.map((i) => (
                <tr key={i.email}>
                  <td>{i.email}</td>
                  <td>{i.role}</td>
                  <td>{when(i.createdAt)}{i.invitedBy ? ` by ${i.invitedBy}` : ''}</td>
                  <td className="right"><Button kind="ghost" className="btn btn-ghost btn-sm" type="button" onClick={() => act(() => api(`/api/admin/invites/${encodeURIComponent(i.email)}`, { method: 'DELETE' }), 'Invite revoked')}>Revoke</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
