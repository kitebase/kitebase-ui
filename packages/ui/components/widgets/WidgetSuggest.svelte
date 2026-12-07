<script lang="ts">
  /**
   * Free text with suggestions (`suggest:` on the column, suggest.ts): what is
   * typed is the value; picking a suggestion copies it into the field. The
   * suggestions are read when the field is entered and filtered while typing.
   */
  import { untrack } from 'svelte';
  import { Combobox } from 'bits-ui';
  import type { FormField } from '../dataform.types';
  import { syncStringState, dispatchEnter, popupKeys } from './widget.svelte';
  import { merge, wantsServer, type Loaded, type SuggestSpec } from './suggest';
  import { load, searchHistory } from './suggestSource';

  interface Props {
    value: unknown;
    onchange: (v: string | null) => void;
    onblur?: () => void;
    readonly?: boolean;
    field: FormField;
    /** The table of the form, where the history is read. */
    model?: string;
  }

  let { value, onchange, onblur, readonly = false, field, model }: Props = $props();

  const text = syncStringState(() => value);
  const spec = $derived((field.suggest ?? {}) as SuggestSpec);

  let open = $state(false);
  let loaded = $state<Loaded | null>(null);
  let searched = $state<string[]>([]);
  let loading: Promise<void> | null = null;

  function enter() {
    if (loaded || loading) return;
    const m = model ?? '';
    const s = untrack(() => spec);
    loading = load(m, field.name, s)
      .then((l) => { loaded = l; })
      .catch(() => { loaded = { curated: s.list ?? [], history: [], full: false }; })
      .finally(() => { loading = null; });
  }

  // A rare value, past what the field read: asked of the server after a pause
  let timer: ReturnType<typeof setTimeout> | undefined;
  function askServer(typed: string) {
    clearTimeout(timer);
    searched = [];
    if (!loaded || !model || !wantsServer(loaded, typed)) return;
    const m = model;
    timer = setTimeout(async () => {
      try { searched = await searchHistory(m, field.name, spec, typed); } catch { searched = []; }
    }, 250);
  }

  const shown = $derived(
    loaded ? merge(loaded.curated, [...loaded.history, ...searched], text.current ?? '') : []);

  function handleInput(e: Event) {
    text.current = (e.target as HTMLInputElement).value;
    onchange(text.current === '' ? null : text.current);
    askServer(text.current);
    open = true;
  }

  // Picking copies the suggestion; the combobox keeps no selection of its own
  function handlePick(v: string) {
    if (!v) return;
    text.current = v;
    onchange(v);
    open = false;
  }

  function handleBlur() {
    onchange(text.current === '' ? null : text.current);
    onblur?.();
  }

  function handleKeydown(e: KeyboardEvent) {
    if (popupKeys(e, { open: () => { enter(); open = true; } })) return;
    // An open list takes Esc: closing it is not cancelling the form
    if (e.key === 'Escape' && open && shown.length > 0) {
      e.preventDefault();
      e.stopPropagation();
      open = false;
      return;
    }
    // Enter on a closed list is the form's (next field); on an open one, the pick
    if (e.key === 'Enter' && !open) dispatchEnter(e);
  }
</script>

{#if readonly}
  <span class="kb-widget-ro">{text.current ?? ''}</span>
{:else}
  <Combobox.Root
    type="single"
    value=""
    onValueChange={handlePick}
    inputValue={text.current ?? ''}
    bind:open
  >
    <Combobox.Input
      class="input {field.error ? 'input-error' : ''}"
      placeholder={field.placeholder as string | undefined}
      maxlength={field.max_length as number | undefined}
      onfocus={enter}
      oninput={handleInput}
      onblur={handleBlur}
      onkeydown={handleKeydown}
      aria-label={field.label ?? field.name}
    />
    {#if shown.length > 0}
      <Combobox.Portal>
        <Combobox.Content
          class="z-50 mt-1 w-full overflow-hidden rounded-md border border-kb-border bg-kb-bg shadow-lg"
          sideOffset={4}
        >
          <Combobox.Viewport class="max-h-48 overflow-auto py-1">
            {#each shown as suggestion (suggestion)}
              <Combobox.Item
                value={suggestion}
                label={suggestion}
                class="flex cursor-pointer items-center px-3 py-2 text-sm
                       hover:bg-accent-subtle data-[highlighted]:bg-accent-subtle"
              >
                {suggestion}
              </Combobox.Item>
            {/each}
          </Combobox.Viewport>
        </Combobox.Content>
      </Combobox.Portal>
    {/if}
  </Combobox.Root>
{/if}

<style>
  .kb-widget-ro {
    display: block;
    padding: 0.4rem 0;
    font-size: 0.875rem;
    color: var(--kb-text);
    min-height: 2rem;
    line-height: 1.5;
  }
</style>
