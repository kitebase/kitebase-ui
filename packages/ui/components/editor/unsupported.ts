/**
 * What a markdown text holds that the rich editor has no node for: a table, an
 * image, a checklist, raw HTML. The editor would drop it on the first change,
 * so such a text is written as markdown instead.
 */
import type { MarkdownManager } from '@tiptap/markdown';

const KINDS = ['table', 'image', 'html'];

/** Whether the rich editor can hold `markdown` without losing a part of it. */
export function editable(manager: MarkdownManager, markdown: string): boolean {
  const marked = manager.instance;
  let fits = true;
  marked.walkTokens(marked.lexer(markdown), (token) => {
    if (KINDS.includes(token.type) || (token.type === 'list_item' && token.task)) fits = false;
  });
  return fits;
}
