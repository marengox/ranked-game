// The judge: rules on PR sizes, direct commits, sales milestones and monthly goals. Signed-document notices are
// classified on the gate's fast model: a pipeline stage is classify-only.
// Hides 1-stage sizing (role 'judge') vs 2-stage (gate + scorer) evaluation and verdict persistence behind one seam so
// callers never branch on evaluator presence. Models are called through the judges runner (judge-runner.js).
import { IMPACT_TIERS, impactSize } from './rules.js';
import { buildPrInput, buildDirectInput, listFiles, isNoise, sealed, boundedEvent } from './evidence.js';
import { conversationView } from './conversation.js';
import { callRole } from './judge-runner.js';
import { PLAYERS } from './rules.js';

export { buildPrInput, buildDirectInput, listFiles, isNoise };

const object = (properties) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const PR_SCHEMA = object({ size: { type: 'string', enum: ['none', 'S', 'M', 'L'] }, summary: { type: 'string' }, reason: { type: 'string' } });
const DIRECT_SCHEMA = object({ features: { type: 'array', items: object({ title: { type: 'string' }, commits: { type: 'array', items: { type: 'integer' } }, size: { type: 'string', enum: ['none', 'S', 'M', 'L'] }, summary: { type: 'string' }, reason: { type: 'string' } }) } });
const OUTREACH_SCHEMA = object({ verdict: { type: 'string', enum: ['met', 'not_met'] }, reason: { type: 'string' } });
// The month numbers a goals provider can report, { id: meaning }. The goal judge picks one (or none) per goal.
export const GOAL_METRICS = Object.freeze({ revenue: 'Revenue booked this month', deliverables: 'Deliverables shipped this month', hours: 'Billable hours this month', cash: 'Cash at the end of the month', net_burn: 'Net burn this month', spent: 'Money spent this month', compute: 'Compute spend this month' });
const goalSchema = (metrics) => object({ measurable: { type: 'boolean' }, metric: { type: 'string', enum: [...Object.keys(metrics), 'none'] }, target: { type: 'number' }, direction: { type: 'string', enum: ['at_least', 'at_most'] }, reason: { type: 'string' } });
const SIGNAL_SCHEMA = object({ stage: { type: 'string', enum: ['deal', 'qualified', 'none'] }, counterparty: { type: 'string' }, reason: { type: 'string' } });

// Checks the judge's list against the real commits. Numbers that don't exist or repeat are dropped,
// and a feature left with no commits goes. An empty answer means the day delivered nothing.
export function normalizeFeatures(features, shas, maxFeatures = 12) {
  if (features.length > maxFeatures) throw new Error(`Judge returned ${features.length} features`);
  const used = new Set();
  const clean = [];
  for (const feature of features) {
    const own = [...new Set(feature.commits)].filter((n) => Number.isInteger(n) && n >= 1 && n <= shas.length && !used.has(n));
    if (!own.length) continue;
    own.forEach((n) => used.add(n));
    clean.push({ title: feature.title, size: feature.size, summary: feature.summary, reason: feature.reason, commits: own.map((n) => shas[n - 1]) });
  }
  if (clean.length) return clean;
  return [{ title: 'Direct commits', size: 'none', summary: 'No separate feature found.', reason: 'The judge found nothing to size in these commits.', commits: [...shas] }];
}

export const impactRuling = (verdict, title) => ({
  size: impactSize(verdict.points),
  summary: title,
  reason: verdict.rationale,
  points: verdict.points,
  promptVersion: verdict.scoreVersion ?? verdict.gateVersion,
  model: verdict.scoreModel ?? verdict.gateModel,
});

// Recheck inside the claim: another process may have completed between our read and acquisition.
export async function persistVerdict(store, evaluateFn, raw, { withClaim, owner, limiter }) {
  const event = boundedEvent(raw);
  const existing = await store.getVerdict(event.kind, event.ref);
  if (existing && !existing.scorePending) return existing;
  const evaluate = async () => {
    const previous = await store.getVerdict(event.kind, event.ref);
    if (previous && !previous.scorePending) return previous;
    // What the judge read and looked up (relevance.js judgeContext) is kept with the evidence, for the admin's logs.
    const withProfile = (v) => (v?.parties || v?.counterpartyProfile || v?.companyContext || v?.judgeContext
      ? { ...event, ...(v.parties ? { parties: v.parties } : {}), ...(v.counterpartyProfile ? { counterpartyProfile: v.counterpartyProfile } : {}), ...(v.companyContext ? { companyContext: v.companyContext } : {}), ...(v.judgeContext ? { judgeContext: v.judgeContext } : {}) }
      : event);
    const verdict = await evaluateFn(previous?.evidence ?? event, { previous, onGate: (gate) => store.saveVerdict(gate, withProfile(gate)) });
    return store.saveVerdict(verdict, withProfile(verdict));
  };
  return limiter(() => withClaim(store, event.kind, event.ref, evaluate, owner));
}

export function asJudge(judge) {
  if (!judge) return judge;
  if (typeof judge.rulePr === 'function' && typeof judge.ruleDirectFeature === 'function' && typeof judge.ruleOutreachClaim === 'function') return judge;
  const evaluateFn = typeof judge.evaluateEvent === 'function'
    ? judge.evaluateEvent.bind(judge)
    : typeof judge.evaluator?.evaluate === 'function'
      ? judge.evaluator.evaluate.bind(judge.evaluator)
      : null;
  return {
    ...judge,
    evaluateEvent: evaluateFn,
    async rulePr({ store, prEvent, ref, title, withClaim, owner, limiter }) {
      if (evaluateFn) return impactRuling(await persistVerdict(store, evaluateFn, { ...prEvent, kind: 'pr', ref }, { withClaim, owner, limiter }), title);
      return limiter(() => withClaim(store, 'pr', ref, async () => {
        const key = `pr_ruling:${ref}`;
        const cached = await store.getState(key);
        const result = cached ? JSON.parse(cached) : await judge.sizePr(prEvent);
        if (!cached) await store.setState(key, JSON.stringify(result));
        return result;
      }, owner));
    },
    async ruleDirectFeature({ store, feature, ref, repo, perCommit, withClaim, owner, limiter }) {
      if (!evaluateFn) return feature;
      const verdict = await persistVerdict(store, evaluateFn, { ...feature, kind: 'direct', ref, repo, perCommit }, { withClaim, owner, limiter });
      return { ...feature, ...impactRuling(verdict, feature.summary) };
    },
    async ruleOutreachClaim({ store, claim, evidence, ref, withClaim, owner, limiter }) {
      let ruling = await limiter(() => withClaim(store, 'outreach', ref, async () => {
        const key = `outreach_claim_ruling:${ref}`;
        const cached = await store.getState(key);
        const result = cached ? JSON.parse(cached) : await judge.checkOutreach({ ...claim, ...evidence });
        if (!cached) await store.setState(key, JSON.stringify(result));
        return result;
      }, owner));
      if (evaluateFn) {
        const verdict = await persistVerdict(store, evaluateFn, { ...claim, ...evidence, kind: 'outreach', source: 'claim', ref, milestone: ruling.verdict }, { withClaim, owner, limiter });
        // Classify-only: a met, relevant claim scores the points table (ruleClaim), never verdict points.
        ruling = { ...ruling, reason: verdict.rationale, verdict: verdict.relevant && ruling.verdict === 'met' ? 'met' : 'not_met', promptVersion: verdict.gateVersion, model: verdict.gateModel };
      }
      return ruling;
    },
  };
}

// runner: the judges runner; prompts: async (name, vars) -> { text, version }; metrics: the goals provider's numbers
// ({ id: meaning }) for readGoal. evaluator: the two-stage gate + scorer (relevance.js), or null for 1-stage sizing.
export function createJudge({ runner, prompts, metrics = GOAL_METRICS, evaluator = null }) {
  const vars = (extra = {}) => ({ players: PLAYERS.map((p) => p.name), context: '', ...extra });
  const rule = async (promptName, content, schema, extra, role = 'judge') => {
    const prompt = await prompts(promptName, vars(extra));
    const { output, model } = await callRole(runner, { role, prompt: `${prompt.text}\n\n${content}`, schema, schemaName: promptName.replace(/-/g, '_') });
    return { ...output, promptVersion: prompt.version, model };
  };
  const base = {
    evaluator,
    evaluateEvent: evaluator ? (event, opts) => evaluator.evaluate(event, opts) : null,
    sizePr: (input) => rule('pr-judge', buildPrInput(input), PR_SCHEMA),
    splitDirect: async (input) => {
      const [pr, direct] = await Promise.all([prompts('pr-judge', vars()), prompts('direct-judge', vars())]);
      const { output, model } = await callRole(runner, { role: 'judge', prompt: `${pr.text}\n\n${direct.text}\n\n${buildDirectInput(input)}`, schema: DIRECT_SCHEMA, schemaName: 'direct_judge' });
      const shas = input.perCommit.map((c) => c.sha);
      return { features: normalizeFeatures(output.features, shas), promptVersion: `${pr.version}+${direct.version}`, model };
    },
    classifySignal: ({ sender, subject, snippet, body, at, player }) => rule('signal-judge', `<notice>\n${sealed(`Inbox of: ${player || 'a teammate'}\nDate: ${at}\nFrom: ${sender}\nSubject: ${subject}\nSnippet: ${snippet ?? ''}${body ? `\nBody: ${body}` : ''}`, 'notice')}\n</notice>`, SIGNAL_SCHEMA, undefined, 'gate'),
    readGoal: ({ goal, month }) => rule('goal-judge', `Month: ${month}\n\n<goal>\n${sealed(goal, 'goal')}\n</goal>`, goalSchema(metrics), { metrics: Object.entries(metrics).map(([id, meaning]) => `- ${id}: ${meaning}`).join('\n') }),
    checkOutreach: ({ prospect, stage, note, conversations = [], meetings = [] }) => rule('outreach-judge', `Claim: ${prospect} reached the stage "${stage}".\n\n<evidence>\n${sealed(`Note from the player: ${note?.trim() || '(none)'}\n\nMeetings:\n${meetings.join('\n') || '(none)'}\n\nConversations:\n${conversations.map((c) => JSON.stringify(conversationView(c))).join('\n\n') || '(none)'}`, 'evidence')}\n</evidence>`, OUTREACH_SCHEMA),
  };
  return asJudge(base);
}
