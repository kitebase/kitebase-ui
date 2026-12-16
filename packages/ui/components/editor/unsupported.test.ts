/**
 * A text the rich editor would lose a part of is recognised, and what it is
 * let edit comes back whole.
 */
import { describe, expect, it } from 'vitest';
import { resolveExtensions } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { MarkdownManager } from '@tiptap/markdown';
import { editable } from './unsupported';

const manager = new MarkdownManager({ extensions: resolveExtensions([StarterKit]) });

describe('what the rich editor can hold', () => {
  it.each([
    'Words\n\n| A | B |\n|---|---|\n| 1 | 2 |',
    'See ![a desk](desk.jpg) here',
    '> - ![a desk](desk.jpg)',
    '- [ ] to do\n- [x] done',
    'a <b>word</b>',
    '<div>\nwords\n</div>',
  ])('refuses %j', (md) => expect(editable(manager, md)).toBe(false));

  it.each([
    '',
    '# Title\n\nA **bold** [link](https://example.com), `a | b` and 1 < 2.',
    '- one\n- two\n\n```\n| not | a table |\n```',
    'Dear [[partner.name]],',
  ])('takes %j', (md) => {
    expect(editable(manager, md)).toBe(true);
    expect(manager.parse(md)).toBeTruthy();
  });
});
