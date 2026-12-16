/**
 * A small JSON Schema toolkit for the effect DSL: builders for the subset we
 * use, and a validator for that same subset. The full schema (registry.ts)
 * is what an LLM drafting card scripts is given, and what a draft is checked
 * against before anything runs it.
 *
 * Supported keywords: $ref (to #/$defs/…), const, enum, type, properties,
 * required, additionalProperties: false, items, oneOf, anyOf, minimum,
 * description. Nothing else is emitted, so nothing else needs validating.
 */

export interface JsonSchema {
  $schema?: string;
  $ref?: string;
  $defs?: Record<string, JsonSchema>;
  description?: string;
  const?: unknown;
  enum?: readonly unknown[];
  type?: "string" | "number" | "integer" | "boolean" | "object" | "array";
  properties?: Record<string, JsonSchema>;
  required?: string[];
  additionalProperties?: false;
  items?: JsonSchema;
  oneOf?: JsonSchema[];
  anyOf?: JsonSchema[];
  minimum?: number;
}

// ---------------------------------------------------------------- builders

export const str: JsonSchema = { type: "string" };
export const int: JsonSchema = { type: "integer" };
export const bool: JsonSchema = { type: "boolean" };
export const lit = (v: unknown): JsonSchema => ({ const: v });
export const oneOfValues = (vs: readonly unknown[]): JsonSchema => ({ enum: vs });
export const ref = (name: string): JsonSchema => ({ $ref: `#/$defs/${name}` });
export const arr = (items: JsonSchema): JsonSchema => ({ type: "array", items });
export const anyOf = (...xs: JsonSchema[]): JsonSchema => ({ anyOf: xs });

/**
 * An object with exactly these keys. Keys ending in "?" are optional, so the
 * schema reads like the TypeScript type it mirrors.
 */
export function obj(props: Record<string, JsonSchema>, description?: string): JsonSchema {
  const properties: Record<string, JsonSchema> = {};
  const required: string[] = [];
  for (const [k, v] of Object.entries(props)) {
    const opt = k.endsWith("?");
    const name = opt ? k.slice(0, -1) : k;
    properties[name] = v;
    if (!opt) required.push(name);
  }
  return { type: "object", properties, required, additionalProperties: false, ...(description ? { description } : {}) };
}

// --------------------------------------------------------------- validator

/** Problems with `value` against `schema` (empty = valid), each with a JSON path. */
export function validate(root: JsonSchema, value: unknown): string[] {
  const errors: string[] = [];
  check(root, root, value, "$", errors);
  return errors;
}

function resolve(root: JsonSchema, s: JsonSchema): JsonSchema {
  if (!s.$ref) return s;
  const name = s.$ref.replace(/^#\/\$defs\//, "");
  const def = root.$defs?.[name];
  if (!def) throw new Error(`Unknown schema ref ${s.$ref}`);
  return resolve(root, def);
}

const typeOf = (v: unknown) => (Array.isArray(v) ? "array" : v === null ? "null" : typeof v);

function check(root: JsonSchema, s0: JsonSchema, v: unknown, path: string, out: string[]): void {
  const s = resolve(root, s0);
  if ("const" in s && v !== s.const) {
    out.push(`${path}: expected ${JSON.stringify(s.const)}`);
    return;
  }
  if (s.enum && !s.enum.includes(v)) {
    out.push(`${path}: expected one of ${s.enum.map((x) => JSON.stringify(x)).join(", ")}`);
    return;
  }
  if (s.type) {
    const t = typeOf(v);
    const ok = s.type === "integer" ? Number.isInteger(v) : t === s.type;
    if (!ok) {
      out.push(`${path}: expected ${s.type}, got ${t}`);
      return;
    }
  }
  if (s.minimum !== undefined && typeof v === "number" && v < s.minimum) out.push(`${path}: below ${s.minimum}`);
  if (s.type === "array" && s.items) (v as unknown[]).forEach((x, i) => check(root, s.items!, x, `${path}[${i}]`, out));
  if (s.type === "object") {
    // JSON semantics: a key holding `undefined` is the same as a missing key.
    const o = Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([, x]) => x !== undefined));
    for (const k of s.required ?? []) if (!(k in o)) out.push(`${path}: missing "${k}"`);
    for (const [k, x] of Object.entries(o)) {
      const p = s.properties?.[k];
      if (p) check(root, p, x, `${path}.${k}`, out);
      else if (s.additionalProperties === false) out.push(`${path}: unknown key "${k}"`);
    }
  }
  if (s.oneOf || s.anyOf) {
    const alts = (s.oneOf ?? s.anyOf)!;
    const results = alts.map((a) => {
      const e: string[] = [];
      check(root, a, v, path, e);
      return e;
    });
    const passing = results.filter((e) => !e.length).length;
    if (s.oneOf ? passing !== 1 : passing < 1) {
      if (passing > 1) out.push(`${path}: matches ${passing} alternatives, expected exactly 1`);
      // Report the closest alternative. A wrong tag (`op`, `kind`, `mod` const) means "a different
      // primitive", so it weighs more than a wrong field of the right one.
      else {
        const score = (e: string[]) => e.reduce((n, x) => n + (/: expected "[^"]*"$/.test(x) ? 10 : 1), 0);
        out.push(...results.reduce((a, b) => (score(b) < score(a) ? b : a)));
      }
    }
  }
}
