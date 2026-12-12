import { describe, it, expect } from 'vitest';
import { holds, isShown, hiddenFields, type ConditionContext } from './conditions';
import type { LayoutNode } from './dataform.types';

const edit = (record: Record<string, unknown>): ConditionContext => ({ record, mode: 'edit' });

describe('conditions', () => {
  it('compare a value of the draft', () => {
    expect(holds({ field: 'payment', value: 'BT' }, edit({ payment: 'BT' }))).toBe(true);
    expect(holds({ field: 'payment', value: 'BT' }, edit({ payment: 'CASH' }))).toBe(false);
    expect(holds({ field: 'required', value: true }, edit({}))).toBe(false);
  });

  it('take one of a list of values, an empty one included', () => {
    const c = { field: 'kind', value: ['a', null] };
    expect(holds(c, edit({ kind: 'a' }))).toBe(true);
    expect(holds(c, edit({}))).toBe(true);
    expect(holds(c, edit({ kind: 'b' }))).toBe(false);
  });

  it('read the mode of the form', () => {
    expect(holds({ mode: 'edit' }, edit({}))).toBe(true);
    expect(holds({ mode: 'edit' }, { record: {}, mode: 'insert' })).toBe(false);
  });

  it('hold all together, and none declared holds nothing', () => {
    const both = [{ field: 'a', value: 1 }, { mode: 'insert' as const }];
    expect(holds(both, { record: { a: 1 }, mode: 'insert' })).toBe(true);
    expect(holds(both, { record: { a: 1 }, mode: 'edit' })).toBe(false);
    expect(holds(undefined, edit({}))).toBe(false);
    expect(holds([], edit({}))).toBe(false);
  });

  it('leave a node without visible_if shown', () => {
    expect(isShown({ name: 'x' }, edit({}))).toBe(true);
    expect(isShown({ type: 'button', visible_if: { field: 'p', value: 'BT' } }, edit({}))).toBe(false);
  });
});

describe('hidden fields', () => {
  const layout = [
    { name: 'payment' },
    { name: 'iban', visible_if: { field: 'payment', value: 'BT' } },
    {
      type: 'section',
      visible_if: { field: 'payment', value: 'BT' },
      columns: [{ id: 'c', fields: [{ name: 'bank' }] }],
    },
    {
      type: 'tabs',
      pages: [{ id: 'p', label: 'P', visible_if: { mode: 'insert' }, layout: [{ name: 'first' }] }],
    },
  ] as unknown as LayoutNode[];

  it('are those hidden by themselves or by a node they sit in', () => {
    expect(hiddenFields(layout, edit({ payment: 'CASH' }))).toEqual(new Set(['iban', 'bank', 'first']));
    expect(hiddenFields(layout, { record: { payment: 'BT' }, mode: 'insert' })).toEqual(new Set());
  });
});
