// The engine's side of the judges contract (judges/runner.js and judges/prompts.js, the AI providers):
//   runner.run({ role, prompt, schema, schemaName, effort }) -> { output, provider, model, ... }   (preferred)
//   runner.complete(same)                                    -> output                            (fallback)
//   preparePrompt(db, name, vars) -> { text, version, source }
// A provider error that says nothing about the event (rate limit, outage, missing key) carries .transient = true: the
// work waits and is retried next pass, exactly as internal treated its judge's transient errors.

// One call for a role: { output, model }. model is "<provider>/<model>" when the runner reports it.
export async function callRole(runner, { role, prompt, schema, schemaName, effort, tools = null, onToolCall = null, maxToolCalls }) {
  const args = { role, prompt, schema, schemaName, ...(effort ? { effort } : {}), ...(tools?.length && onToolCall ? { tools, onToolCall, ...(maxToolCalls ? { maxToolCalls } : {}) } : {}) };
  if (typeof runner.run === 'function') {
    const result = await runner.run(args);
    return { output: result.output, model: [result.provider, result.model].filter(Boolean).join('/') || role };
  }
  return { output: await runner.complete(args), model: role };
}

// Prompts bound to a database: async (name, vars) -> { text, version }.
export const promptsFrom = (db, preparePrompt) => (name, vars = {}) => preparePrompt(db, name, vars);

// The judges, when the providers module is installed: { runner, prompts, settings } or null. Imported lazily so the
// engine runs (and its tests pass) without it: with no judges, events wait unjudged.
export async function loadJudges({ db, keys, fetch, log }) {
  let runnerModule, promptsModule;
  try {
    [runnerModule, promptsModule] = await Promise.all([import('../judges/runner.js'), import('../judges/prompts.js')]);
  } catch (error) {
    if (error?.code !== 'ERR_MODULE_NOT_FOUND') throw error;
    return null;
  }
  const runner = runnerModule.createRunner({ db, keys, fetch, log });
  return { runner, prompts: promptsFrom(db, promptsModule.preparePrompt) };
}
