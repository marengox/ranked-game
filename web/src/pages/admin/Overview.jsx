import { Link } from 'react-router-dom';
import { Card, ErrorNote, Loading, useResource } from '../../ui.jsx';

export default function Overview() {
  const settings = useResource('/api/admin/settings');
  const members = useResource('/api/admin/members');
  const players = useResource('/api/admin/players');
  const seasons = useResource('/api/admin/seasons');
  if (settings.loading || members.loading) return <Loading />;
  if (settings.error || members.error) return <ErrorNote error={settings.error || members.error} />;
  const v = settings.data.values;
  const items = [
    { done: Boolean(v['company.name']), label: 'Name your company', to: '/admin/company' },
    { done: v['auth.providers'].length > 0, label: 'Set up sign-in', to: '/admin/access' },
    { done: Boolean(v['company.description']), label: 'Describe the company for the judges', to: '/admin/company' },
    { done: members.data.users.length + members.data.invites.length > 1 || v['access.allowedDomains'].length > 0, label: 'Invite your team', to: '/admin/members' },
    { soon: true, label: 'Add an OpenAI or Anthropic key' },
    { done: Boolean(players.data?.players.some((x) => x.active)), label: 'Choose who plays', to: '/admin/players' },
    { done: Boolean(seasons.data?.seasons.length), label: 'Create the first season', to: '/admin/seasons' },
    { soon: true, label: 'Turn on connectors (GitHub, Google, X, LinkedIn, Slack)' },
  ];
  return (
    <div className="stack-lg">
      <div className="page-head">
        <h1>{v['company.name'] || 'Overview'}</h1>
        <p className="muted">{members.data.users.length} member{members.data.users.length === 1 ? '' : 's'}, {members.data.invites.length} pending invite{members.data.invites.length === 1 ? '' : 's'}</p>
      </div>
      <Card title="Getting started">
        <ul className="checklist">
          {items.map((i) => (
            <li key={i.label} className={i.done ? 'done' : i.soon ? 'soon' : ''}>
              <span className="check">{i.done ? '✓' : ''}</span>
              {i.to && !i.done ? <Link to={i.to}>{i.label}</Link> : <span>{i.label}</span>}
              {i.soon && <span className="badge badge-neutral">coming next</span>}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
