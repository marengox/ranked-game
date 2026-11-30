// Registry of season environments: src/env/<theme>/index.js, one per theme in src/game/world.js THEMES.
// Each module exports createEnvironment(ctx) (contract in docs/ranked-game.md "Environment module").
// A theme without a module falls back to the placeholder. Never edit this file to add a theme.
import * as placeholder from './placeholder.js';

const modules = import.meta.glob('./*/index.js', { eager: true });

export const hasEnvironment = (theme) => Boolean(modules[`./${theme}/index.js`]);
export function createEnvironment(theme, ctx) {
  const m = modules[`./${theme}/index.js`] ?? placeholder;
  return m.createEnvironment(ctx);
}
