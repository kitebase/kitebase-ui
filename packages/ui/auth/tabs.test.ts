import { describe, expect, it } from 'vitest';
import { contextChange } from './tabs';
import type { UserContext } from '../api/types';

const TODAY = '2026-03-10';
const user = (more: Partial<UserContext> = {}): UserContext => ({
  id: 1, username: 'ann', email: 'ann@example.com', is_active: true, is_admin: false, ...more
});

describe('contextChange', () => {
  it('tells a date chosen, changed or reset in another tab', () => {
    expect(contextChange(user(), user({ op_date: '2026-01-31' }), TODAY)).toBe('date');
    expect(contextChange(user({ op_date: '2026-01-31' }), user({ op_date: '2026-02-28' }), TODAY)).toBe('date');
    expect(contextChange(user({ op_date: '2026-01-31' }), user(), TODAY)).toBe('date');
  });

  it('is silent when the date in use stays the same', () => {
    expect(contextChange(user(), user({ op_date: TODAY }), TODAY)).toBeNull();
    expect(contextChange(user(), user({ company_id: 2 }), TODAY)).toBeNull();
  });

  it('tells another user first, whatever the date', () => {
    expect(contextChange(user(), user({ id: 2, op_date: '2026-01-31' }), TODAY)).toBe('user');
  });
});
