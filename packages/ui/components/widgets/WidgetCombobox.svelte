<script lang="ts">
  import { untrack } from 'svelte';
  import { _ } from '../../i18n';
  import { Combobox } from 'bits-ui';
  import type { FormField, FormFieldChoice } from '../dataform.types';
  import { popupKeys } from './widget.svelte';
  import { fetchChoices } from './choices';

  interface Props {
    value: unknown;                      // raw stored value (e.g. FK id, choice value)
    onchange: (v: unknown) => void;
    onblur?: () => void;
    readonly?: boolean;
    field: FormField;
  }

  let { value, onchange, onblur, readonly = false, field }: Props = $props();

  let open = $state(false);

  // Given with the field, or served by `choices_endpoint`, fetched once per form
  const endpoint = $derived(field.choices_endpoint as string | undefined);
  let fetched = $state<FormFieldChoice[] | null>(null);

  $effect(() => {
    const name = endpoint;
    if (!name) return;
    untrack(async () => {
      try {
        fetched = (await fetchChoices(name)) as FormFieldChoice[];
      } catch {
        fetched = [];
      }
    });
  });

  let choices = $derived(
    (endpoint ? (fetched ?? []) : (field.choices ?? [])) as FormFieldChoice[]);

  // Label matching the current value
  let selectedLabel = $derived(
    choices.find((c) => String(c.value) === String(value))?.label ?? ''
  );

  // query: text shown in the input; initialized from selectedLabel, synced via $effect
  let query = $state(untrack(() => selectedLabel));

  $effect(() => {
    // Sync display when external value changes (e.g. on_change patch)
    query = selectedLabel;
  });

  let filtered = $derived(
    // If query matches the current label (just selected), show all; else filter
    query === '' || query === selectedLabel
      ? choices.slice(0, 10)
      : choices.filter((c) => c.label.toLowerCase().includes(query.toLowerCase())).slice(0, 10)
  );

  function handleValueChange(v: string) {
    const choice = choices.find((c) => String(c.value) === v);
    if (choice) {
      onchange(choice.value);
      onblur?.();
    }
  }

  // A choice that is not required can be taken back: the x, as on a lookup.
  // An empty value is an answer of its own (a filter's "any period").
  const clearable = $derived(!field.required && value != null && value !== '');

  function clearValue() {
    query = '';
    onchange(null);
    onblur?.();
  }

  function handleInputBlur() {
    // Restore label if user blurred without selecting a valid choice
    query = selectedLabel;
    onblur?.();
  }
</script>

{#if readonly}
  <span class="block rounded-btn border border-kb-border bg-kb-surface px-3 py-2 text-sm text-kb-text">
    {selectedLabel || '—'}
  </span>

{:else}
  <Combobox.Root
    type="single"
    value={value != null ? String(value) : ''}
    onValueChange={handleValueChange}
    inputValue={query}
    bind:open
  >
    <div class="relative">
      <Combobox.Input
        class="input pr-8 {field.error ? 'input-error' : ''}"
        placeholder={field.placeholder as string | undefined ?? _('Select…')}
        oninput={(e) => (query = (e.target as HTMLInputElement).value)}
        onblur={handleInputBlur}
        onkeydown={(e) => popupKeys(e, { open: () => (open = true) })}
        aria-label={field.label ?? field.name}
      />
      {#if clearable}
        <button
          type="button"
          tabindex="-1"
          class="absolute right-8 top-1/2 -translate-y-1/2 p-1 text-kb-text-subtle hover:text-kb-text"
          onmousedown={(e) => { e.preventDefault(); clearValue(); }}
          aria-label={_('Clear selection')}
        >
          <svg class="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.5">
            <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12"/>
          </svg>
        </button>
      {/if}
      <Combobox.Trigger
        tabindex={-1}
        class="absolute right-2 top-1/2 -translate-y-1/2 text-kb-text-subtle hover:text-kb-text"
        aria-label={_('Select')}
      >
        <svg class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
          <polyline points="6 9 12 15 18 9"/>
        </svg>
      </Combobox.Trigger>
    </div>

    <Combobox.Portal>
      <Combobox.Content
        class="z-50 mt-1 w-full overflow-hidden rounded-md border border-kb-border bg-kb-bg shadow-lg"
        sideOffset={4}
      >
        <Combobox.Viewport class="max-h-48 overflow-auto py-1">
          {#if filtered.length === 0}
            <div class="px-3 py-2 text-sm text-kb-text-subtle">{_('No results')}</div>
          {:else}
            {#each filtered as choice (choice.value)}
              <Combobox.Item
                value={String(choice.value)}
                label={choice.label}
                class="flex cursor-pointer items-center px-3 py-2 text-sm
                       hover:bg-accent-subtle data-[highlighted]:bg-accent-subtle
                       data-[selected]:font-semibold data-[selected]:text-brand"
              >
                {choice.label}
              </Combobox.Item>
            {/each}
          {/if}
        </Combobox.Viewport>
      </Combobox.Content>
    </Combobox.Portal>
  </Combobox.Root>
{/if}
