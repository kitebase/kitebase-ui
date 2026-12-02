import { describe, it, expect } from 'vitest';
import { presetConditions, presetDefaults, presetSummary, type Preset } from './dataview.presets';
import { mergeDomain } from './dataview.query';

const member: Preset = {
  id: 'member',
  label: 'Of a member',
  where: [{ library_user_id: '$member' }, { borrowed_at: ['period', '$period'] }],
  form: {
    type: 'form',
    layout: [{ type: 'section', id: 'params', fields: [
      { name: 'member', label: 'Member', foreign_key: { target: 'LibraryUser', field: 'id' } },
      { name: 'period', choices: [{ value: 'this_month', label: 'This month' }] },
    ] }],
  } as never,
  values: { period: 'this_month' },
};

describe('presetConditions', () => {
  it('puts the values in place of their $name', () => {
    expect(presetConditions(member, { member: 7, period: 'this_month' })).toEqual([
      { library_user_id: 7 }, { borrowed_at: ['period', 'this_month'] },
    ]);
  });

  it('takes out the condition of a parameter left empty', () => {
    expect(presetConditions(member, { member: null, period: 'last_week' })).toEqual([
      { borrowed_at: ['period', 'last_week'] },
    ]);
    expect(presetConditions(member, {})).toBeUndefined();
  });

  it('keeps a preset without parameters as it is, tokens resolved', () => {
    const mine: Preset = { id: 'mine', where: [{ user_id: '$user_id' }, { returned_at: ['isnull'] }] };
    expect(presetConditions(mine, {}, v => (v === '$user_id' ? 3 : v))).toEqual([
      { user_id: 3 }, { returned_at: ['isnull'] },
    ]);
  });

  it('keeps what is left of an or group', () => {
    const p: Preset = { ...member, where: [{ op: 'or', conditions: [{ library_user_id: '$member' }, { returned_at: ['isnull'] }] }] };
    expect(presetConditions(p, {})).toEqual([{ op: 'or', conditions: [{ returned_at: ['isnull'] }] }]);
  });

  it('is a group of its own beside domain and rules', () => {
    const filters = mergeDomain({ model: 'Loan', domain: [{ a: 1 }] }, {}, [{ b: 2 }], undefined, 'id',
                                undefined, [{ c: 3 }]);
    expect(filters).toEqual({ conditions: [[{ a: 1 }], [{ c: 3 }], [{ b: 2 }]] });
  });
});

describe('presetDefaults and presetSummary', () => {
  it('resolves the first values and names the choices', () => {
    expect(presetDefaults(member)).toEqual({ period: 'this_month' });
    expect(presetSummary(member, { member: 7, period: 'this_month' })).toBe('This month');
    expect(presetSummary(member, { member: 7, period: 'this_month' }, { member: 'Ada Rossi' }))
      .toBe('Ada Rossi, This month');
  });
});
