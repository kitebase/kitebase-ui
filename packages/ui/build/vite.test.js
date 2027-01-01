import { describe, expect, it } from 'vitest';
import { cacheDirOf } from './vite.js';

describe('the cache of the dev server', () => {
  it('is one per application, also when two have the same name', () => {
    const commons = cacheDirOf('/work/commons/demo');
    expect(commons).toMatch(/^node_modules\/\.vite\/demo-[0-9a-f]{8}$/);
    expect(cacheDirOf('/work/commons/demo')).toBe(commons);
    expect(cacheDirOf('/work/erp/demo')).not.toBe(commons);
  });
});
