import { Link } from 'react-router-dom';
import { Card, ErrorNote, Loading, useResource } from '../../ui.jsx';

const when = (at) => new Date(at).toLocaleString();

export default function Overview() {
  const { data, loading, error } = useResource('/api/admin/overview');
  if (loading) return <Loading />;
  if (error) return <ErrorNote error={error} />;
  const { setup, connectors, aiUsage, recentEvents } = data;
  const items = [
    [setup.companyName, 'Name your company', '/admin/company'],
    [setup.authProviders.length, 'Set up sign-in', '/admin/access'],
    [setup.companyDescription, 'Describe the company for the judges', '/admin/company'],
    [setup.members > 1 || setup.invites > 0 || setup.allowedDomains.length, 'Invite your team', '/admin/members'],
    [setup.aiKeyConfigured, 'Add an OpenAI or Anthropic key', '/admin/ai'],
    [setup.activePlayers, 'Choose who plays', '/admin/players'],
    [setup.seasons, 'Create the first season', '/admin/seasons'],
    [setup.enabledConnectors, 'Turn on a connector', '/admin/connectors'],
  ];
  return (
    <div className="stack-lg">
      <div className="page-head">
        <h1>{setup.companyName || 'Overview'}</h1>
        <p className="muted">{setup.members} member{setup.members === 1 ? '' : 's'}, {setup.invites} pending invite{setup.invites === 1 ? '' : 's'}</p>
      </div>
      {data.googleWarnings?.length > 0 && (
        <div className="note note-error" role="alert">
          <strong>Google needs reconnecting</strong>
          <p>Ask these players to reconnect Google under Connections so their activity can sync:</p>
          <ul>{data.googleWarnings.map(({ id, name }) => <li key={id}>{name} ({id})</li>)}</ul>
        </div>
      )}
      <Card title="Getting started" description={`${items.filter(([done]) => done).length} of ${items.length} steps complete`}>
        <ul className="checklist">
          {items.map(([done, label, to]) => (
            <li key={label} className={done ? 'done' : ''}>
              <span className="check" aria-label={done ? 'Complete' : 'Incomplete'}>{done ? '✓' : ''}</span>
              <Link to={to}>{label}</Link>
            </li>
          ))}
        </ul>
      </Card>
      <Card title="Connector health" actions={<Link to="/admin/connectors">Manage connectors</Link>}>
        {!connectors.length && <p className="muted">No connectors enabled.</p>}
        {connectors.map((c) => (
          <div className="list-row" key={c.id}>
            <div>
              <strong>{c.label}</strong>
              <div className="muted">{c.lastSyncAt ? `Last sync: ${when(c.lastSyncAt)}` : 'No sync recorded'}</div>
              {c.lastError && <div>Last error: {c.lastError}</div>}
            </div>
            {c.id === 'google' && data.googleWarnings?.length > 0
              ? <span className="badge badge-warn">Needs attention</span>
              : <span className="badge badge-neutral">{!c.health ? 'Not checked' : c.health.ok ? 'Working' : 'Not working'}</span>}
          </div>
        ))}
      </Card>
      <Card title="AI spend this month" description={`${aiUsage.month} (UTC) · Billing amounts are not tracked.`} actions={<Link to="/admin/ai">AI usage</Link>}>
        <p>{aiUsage.calls.toLocaleString()} calls · {aiUsage.inputTokens.toLocaleString()} input tokens · {aiUsage.outputTokens.toLocaleString()} output tokens</p>
      </Card>
      <Card title="Recent scored events" actions={<Link to="/admin/events">View events</Link>}>
        {!recentEvents.length && <p className="muted">No scored events yet.</p>}
        {recentEvents.map((e) => (
          <div className="list-row" key={e.id}>
            <div>
              <strong>{e.title}</strong>
              <div className="muted">{e.playerName || e.player} · {e.kind} · {when(e.at)}</div>
            </div>
            <span>{e.points} pts{e.tier ? ` · ${e.tier}` : ''}</span>
          </div>
        ))}
      </Card>
    </div>
  );
}
