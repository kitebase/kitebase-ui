/**
 * What the rich editor can hold, and how to know that a text is not in it.
 *
 * A markdown text goes into the editor's document and comes back written its own
 * way: what the document has no node for is dropped on the first change. So a text
 * is edited there only if it reads the same once written back (`holds`); any other
 * is written as markdown.
 */
import Image from '@tiptap/extension-image';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { TableKit } from '@tiptap/extension-table';
import type { MarkdownManager } from '@tiptap/markdown';
import StarterKit from '@tiptap/starter-kit';

const escaped = (text: string, special: RegExp) => text.replace(special, '\\$&');

/** An image as markdown, whatever its address, its text and its caption hold. */
export function imageMarkdown(src: string, alt = '', title = ''): string {
  const address = /[\s()<>]/.test(src) ? `<${src.replace(/[<>]/g, encodeURIComponent)}>` : src;
  const caption = title ? ` "${escaped(title, /["\\]/g)}"` : '';
  return `![${escaped(alt, /[[\]\\]/g)}](${address}${caption})`;
}

/** `address` gives the URL an image is shown from; its `src` stays the one written. */
export function extensions(address: (src: string) => string = (src) => src) {
  return [
    StarterKit.configure({ underline: false, link: { openOnClick: false } }),
    TableKit.configure({ table: { resizable: false } }),
    TaskList,
    TaskItem.configure({ nested: true }),
    Image.extend({
      renderHTML({ node }) {
        const { src, alt, title } = node.attrs;
        return ['img', { src: address(src ?? ''), 'data-src': src, alt, title }];
      },
      parseHTML() {
        return [{
          tag: 'img[src]',
          getAttrs: (el) => ({ src: el.getAttribute('data-src') ?? el.getAttribute('src') })
        }];
      },
      renderMarkdown: ({ attrs }) =>
        imageMarkdown(attrs?.src ?? '', attrs?.alt ?? '', attrs?.title ?? '')
    }).configure({ inline: true })
  ];
}

/** The text as HTML, without the differences nobody reads. */
function rendered(manager: MarkdownManager, markdown: string): string {
  const marked = manager.instance;
  // Its own rules alone: the extensions of the editor add some that only parse
  return (marked.parse(markdown, marked.getDefaults()) as string)
    .replace(/(<li>(?:<input[^>]*>)?)\s*<p>([\s\S]*?)<\/p>\s*/g, '$1$2')   // an airy list is a list
    .replace(/\s+/g, ' ').trim();
}

/** Whether the rich editor gives `markdown` back with everything it says. */
export function holds(manager: MarkdownManager, markdown: string): boolean {
  if (!markdown.trim()) return true;
  try {
    return rendered(manager, markdown)
      === rendered(manager, manager.serialize(manager.parse(markdown)));
  } catch {
    return false;
  }
}
