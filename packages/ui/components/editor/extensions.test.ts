/**
 * What the rich editor is let edit comes back with everything it said, and a text
 * it would lose a part of is recognised, whatever the part.
 */
import { describe, expect, it } from 'vitest';
import { resolveExtensions } from '@tiptap/core';
import { MarkdownManager } from '@tiptap/markdown';
import { extensions, holds, imageMarkdown } from './extensions';

const manager = new MarkdownManager({ extensions: resolveExtensions(extensions()) });
const roundtrip = (md: string) => manager.serialize(manager.parse(md));

describe('what the rich editor holds', () => {
  it.each([
    '',
    '# Title\n\nA **bold** [link](https://example.com), `a | b` and 1 < 2.',
    'Words\n\n| A | B |\n|:--|--:|\n| **1** `a\\|b` | [x](https://example.com) |\n| | ![i](a.jpg) |\n\nEnd',
    'See ![a desk](desk.jpg "Ours, in 1931") here',
    '- [ ] to do\n- [x] done\n  - [ ] inside',
    '- one\n\n- two',
    '* one\n* two\n\n***',
    'A [reference][r].\n\n[r]: https://example.com "t"',
    '```py\nx = 1\n\ny = 2\n```',
    'Dear [[partner_id.name]],',
  ])('takes %j', (md) => expect(holds(manager, md)).toBe(true));

  it.each([
    'a <b>word</b>',
    '<div>\nwords\n</div>',
    '| A |\n|---|\n| one<br>two |',
    '[![a desk](desk.jpg)](https://example.com)',
    '\\# not a title',
    'a &copy; b',
  ])('refuses %j', (md) => expect(holds(manager, md)).toBe(false));
});

describe('an image', () => {
  it.each([
    ['desk.jpg', 'a desk', '', '![a desk](desk.jpg)'],
    ['../11/my desk (2).jpg', 'a [big] desk', 'The "old" one',
      '![a \\[big\\] desk](<../11/my desk (2).jpg> "The \\"old\\" one")'],
  ])('goes and comes back: %s', (src, alt, title, md) => {
    expect(imageMarkdown(src, alt, title)).toBe(md);
    expect(roundtrip(md)).toBe(md);
    expect(holds(manager, md)).toBe(true);
  });
});
