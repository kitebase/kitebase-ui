import { describe, expect, it } from 'vitest';
import { curatedQuery, historyQuery, HISTORY_LIMIT, merge, since, wantsServer } from './suggest';

describe('since', () => {
  it('counts back whole days from today', () => {
    expect(since(730, new Date(2026, 11, 7))).toBe('2024-12-07');
    expect(since(1, new Date(2026, 0, 1))).toBe('2025-12-31');
  });
});

describe('historyQuery', () => {
  it('groups and counts the values, most frequent first, never empty ones', () => {
    const q = historyQuery('Job', 'size', {});
    expect(q.select).toEqual(['size', 'count(size) as n']);
    expect(q.group_by).toEqual(['size']);
    expect(q.order_by).toEqual([{ column: 'count(size)', direction: 'desc' }]);
    expect(q.limit).toBe(HISTORY_LIMIT);
    expect((q.filters as { conditions: unknown[] }).conditions).toEqual([
      { size: ['isnotnull', null] },
      { size: ['ne', ''] },
    ]);
  });

  it('counts over the window of its date, and contains the text when given', () => {
    const q = historyQuery('Job', 'size', { date: 'quoted_on', days: 730 }, '29,7',
                           new Date(2026, 11, 7));
    const conditions = (q.filters as { conditions: unknown[] }).conditions;
    expect(conditions).toContainEqual({ quoted_on: ['ge', '2024-12-07'] });
    expect(conditions).toContainEqual({ size: ['ilike', '%29,7%'] });
  });

  it('has no window without the days', () => {
    const q = historyQuery('Job', 'size', { date: 'quoted_on' });
    expect((q.filters as { conditions: unknown[] }).conditions).toHaveLength(2);
  });
});

describe('curatedQuery', () => {
  it('reads the label of the rows in the order of the key', () => {
    expect(curatedQuery({ model: 'Sheet', field: 'name', order: 'id' })).toEqual({
      table: 'Sheet', select: ['name'], order_by: ['id'], limit: HISTORY_LIMIT });
  });
});

describe('merge', () => {
  const curated = ['21 X 29,7', '14,8 X 21'];
  const history = ['21 X 29,7', '21 X 28', '29,7 X 21 ALBUM', '24 X 30'];

  it('puts the curated values first, then the history, each once', () => {
    expect(merge(curated, history, '')).toEqual(
      ['21 X 29,7', '14,8 X 21', '21 X 28', '29,7 X 21 ALBUM', '24 X 30']);
  });

  it('keeps those containing the text, whatever the case', () => {
    expect(merge(curated, history, '29,7')).toEqual(['21 X 29,7', '29,7 X 21 ALBUM']);
    expect(merge([], ['29,7 X 21 Album'], 'album')).toEqual(['29,7 X 21 Album']);
  });

  it('stops at the number shown', () => {
    expect(merge([], ['a1', 'a2', 'a3'], 'a', 2)).toEqual(['a1', 'a2']);
  });
});

describe('wantsServer', () => {
  const full = { curated: [], history: Array.from({ length: HISTORY_LIMIT }, (_, i) => `V${i}`), full: true };

  it('asks only a full history that leaves almost nothing', () => {
    expect(wantsServer(full, 'RARO')).toBe(true);
    expect(wantsServer(full, 'V1')).toBe(false);
    expect(wantsServer(full, '')).toBe(false);
    expect(wantsServer({ ...full, full: false }, 'RARO')).toBe(false);
  });
});
