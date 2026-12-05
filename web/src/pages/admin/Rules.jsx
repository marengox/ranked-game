import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { Badge, Button, Card, ErrorNote, Field, Loading, useResource, useToast } from '../../ui.jsx';

const when = (d) => new Date(d).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
// Point values most companies tune, grouped; the ladder (the LP curve and the ranks) lives behind "advanced".
const GROUPS = [
  { key: 'outreach', title: 'Pipeline stages (fixed points)', description: 'The judge only decides whether a stage is valid; a valid one scores these points. An edit applies to awards settled after it, never to past ones.', fields: ['outreach', 'reply', 'meeting', 'qualified', 'deal'] },
  { key: 'social', title: 'Social posts', fields: ['post', 'substantial', 'dailyCap'], labels: { post: 'Qualifying post', substantial: 'Substantial post', dailyCap: 'Posts per game day' } },
  { key: 'attendance', title: 'Attendance', fields: ['graceMinutes', 'late', 'absent'], labels: { graceMinutes: 'Grace (minutes)', late: 'Late (LP lost)', absent: 'Absent (LP lost)' } },
  { key: 'sizes', title: 'Pull request sizes (legacy buckets)', fields: ['none', 'S', 'M', 'L'] },
];
const MAIN = [['raid', 'Raid reward (LP per goal beaten)'], ['target', 'A good week (points, for bosses that count weeks)'], ['placement', 'Placement days'], ['demotionBuffer', 'Demotion buffer (LP)']];
const LADDER = [
  ['scale', 'Curve scale s (LP)'], ['par', 'Curve width p (points)'], ['mmrHalfLife', 'MMR half-life (days)'], ['mmrWeight', 'MMR weight c (0 turns MMR off)'], ['dealBankMinUsd', 'Deal minimum (USD)'],
];
const words = (s) => s.charAt(0).toUpperCase() + s.slice(1).replace(/([A-Z])/g, ' $1').toLowerCase();

function Num({ label, value, onChange }) {
  return <Field label={label}><input type="number" step="any" min="0" value={value} onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))} /></Field>;
}

export default function Rules() {
  const { data, error, loading, set } = useResource('/api/admin/rules');
  const toast = useToast();
  const [scoring, setScoring] = useState(null);
  const [tiers, setTiers] = useState(null);
  const [lists, setLists] = useState({ bands: '', ranks: '' });
  const [saveError, setSaveError] = useState(null);
  const [busy, setBusy] = useState(null);
  const [preview, setPreview] = useState(null);
  useEffect(() => {
    if (!data) return;
    setScoring(structuredClone(data.scoring));
    setTiers(structuredClone(data.tiers));
    setLists({ bands: data.scoring.bands.join(', '), ranks: data.scoring.ranks.join(', ') });
  }, [data]);
  if ((loading && !data) || !scoring) return error ? <ErrorNote error={error} /> : <Loading />;

  const draftScoring = () => ({ ...scoring, bands: lists.bands.split(',').map((x) => x.trim()).filter(Boolean).map(Number), ranks: lists.ranks.split(',').map((x) => x.trim()).filter(Boolean) });
  const dirty = JSON.stringify(draftScoring()) !== JSON.stringify(data.scoring) || JSON.stringify(tiers) !== JSON.stringify(data.tiers);
  const run = async (kind, fn) => { setBusy(kind); setSaveError(null); try { await fn(); } catch (err) { setSaveError(err); } finally { setBusy(null); } };
  const save = () => run('save', async () => {
    const r = await api('/api/admin/rules', { method: 'PUT', body: { scoring: draftScoring(), tiers } });
    set(r);
    toast(r.changed.length ? 'Rules saved. The judge and the board use them now.' : 'No changes');
  });
  const reset = (part) => run(`reset-${part}`, async () => {
    if (!window.confirm(`Go back to the default ${part === 'tiers' ? 'impact tiers' : 'points and ladder'}? The current values stay in the history.`)) return;
    set(await api(`/api/admin/rules?part=${part}`, { method: 'DELETE' }));
    toast('Back to the defaults');
  });
  const showPreview = () => run('preview', async () => setPreview((await api('/api/admin/rules/preview', { method: 'POST', body: { scoring: draftScoring(), tiers } })).markdown));
  const setGroup = (group, field, value) => setScoring({ ...scoring, [group]: { ...scoring[group], [field]: value } });
  const setTier = (i, patch) => setTiers(tiers.map((t, j) => (j === i ? { ...t, ...patch } : t)));
  const f = saveError?.fields ?? {};

  return (
    <div className="stack-lg">
      <div className="page-head">
        <h1>Rules</h1>
        <p className="muted">Every number a season can argue about. Changes are versioned and audited, apply to work scored from now on, and the rule book in the game follows them.</p>
      </div>
      <Card title="Impact tiers" description="The scale the impact scorer picks from for pull requests, commits and social posts (pipeline stages score the fixed points below). Labels and descriptions are given to the judge word for word; points are what the tier is worth before LP."
        actions={<Badge>v{data.versions.tiers}</Badge>}>
        <div className="stack">
          <table className="table">
            <thead><tr><th>Id</th><th>Label</th><th>Points</th><th>What it means (given to the judge)</th><th /></tr></thead>
            <tbody>
              {tiers.map((t, i) => (
                <tr key={i}>
                  <td>{data.tiers.some((x) => x.id === t.id) && t.id ? <code>{t.id}</code> : <input value={t.id} placeholder="new_tier" onChange={(e) => setTier(i, { id: e.target.value })} style={{ width: '8rem' }} />}</td>
                  <td><input value={t.label} onChange={(e) => setTier(i, { label: e.target.value })} style={{ width: '9rem' }} /></td>
                  <td><input type="number" step="any" min="0" value={t.points} onChange={(e) => setTier(i, { points: e.target.value === '' ? '' : Number(e.target.value) })} style={{ width: '5rem' }} /></td>
                  <td><textarea rows={2} value={t.description} onChange={(e) => setTier(i, { description: e.target.value })} /></td>
                  <td>{t.id !== 'none' && <Button kind="ghost" className="btn btn-ghost btn-sm" type="button" onClick={() => setTiers(tiers.filter((_, j) => j !== i))}>Remove</Button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {f['rules.tiers'] && <div className="note note-error">{f['rules.tiers']}</div>}
          <div className="row">
            <Button kind="ghost" type="button" onClick={() => setTiers([...tiers, { id: '', label: '', points: 0, description: '' }])}>Add a tier</Button>
            <Button kind="ghost" type="button" busy={busy === 'reset-tiers'} onClick={() => reset('tiers')}>Reset tiers to defaults</Button>
          </div>
        </div>
      </Card>
      <Card title="Points" actions={<Badge>v{data.versions.scoring}</Badge>}>
        <div className="stack">
          <div className="grid-2">{MAIN.map(([k, label]) => <Num key={k} label={label} value={scoring[k]} onChange={(v) => setScoring({ ...scoring, [k]: v })} />)}</div>
          {GROUPS.map((g) => (
            <div key={g.key}>
              <h3 className="small">{g.title}</h3>
              {g.description && <p className="muted small">{g.description}</p>}
              <div className="grid-3">{g.fields.map((k) => <Num key={k} label={g.labels?.[k] ?? words(k)} value={scoring[g.key][k]} onChange={(v) => setGroup(g.key, k, v)} />)}</div>
            </div>
          ))}
          <details>
            <summary>Advanced: the ladder (the LP curve and ranks)</summary>
            <div className="stack">
              <p className="muted small">How LP moves: a player's gap is their points today minus the team's median, and LP follows s × ln(1 + gap ÷ p) (mirrored for a gap below 0), moving on each of their events and squared at the day's close. s sets how much LP a gap is worth; p sets how many points it takes before the curve flattens. Change these only if you know what they do.</p>
              <div className="grid-3">{LADDER.map(([k, label]) => <Num key={k} label={label} value={scoring[k]} onChange={(v) => setScoring({ ...scoring, [k]: v })} />)}</div>
              <h3 className="small">Per-kind normalisation</h3>
              <p className="muted small">Weighs each kind of work (pull requests and commits, pipeline stages, social posts) against its own typical day: a day's points of a kind count × K ÷ the median active day of that kind across the team over the previous days, K being the median active day of all work. Lanes whose points run bigger or smaller then play on equal terms. A kind with too few active days in the window is left as it is. Attendance and raids are never rescaled.</p>
              <label className="switch small"><input type="checkbox" checked={scoring.normalize.enabled} onChange={(e) => setGroup('normalize', 'enabled', e.target.checked)} /> Normalise points per kind</label>
              <div className="grid-3">
                <Num label="Window (game days)" value={scoring.normalize.windowDays} onChange={(v) => setGroup('normalize', 'windowDays', v)} />
                <Num label="Fewest active days per kind" value={scoring.normalize.minActiveDays} onChange={(v) => setGroup('normalize', 'minActiveDays', v)} />
              </div>
              <Field label="Rank floors (LP, increasing, one fewer than ranks)"><input value={lists.bands} onChange={(e) => setLists({ ...lists, bands: e.target.value })} /></Field>
              <Field label="Rank names (lowest first)"><input value={lists.ranks} onChange={(e) => setLists({ ...lists, ranks: e.target.value })} /></Field>
            </div>
          </details>
          {f['rules.scoring'] && <div className="note note-error">{f['rules.scoring']}</div>}
          <div className="row"><Button kind="ghost" type="button" busy={busy === 'reset-scoring'} onClick={() => reset('scoring')}>Reset points and ladder to defaults</Button></div>
        </div>
      </Card>
      {saveError && !Object.keys(f).length && <ErrorNote error={saveError} />}
      <div className="row-end">
        <Button kind="secondary" type="button" busy={busy === 'preview'} onClick={showPreview}>Preview the rule book</Button>
        <Button type="button" busy={busy === 'save'} disabled={!dirty} onClick={save}>Save rules</Button>
      </div>
      <Card title="Rule book" description="Generated from the rules and served to the game (the book on the HUD). The preview shows your unsaved changes."
        actions={<a className="btn btn-ghost btn-sm" href="/play/" target="_blank" rel="noreferrer">Open the game</a>}>
        {preview ? <pre className="code-block prompt-text">{preview}</pre> : <p className="muted">Press "Preview the rule book" to see it.</p>}
      </Card>
      <Card title="History">
        {data.history.length === 0 ? <p className="muted">The defaults have never been changed.</p> : (
          <table className="table">
            <thead><tr><th>What</th><th>Version</th><th>When</th><th>Who</th></tr></thead>
            <tbody>{data.history.map((h, i) => <tr key={i}><td>{h.part === 'tiers' ? 'Impact tiers' : 'Points and ladder'}</td><td>v{h.version}</td><td>{when(h.at)}</td><td>{h.by ?? '-'}</td></tr>)}</tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
