import { beforeEach, describe, expect, it, vi } from 'vitest';

const confirm = vi.hoisted(() => vi.fn());
vi.mock('../components/msgbox.svelte', () => ({ msgbox: { confirm } }));
vi.mock('../i18n', () => ({ _: (key: string) => key }));

import { hasUnsaved, holdUnsaved, mayLeave } from './unsaved';

beforeEach(() => confirm.mockReset());

describe('unsaved changes', () => {
  it('are found from any frame around the form, and only from those', () => {
    const off = holdUnsaved(['outer', 'inner'], () => true);
    expect(hasUnsaved(['outer'])).toBe(true);
    expect(hasUnsaved(['inner'])).toBe(true);
    expect(hasUnsaved(['other'])).toBe(false);
    off();
    expect(hasUnsaved(['outer'])).toBe(false);
  });

  it('are asked about only when there are any', async () => {
    let dirty = false;
    const off = holdUnsaved(['f'], () => dirty);
    expect(await mayLeave(['f'])).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
    dirty = true;
    confirm.mockResolvedValue(false);
    expect(await mayLeave(['f'])).toBe(false);
    confirm.mockResolvedValue(true);
    expect(await mayLeave(['f'])).toBe(true);
    off();
  });

  it('are asked about once at a time', async () => {
    const off = holdUnsaved(['f'], () => true);
    let answer!: (v: boolean) => void;
    confirm.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const first = mayLeave(['f']);
    expect(await mayLeave(['f'])).toBe(false);
    answer(true);
    expect(await first).toBe(true);
    expect(confirm).toHaveBeenCalledTimes(1);
    off();
  });
});
