// Settings field builders for connectors: each returns a settings def ({ default, validate, label, ... }) that
// registerSettings() accepts, plus what the admin form needs to render it (input, help, placeholder, options).
const problemOf = (v, { required, max, pattern, patternHelp }) => {
  if (typeof v !== 'string') return 'must be text';
  if (required && !v.trim()) return 'is required';
  if (v.length > max) return `must be at most ${max} characters`;
  if (v && pattern && !pattern.test(v)) return patternHelp || 'has the wrong format';
  return null;
};

function text({ label, default: def = '', max = 300, required = false, placeholder = '', help = '', pattern = null, patternHelp = '' } = {}) {
  return { label, default: def, input: 'text', placeholder, help, validate: (v) => problemOf(v, { required, max, pattern, patternHelp }) };
}

function textarea(options = {}) {
  return { ...text({ max: 4000, ...options }), input: 'textarea' };
}

function boolean({ label, default: def = false, help = '' } = {}) {
  return { label, default: def, input: 'boolean', help, validate: (v) => (typeof v === 'boolean' ? null : 'must be true or false') };
}

function number({ label, default: def = 0, min = -Infinity, max = Infinity, integer = false, help = '' } = {}) {
  return {
    label, default: def, input: 'number', help, min: Number.isFinite(min) ? min : null, max: Number.isFinite(max) ? max : null,
    validate: (v) => {
      if (typeof v !== 'number' || !Number.isFinite(v)) return 'must be a number';
      if (integer && !Number.isInteger(v)) return 'must be a whole number';
      if (v < min || v > max) return `must be between ${min} and ${max}`;
      return null;
    },
  };
}

function select({ label, options, default: def = options?.[0]?.value, help = '' } = {}) {
  const values = options.map((o) => o.value);
  return { label, default: def, input: 'select', options, help, validate: (v) => (values.includes(v) ? null : `must be one of ${values.join(', ')}`) };
}

function list({ label, default: def = [], max = 100, itemMax = 300, item = null, options = null, help = '', placeholder = '' } = {}) {
  const values = options?.map((o) => o.value);
  return {
    label, default: def, input: 'list', options, help, placeholder,
    validate: (v) => {
      if (!Array.isArray(v)) return 'must be a list';
      if (v.length > max) return `must have at most ${max} entries`;
      if (new Set(v).size !== v.length) return 'must not repeat entries';
      for (const x of v) {
        if (typeof x !== 'string' || !x || x.length > itemMax) return `has an invalid entry: ${String(x).slice(0, 80)}`;
        if (values && !values.includes(x)) return `has an unknown entry: ${x.slice(0, 80)}`;
        const problem = item?.(x);
        if (problem) return `${x.slice(0, 80)}: ${problem}`;
      }
      return null;
    },
  };
}

export const field = { text, textarea, boolean, number, select, list };
