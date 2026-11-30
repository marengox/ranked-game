// Test harness for the X and LinkedIn connectors: the real engine Store over PGlite (engine test company: Ada, Ben,
// Cleo; America/Los_Angeles, days turning at 16:00), fake X and LinkedIn APIs through an injected fetch, and a
// connector ctx shaped like the framework's (server/src/connectors/README.md). No network.
import { testStore } from '../engine/helpers.js';
import x, { xPass } from '../../src/connectors/x/index.js';
import linkedin, { linkedinPass } from '../../src/connectors/linkedin/index.js';

export const START = '2026-11-18T00:00:00.000Z';
export const NOW = '2026-11-18T12:00:00.000Z';
export { x, linkedin };

// Fixtures. X user ids: ada 42, ben 99. LinkedIn: ada urn:li:person:ada1, ben urn:li:person:ben1.
export const X_IDS = { ada_builds: '42', ben_ships: '99', cleo_codes: '77' };
export const tweet = (id, text = 'Northwind ships useful engineering', at = '2026-11-18T01:00:00Z', extra = {}) => ({
  id: String(id), text, created_at: at, author_id: '42', conversation_id: String(id), ...extra,
});
export const post = (id, text = 'Northwind ships useful engineering', at = '2026-11-18T01:00:00Z', extra = {}) => ({
  id: `urn:li:share:${id}`, commentary: text, publishedAt: Date.parse(at), createdAt: Date.parse(at),
  author: 'urn:li:person:ada1', lifecycleState: 'PUBLISHED', ...extra,
});
export const xPage = (data = [], next) => ({ data, meta: { result_count: data.length, ...(next ? { next_token: next } : {}) } });
export const liPage = (elements = [], links = [], start = 0) => ({ elements, paging: { start, count: 100, links } });
export const response = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
export const ruling = (extra = {}) => ({ relevant: true, tier: 'small', points: 3, rationale: 'Relevant original Northwind work.', scorePending: false, ...extra });

// A ctx like the framework's for one connector. links: { x: { player: handle }, linkedin: { player: externalId } }.
export function connectorCtx(connector, { store, fetch, judge, clock, settings = {}, secrets = {}, links, tokens, marks, state }) {
  const players = () => ['cleo', 'ben', 'ada'].map((id, i) => ({ id, name: id[0].toUpperCase() + id.slice(1), userId: i + 1, identities: links.x[id] ? { x: links.x[id] } : {} }));
  const userOf = (player) => players().find((p) => p.id === player).userId;
  return {
    id: connector.id, connector, store, judge: judge(), fetch, log: () => {}, now: () => new Date(clock.at),
    settings: Object.fromEntries(Object.entries(connector.company.settings).map(([k, def]) => [k, settings[k] ?? def.default])),
    secrets: Object.fromEntries(Object.keys(connector.company.secrets).map((k) => [k, secrets[k] ?? null])),
    company: { name: 'Northwind Labs', description: 'Developer tools.', timezone: 'America/Los_Angeles', domains: ['northwind.example'] },
    players,
    identities: async (field) => new Map(Object.entries(links[field] ?? {}).map(([player, handle]) => [handle.toLowerCase(), player])),
    connections: async () => (connector.id === 'x'
      ? Object.entries(links.x).map(([player, handle]) => ({ userId: userOf(player), playerId: player, externalId: handle, status: 'connected' }))
      : Object.entries(links.linkedin).map(([player, externalId]) => ({ userId: userOf(player), playerId: player, externalId, status: 'connected' }))),
    async connection(userId) {
      const player = players().find((p) => p.userId === userId)?.id;
      const token = tokens[player];
      if (token instanceof Error) throw token;
      return token ? { userId, playerId: player, accessToken: token } : null;
    },
    async markConnection(userId, result) { marks.push({ userId, ...result }); },
    state: { get: async (name) => state.get(name) ?? null, set: async (name, value) => { state.set(name, value); } },
  };
}

// setup(t, { links, settings, secrets, judge, route }): activates every linked account at START (empty reads), then
// installs route. sync(now) runs the X pass then the LinkedIn pass, each only when someone is linked.
export async function setup(t, { links = { x: { ada: 'ada_builds' } }, settings = {}, secrets = {}, judge, route, tokens } = {}) {
  const { store, clock } = await testStore(t, NOW);
  const calls = []; const events = []; const marks = []; const state = new Map();
  links = { x: {}, linkedin: {}, ...links };
  tokens ??= { ada: 'test-linkedin-token-ada', ben: 'test-linkedin-token-ben' };
  let handler = null;
  let currentJudge = judge ?? { evaluateEvent: async (event) => { events.push(event); return ruling(); } };
  const fetch = async (url, options) => {
    const u = new URL(url);
    calls.push({ url: u, options });
    const lookup = /^\/2\/users\/by\/username\/(.+)$/.exec(u.pathname);
    if (lookup) {
      const id = X_IDS[decodeURIComponent(lookup[1]).toLowerCase()];
      return response(id ? { data: { id, username: lookup[1] } } : { errors: [{ title: 'Not Found Error' }] });
    }
    const result = await handler(u, options);
    return result?.json ? result : response(result);
  };
  const baseSettings = { apiVersion: '202609', ...settings };
  const baseSecrets = { bearerToken: 'test-x-token', clientSecret: 'test-client-secret', ...secrets };
  const ctxFor = (connector, over = {}) => connectorCtx(connector, { store, fetch, judge: () => currentJudge, clock, settings: baseSettings, secrets: baseSecrets, links, tokens, marks, state, ...over });
  const sync = async (now = NOW) => {
    clock.at = new Date(now);
    const report = { players: {} };
    for (const [connector, pass, field] of [[x, xPass, 'x'], [linkedin, linkedinPass, 'linkedin']]) {
      if (!Object.keys(links[field]).length) continue;
      const r = await pass(ctxFor(connector));
      for (const [player, value] of Object.entries(r.players)) (report.players[player] ??= {})[field] = value;
    }
    return report;
  };
  handler = (u) => (u.hostname === 'api.linkedin.com' ? liPage() : xPage());
  await sync(START);
  handler = route ?? (() => xPage());
  calls.length = 0;
  return {
    store, clock, calls, events, marks, links, tokens, sync, ctxFor,
    setRoute: (r) => { handler = r; }, setJudge: (j) => { currentJudge = j; },
    state: async (player = 'ada') => JSON.parse(await store.getState(`social:v1:${player}`)),
    ledger: async () => (await store.query("SELECT * FROM ledger WHERE kind = 'social' ORDER BY event_at, ref")).rows,
    apiCalls: () => calls.filter((c) => !c.url.pathname.startsWith('/2/users/by/')),
  };
}
