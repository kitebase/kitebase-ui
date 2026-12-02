/**
 * dataview.presets.ts: the prepared filters of a view (`presets`).
 *
 * A preset is a name and the conditions it adds to the query. With parameters
 * the server sends the form that asks for them (`form`, first values in
 * `values`); here the typed values go into the conditions in place of their
 * `$name`. A parameter left empty takes out the condition that uses it, as an
 * incomplete rule stays out of the query: "of a member, this month" with no
 * member is every loan of the month.
 *
 * Pure functions: no Svelte state. The preset in force is a group of its own
 * beside the domain and the rules (mergeDomain), so it adds to them and
 * removing it leaves them untouched.
 */
import type { FormDescriptor, FormField } from './dataform.types';

export interface Preset {
  id: string;
  label?: string;
  where: unknown[];
  /** The form of the parameters, built by the server from `params`. */
  form?: FormDescriptor;
  /** The parameters' first values, `$` tokens still to resolve. */
  values?: Record<string, unknown>;
}

/** The preset in force: which one, and the values it was given. */
export interface ActivePreset {
  id: string;
  values?: Record<string, unknown>;
  /** The names of the records chosen in a lookup, read when the form closed. */
  labels?: Record<string, string>;
}

function isEmpty(v: unknown): boolean {
  return v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);
}

const MISSING = Symbol('missing');

/**
 * One value with its `$name` replaced. MISSING when it names a parameter left
 * empty, so the condition holding it goes. Another `$` string is a session
 * token, resolved by `resolve`.
 */
function substitute(
  v: unknown, values: Record<string, unknown>, params: Set<string>,
  resolve: (v: unknown) => unknown,
): unknown {
  if (typeof v === 'string' && v.startsWith('$')) {
    const name = v.slice(1);
    if (params.has(name)) return isEmpty(values[name]) ? MISSING : values[name];
    return resolve(v);
  }
  if (Array.isArray(v)) {
    const out = v.map(x => substitute(x, values, params, resolve));
    return out.includes(MISSING) ? MISSING : out;
  }
  return v;
}

/**
 * A list of conditions with the parameters in: a condition is `{field: value}`
 * or an `{op, conditions}` group, which keeps what is left of its branches.
 */
function fill(
  conditions: unknown[], values: Record<string, unknown>, params: Set<string>,
  resolve: (v: unknown) => unknown,
): unknown[] {
  const out: unknown[] = [];
  for (const c of conditions) {
    if (!c || typeof c !== 'object' || Array.isArray(c)) {
      out.push(c);
      continue;
    }
    const o = c as Record<string, unknown>;
    if (Array.isArray(o.conditions)) {
      const inner = fill(o.conditions, values, params, resolve);
      if (inner.length > 0) out.push({ ...o, conditions: inner });
      continue;
    }
    const entries = Object.entries(o).map(([k, v]) => [k, substitute(v, values, params, resolve)]);
    if (entries.some(([, v]) => v === MISSING)) continue;
    out.push(Object.fromEntries(entries));
  }
  return out;
}

/** The names of a preset's parameters: the fields of its form. */
export function presetParams(preset: Preset): Set<string> {
  return new Set(formFields(preset).map(f => f.name));
}

export function formFields(preset: Preset): FormField[] {
  const out: FormField[] = [];
  const walk = (nodes: unknown) => {
    if (!Array.isArray(nodes)) return;
    for (const n of nodes) {
      if (!n || typeof n !== 'object') continue;
      const node = n as Record<string, unknown>;
      if (typeof node.name === 'string') out.push(node as unknown as FormField);
      walk(node.fields);
      walk(node.layout);
      walk(node.columns);
    }
  };
  walk(preset.form?.layout);
  return out;
}

/**
 * The conditions a preset adds with these values, ready for mergeDomain;
 * undefined when nothing is left of them.
 */
export function presetConditions(
  preset: Preset, values: Record<string, unknown> = {},
  resolve: (v: unknown) => unknown = v => v,
): unknown[] | undefined {
  const out = fill(preset.where ?? [], values, presetParams(preset), resolve);
  return out.length > 0 ? out : undefined;
}

/** The first values of a preset's form, tokens resolved. */
export function presetDefaults(
  preset: Preset, resolve: (v: unknown) => unknown = v => v,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(preset.values ?? {}).map(([k, v]) => [k, resolve(v)]));
}

/**
 * What the chip says besides the name: the values typed, a choice by its
 * label. A lookup's key is not a name and stays out, unless the form gave
 * its label (`labels`).
 */
export function presetSummary(
  preset: Preset, values: Record<string, unknown> = {},
  labels: Record<string, string> = {},
): string {
  const parts: string[] = [];
  for (const f of formFields(preset)) {
    const v = values[f.name];
    if (isEmpty(v)) continue;
    if (labels[f.name]) parts.push(labels[f.name]);
    else if (f.choices) {
      const c = f.choices.find(ch => ch.value === v);
      if (c) parts.push(c.label);
    } else if (!f.foreign_key) parts.push(String(v));
  }
  return parts.join(', ');
}
