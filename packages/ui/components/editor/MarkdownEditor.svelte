<script lang="ts">
  /**
   * A markdown field written as rich text: the toolbar formats, the source
   * button shows the markdown itself, and the value is always markdown. A text
   * the rich editor would lose a part of (extensions.ts) is written as markdown only.
   * With `placeholders` it offers the fields of a template, inserted as `[[name]]`.
   *
   * With `findPictures` it offers pictures to put in the text: it answers with the ones
   * that match some words, each with the `src` the markdown names it by and the `url` it
   * is shown from. `pictures` are the ones the text has already.
   *
   * The same props as a form widget, so the type registry can use it for a
   * `Markdown` column.
   */
  import { onDestroy, onMount, untrack } from 'svelte';
  import { Editor } from '@tiptap/core';
  import { Markdown } from '@tiptap/markdown';
  import { Bold, Braces, FileCode, Heading2 as Heading, Image as ImageIcon, Italic,
           Link as LinkIcon, List, ListChecks, ListOrdered, Table as TableIcon } from '@lucide/svelte';
  import { _ } from '../../i18n';
  import { Placeholders } from './placeholder';
  import { extensions, holds, imageMarkdown } from './extensions';

  interface Placeholder {
    name: string;
    label?: string;
  }

  interface Picture {
    src: string;
    url: string;
    thumb?: string;
    label?: string;
  }

  interface Props {
    value: unknown;
    onchange: (v: string | null) => void;
    onblur?: () => void;
    readonly?: boolean;
    field?: { name?: string; label?: string; error?: unknown };
    placeholders?: Placeholder[];
    pictures?: Picture[];
    findPictures?: (words: string) => Promise<Picture[]>;
  }

  let { value, onchange, onblur, readonly = false, field, placeholders = [],
        pictures = [], findPictures }: Props = $props();

  let element: HTMLDivElement;
  let editor: Editor | undefined = $state();
  // Bumped on every transaction: what the toolbar reads to show the active marks
  let revision = $state(0);
  let source = $state(false);
  let sourceText = $state('');
  // Whether the rich editor can hold the text: if not, the source is all there is
  let rich = $state(true);
  let linkOpen = $state(false);
  let linkHref = $state('');
  let pickerOpen = $state(false);
  let picturesOpen = $state(false);
  let found = $state<Picture[] | null>(null);
  let words = $state('');
  let sourceElement = $state<HTMLTextAreaElement>();
  // The URL of each picture, by the address the markdown has
  const urls = new Map<string, string>();
  // The markdown last sent out, so a value coming back is not set again
  let emitted: string | null = null;

  const text = (v: unknown) => (typeof v === 'string' ? v : '');

  // Never tracked: the parent's handler reads and writes its own state, which
  // must not become a dependency of the effect that happened to cause the change
  function emit(markdown: string) {
    emitted = markdown;
    untrack(() => onchange(markdown === '' ? null : markdown));
  }

  onMount(() => {
    for (const p of pictures) urls.set(p.src, p.url);
    editor = new Editor({
      element,
      editable: !readonly,
      extensions: [
        ...extensions((src) => urls.get(src) ?? src),
        Markdown,
        Placeholders
      ],
      content: text(value),
      contentType: 'markdown',
      onTransaction: () => revision++,
      onUpdate: ({ editor }) => emit(editor.getMarkdown()),
      onBlur: () => onblur?.()
    });
    emitted = text(value);
    open(emitted);
  });

  onDestroy(() => editor?.destroy());

  // A value from outside (another record loaded) replaces the content
  $effect(() => {
    const incoming = text(value);
    if (!editor || incoming === (emitted ?? '')) return;
    emitted = incoming;
    untrack(() => open(incoming));
  });

  // No update event: becoming read-only does not change the value
  $effect(() => editor?.setEditable(!readonly, false));

  const active = (name: string, attrs?: Record<string, unknown>) =>
    revision >= 0 && !!editor?.isActive(name, attrs);

  function run(command: (chain: ReturnType<Editor['chain']>) => ReturnType<Editor['chain']>) {
    if (editor) command(editor.chain().focus()).run();
  }

  const fits = (markdown: string) => !editor?.markdown || holds(editor.markdown, markdown);

  // Show a text: as it is in the source, formatted otherwise
  function open(markdown: string) {
    rich = fits(markdown);
    if (!rich) source = true;
    if (source) sourceText = markdown;
    else editor?.commands.setContent(markdown, { contentType: 'markdown', emitUpdate: false });
  }

  // Neither way changes the text: the editor writes markdown its own way, and
  // only once something is typed in it
  function toggleSource() {
    if (!editor) return;
    source = !source;
    open(emitted ?? '');
  }

  function openLink() {
    linkHref = (editor?.getAttributes('link').href as string | undefined) ?? '';
    linkOpen = !linkOpen;
  }

  function applyLink() {
    run((c) => (linkHref.trim()
      ? c.extendMarkRange('link').setLink({ href: linkHref.trim() })
      : c.extendMarkRange('link').unsetLink()));
    linkOpen = false;
  }

  /** Put a text where the cursor is in the source. */
  function insertSource(markdown: string) {
    sourceElement?.setRangeText(markdown, sourceElement.selectionStart, sourceElement.selectionEnd, 'end');
    sourceText = sourceElement?.value ?? sourceText + markdown;
    emit(sourceText);
    sourceElement?.focus();
  }

  async function lookForPictures() {
    found = (await findPictures?.(words.trim())) ?? [];
  }

  function togglePictures() {
    picturesOpen = !picturesOpen;
    if (picturesOpen) lookForPictures();
  }

  function insertPicture(picture: Picture) {
    urls.set(picture.src, picture.url);
    const alt = picture.label ?? '';
    if (source) insertSource(imageMarkdown(picture.src, alt));
    else run((c) => c.setImage({ src: picture.src, alt }));
    picturesOpen = false;
  }

  // The image the cursor is on: what it shows to who does not see it, and its caption
  const image = $derived(active('image') ? editor!.getAttributes('image') : null);

  function describe(changes: { alt?: string; title?: string }) {
    editor?.commands.updateAttributes('image', changes);
  }

  function insert(name: string) {
    if (source) {
      insertSource(`[[${name}]]`);
    } else {
      run((c) => c.insertPlaceholder(name));
    }
    pickerOpen = false;
  }
</script>

<div class="kb-md" class:kb-md-error={!!field?.error} class:kb-md-readonly={readonly}>
  {#if !readonly}
    <div class="kb-md-toolbar" role="toolbar" aria-label={field?.label ?? field?.name}>
      <button type="button" title={_('Bold')} disabled={source} class:on={active('bold')}
              onclick={() => run((c) => c.toggleBold())}><Bold size={16} /></button>
      <button type="button" title={_('Italic')} disabled={source} class:on={active('italic')}
              onclick={() => run((c) => c.toggleItalic())}><Italic size={16} /></button>
      <button type="button" title={_('Heading')} disabled={source} class:on={active('heading', { level: 2 })}
              onclick={() => run((c) => c.toggleHeading({ level: 2 }))}><Heading size={16} /></button>
      <button type="button" title={_('List')} disabled={source} class:on={active('bulletList')}
              onclick={() => run((c) => c.toggleBulletList())}><List size={16} /></button>
      <button type="button" title={_('Numbered list')} disabled={source} class:on={active('orderedList')}
              onclick={() => run((c) => c.toggleOrderedList())}><ListOrdered size={16} /></button>
      <button type="button" title={_('Link')} disabled={source} class:on={active('link')}
              onclick={openLink}><LinkIcon size={16} /></button>
      <button type="button" title={_('Checklist')} disabled={source} class:on={active('taskList')}
              onclick={() => run((c) => c.toggleTaskList())}><ListChecks size={16} /></button>
      <button type="button" title={_('Table')} disabled={source || active('table')} class:on={active('table')}
              onclick={() => run((c) => c.insertTable({ rows: 3, cols: 2, withHeaderRow: true }))}><TableIcon size={16} /></button>
      {#if findPictures}
        <button type="button" title={_('Picture')} class:on={picturesOpen}
                onclick={togglePictures}><ImageIcon size={16} /></button>
      {/if}
      {#if placeholders.length}
        <button type="button" title={_('Insert field')} class:on={pickerOpen}
                onclick={() => (pickerOpen = !pickerOpen)}><Braces size={16} /></button>
      {/if}
      <span class="kb-md-spacer"></span>
      <button type="button" class="kb-md-mode" title={_('Markdown source')} class:on={source}
              aria-pressed={source} onclick={toggleSource}>
        <FileCode size={16} /> Markdown
      </button>
    </div>
    {#if source && !rich}
      <p class="kb-md-said">{_('The formatted view would lose a part of this text: it is written as markdown')}</p>
    {/if}
    {#if !source && active('table')}
      <div class="kb-md-bar kb-md-table">
        <button type="button" onclick={() => run((c) => c.addRowAfter())}>{_('Add row')}</button>
        <button type="button" onclick={() => run((c) => c.addColumnAfter())}>{_('Add column')}</button>
        <button type="button" onclick={() => run((c) => c.deleteRow())}>{_('Delete row')}</button>
        <button type="button" onclick={() => run((c) => c.deleteColumn())}>{_('Delete column')}</button>
        <button type="button" onclick={() => run((c) => c.deleteTable())}>{_('Delete table')}</button>
      </div>
    {/if}
    {#if !source && image}
      <div class="kb-md-bar">
        <input class="input" placeholder={_('What it shows')} aria-label={_('What it shows')}
               value={image.alt ?? ''} oninput={(e) => describe({ alt: e.currentTarget.value })} />
        <input class="input" placeholder={_('Caption')} aria-label={_('Caption')}
               value={image.title ?? ''} oninput={(e) => describe({ title: e.currentTarget.value })} />
      </div>
    {/if}
    {#if picturesOpen}
      <form class="kb-md-bar" onsubmit={(e) => { e.preventDefault(); lookForPictures(); }}>
        <input class="input" placeholder={_('Search...')} aria-label={_('Search...')} bind:value={words} />
        {#each found ?? [] as p (p.src)}
          <button type="button" class="kb-md-picture" title={p.label} onclick={() => insertPicture(p)}>
            <img src={p.thumb ?? p.url} alt={p.label ?? p.src} loading="lazy" />
          </button>
        {:else}
          {#if found}<span class="kb-md-none">{_('No picture')}</span>{/if}
        {/each}
      </form>
    {/if}
    {#if linkOpen}
      <form class="kb-md-bar" onsubmit={(e) => { e.preventDefault(); applyLink(); }}>
        <input class="input" placeholder="https://..." bind:value={linkHref} />
        <button type="submit" class="kb-md-ok">OK</button>
      </form>
    {/if}
    {#if pickerOpen}
      <div class="kb-md-bar kb-md-fields">
        {#each placeholders as p (p.name)}
          <button type="button" class="kb-placeholder" onclick={() => insert(p.name)}>
            {p.label ?? p.name}
          </button>
        {/each}
      </div>
    {/if}
  {/if}

  <div class="kb-md-body" class:hidden={source} bind:this={element}></div>
  {#if source}
    <textarea class="kb-md-source" bind:this={sourceElement} bind:value={sourceText} oninput={() => emit(sourceText)}
              onblur={() => onblur?.()} {readonly}></textarea>
  {/if}
</div>

<style>
  .kb-md {
    border: 1px solid var(--kb-border-input);
    border-radius: 0.375rem;
    background: var(--kb-surface);
    color: var(--kb-text);
  }
  .kb-md-error { border-color: var(--kb-danger); }
  .kb-md-toolbar {
    display: flex;
    gap: 0.125rem;
    padding: 0.25rem;
    border-bottom: 1px solid var(--kb-border);
  }
  .kb-md-toolbar button {
    display: inline-flex;
    padding: 0.3rem;
    border-radius: 0.25rem;
    color: var(--kb-text-subtle);
  }
  .kb-md-toolbar button:hover:not(:disabled) { background: var(--kb-surface-hover); }
  .kb-md-toolbar button.on { background: var(--kb-accent-subtle); color: var(--kb-accent); }
  .kb-md-toolbar button:disabled { opacity: 0.35; }
  .kb-md-spacer { flex: 1; }
  .kb-md-toolbar .kb-md-mode { align-items: center; gap: 0.3rem; font-size: 0.8rem; }
  .kb-md-said {
    padding: 0.375rem 0.75rem;
    border-bottom: 1px solid var(--kb-border);
    color: var(--kb-text-subtle);
    font-size: 0.8rem;
  }
  .kb-md-bar {
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem;
    padding: 0.375rem;
    border-bottom: 1px solid var(--kb-border);
  }
  .kb-md-table button {
    padding: 0.15rem 0.5rem;
    border: 1px solid var(--kb-border-input);
    border-radius: 0.25rem;
    color: var(--kb-text-muted);
    font-size: 0.8rem;
  }
  .kb-md-table button:hover { background: var(--kb-surface-hover); }
  .kb-md-picture { border: 1px solid var(--kb-border); border-radius: 0.25rem; overflow: hidden; }
  .kb-md-picture:hover { border-color: var(--kb-accent); }
  .kb-md-picture img { width: 5rem; height: 5rem; object-fit: cover; }
  .kb-md-none { align-self: center; color: var(--kb-text-subtle); font-size: 0.85rem; }
  .kb-md-bar .input { flex: 1 1 14rem; width: auto; }
  .kb-md-ok {
    padding: 0 0.75rem;
    border-radius: 0.25rem;
    background: var(--kb-accent);
    color: var(--kb-surface);
  }
  .kb-md-body :global(.ProseMirror) {
    min-height: 8rem;
    padding: 0.5rem 0.75rem;
    outline: none;
  }
  .kb-md-body :global(.ProseMirror p) { margin: 0.4em 0; }
  .kb-md-body :global(.ProseMirror h2) { font-size: 1.2em; font-weight: 600; margin: 0.6em 0 0.3em; }
  .kb-md-body :global(.ProseMirror ul) { list-style: disc; padding-left: 1.5em; }
  .kb-md-body :global(.ProseMirror ol) { list-style: decimal; padding-left: 1.5em; }
  .kb-md-body :global(.ProseMirror a) { color: var(--kb-accent); text-decoration: underline; }
  .kb-md-body :global(.ProseMirror :is(th, td)) { border: 1px solid var(--kb-border); padding: 0.25rem 0.5rem; vertical-align: top; min-width: 3rem; }
  .kb-md-body :global(.ProseMirror th) { background: var(--kb-surface-hover); text-align: left; }
  .kb-md-body :global(.ProseMirror :is(th, td) p) { margin: 0; }
  .kb-md-body :global(.ProseMirror .selectedCell) { background: var(--kb-accent-subtle); }
  .kb-md-body :global(.ProseMirror table) { margin: 0.6em 0; }
  .kb-md-body :global(.ProseMirror ul[data-type='taskList']) { list-style: none; padding-left: 0.25em; }
  .kb-md-body :global(.ProseMirror ul[data-type='taskList'] li) { display: flex; gap: 0.5em; }
  .kb-md-body :global(.ProseMirror ul[data-type='taskList'] li > div) { flex: 1; }
  .kb-md-body :global(.ProseMirror img) { display: inline-block; max-width: 100%; max-height: 24rem; }
  .kb-md-body :global(.ProseMirror img.ProseMirror-selectednode) { outline: 2px solid var(--kb-accent); }
  .kb-md-source {
    display: block;
    width: 100%;
    min-height: 8rem;
    field-sizing: content;
    padding: 0.5rem 0.75rem;
    border: 0;
    background: transparent;
    font-family: ui-monospace, monospace;
    font-size: 0.85em;
    resize: vertical;
    outline: none;
  }
  .kb-md :global(.kb-placeholder) {
    padding: 0 0.1em;
    border-radius: 0.25rem;
    background: var(--kb-accent-subtle);
    color: var(--kb-accent);
    font-size: 0.95em;
  }
  .hidden { display: none; }
</style>
