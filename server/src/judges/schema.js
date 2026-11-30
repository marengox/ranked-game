// A small JSON Schema checker for structured model output: the subset judges use (type, properties, required,
// additionalProperties, enum, items, nullable type lists). Returns null when the value fits, else the first problem.
const TYPES = {
  object: (v) => v !== null && typeof v === 'object' && !Array.isArray(v),
  array: Array.isArray,
  string: (v) => typeof v === 'string',
  number: (v) => typeof v === 'number' && Number.isFinite(v),
  integer: Number.isInteger,
  boolean: (v) => typeof v === 'boolean',
  null: (v) => v === null,
};

export function checkSchema(schema, value, path = '$') {
  if (!schema || typeof schema !== 'object') return null;
  if (schema.type) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((t) => TYPES[t]?.(value))) return `${path} should be ${types.join(' or ')}`;
  }
  if (schema.enum && !schema.enum.some((e) => e === value)) return `${path} should be one of ${schema.enum.join(', ')}`;
  if (TYPES.object(value) && (schema.properties || schema.required)) {
    for (const key of schema.required ?? []) if (!(key in value)) return `${path}.${key} is missing`;
    for (const [key, v] of Object.entries(value)) {
      const sub = schema.properties?.[key];
      if (sub) {
        const problem = checkSchema(sub, v, `${path}.${key}`);
        if (problem) return problem;
      } else if (schema.additionalProperties === false) return `${path}.${key} is not allowed`;
    }
  }
  if (Array.isArray(value) && schema.items) {
    for (let i = 0; i < value.length; i++) {
      const problem = checkSchema(schema.items, value[i], `${path}[${i}]`);
      if (problem) return problem;
    }
  }
  return null;
}
