import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { Button, Card, ErrorNote, Loading } from '../../ui.jsx';

const describe = (e) => {
  const d = e.details || {};
  switch (e.action) {
    case 'settings.update': return `Changed ${d.keys?.join(', ')}`;
    case 'secret.set': return `Set secret ${e.target}`;
    case 'secret.delete': return `Removed secret ${e.target}`;
    case 'invite.create': return `Invited ${e.target} as ${d.role}`;
    case 'invite.revoke': return `Revoked invite for ${e.target}`;
    case 'user.joined': return `${e.target} joined as ${d.role} (${d.via})`;
    case 'user.promoted': return `${e.target} became admin via a setup link`;
    case 'user.update': return `${e.target}: ${d.from?.role}/${d.from?.status} -> ${d.to?.role}/${d.to?.status}`;
    default: return `${e.action} ${e.target ?? ''}`;
  }
};

export default function Audit() {
  const [entries, setEntries] = useState(null);
  const [next, setNext] = useState(null);
  const [error, setError] = useState(null);
  const load = async (before) => {
    try {
      const r = await api(`/api/admin/audit${before ? `?before=${before}` : ''}`);
      setEntries((prev) => (before ? [...prev, ...r.entries] : r.entries));
      setNext(r.nextBefore);
    } catch (err) {
      setError(err);
    }
  };
  useEffect(() => { load(); }, []);
  if (error) return <ErrorNote error={error} />;
  if (!entries) return <Loading />;
  return (
    <div className="stack-lg">
      <div className="page-head">
        <h1>Audit log</h1>
        <p className="muted">Every admin change. Secret values are never recorded.</p>
      </div>
      <Card>
        <table className="table">
          <thead><tr><th>When</th><th>Who</th><th>What</th></tr></thead>
          <tbody>
            {entries.map((e) => (
              <tr key={e.id}>
                <td className="nowrap">{new Date(e.at).toLocaleString()}</td>
                <td>{e.actor_email || 'system'}</td>
                <td>{describe(e)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {next && <div className="row-center"><Button kind="secondary" onClick={() => load(next)}>Load more</Button></div>}
      </Card>
    </div>
  );
}
