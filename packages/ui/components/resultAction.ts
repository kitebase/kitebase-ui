/**
 * What to do with what an operation answered.
 *
 * An operation that runs from a menu item, from a row action or from a
 * navigator command ends the same way: it has done something, and the person
 * who asked deserves to see what. That last step is not always a dialog —
 * sometimes the answer IS a page (the rows that failed, a preview to work
 * through), sometimes a menu of what can be done next — so the server says
 * which, using the same `action` vocabulary as everything else: a scalar verb
 * plus its sibling keys.
 *
 *   {status: 'success', data: {message, detail, touched?}}       → a box; the
 *       view then refreshes the touched keys, or everything when none are named
 *   {status: 'success', data: {action: 'stack_push', panel: …}}  → a page
 *   {action: 'choose', options: [{label, current?, then}]}       → a menu; the
 *       pick's `then` is applied with these same rules
 *   {action: 'endpoint', op, params, confirm?}                   → another call,
 *       whose answer is applied with these same rules
 *   {action: 'download', op, params}                             → a file: the
 *       call goes to the download route, and the browser saves what comes back
 *   {action: 'form', view, values?, title?, then}                → a form to fill:
 *       a page on the stack, or a dialog when the view says `presentation:
 *       dialog`; its values are merged into `then.params`, and `then` is
 *       applied with these same rules. Cancel ends the chain
 *   {action: 'upload', op, params, accept?, multiple?}           → a file to send:
 *       the browser's file picker, then the call to the upload route with the
 *       file; its questions are asked and the same file sent again with the
 *       answers, and the answer is applied with these same rules. With
 *       `multiple` the picker takes several, each is sent on its own, and one
 *       box says how many went and why the others did not
 *   {action: 'pick', table, page?, key?, param?, title?, then}    → a row to choose:
 *       the list of `page` (`{table}_list` when missing) opened as a picker on
 *       the stack, with its search and filters; the chosen row's `key` (`id`)
 *       is merged into `then.params` as `param` (`key`), and `then` is applied
 *       with these same rules. Closed without a choice, the chain ends
 *   {action: 'open_form', page, draft, title?}                   → a new document
 *       the server prepared (a sheet, a duplicate), open in its form to be
 *       finished; saved, the view refreshes it. With `id` instead of `draft`,
 *       a record that exists (one the server just wrote), opened to complete.
 *       `touched` names the rows of the view the server changed on the way
 *   {action: 'set_query_params', params}                         → keys the view
 *       carries on every query from now on
 *
 * Saying nothing means a box, which is what most operations want and keeps the
 * common case free of ceremony. The client never interprets the words: only the
 * server knows how many rows it touched, and only the server knows what
 * `include_archived` means. A `choose` whose options carry a ready-made
 * `endpoint` call is how a server-driven popup works without the client
 * knowing what any entry does.
 */
import { api, COMMAND_TIMEOUT } from '../api/client';
import { errorText } from '../api/envelope';
import { msgbox } from './msgbox.svelte';
import { _, _t } from '../i18n';
import PanelPage from './PanelPage.svelte';
import FormStepPage from './FormStepPage.svelte';
import DataFormView from './DataFormView.svelte';
import FKPickerView from './FKPickerView.svelte';
import { formDialog } from './formDialogState.svelte';
import { callJudged, presentOutcome } from './flow';
import type { FormDescriptor } from './dataform.types';
import type { StackInstance } from '$kitebase/stack/stack.svelte';

export interface ResultContext {
  /** Shown as the dialog title — normally the label of what was clicked. */
  title?: string;
  stack: StackInstance;
  /** Where the view is: how it takes the keys of `set_query_params`. */
  setQueryParams?: (params: Record<string, unknown>) => void;
  /**
   * Where the view is: an answer that reports (a box) has done something the
   * rows may show. With `touched` it names the keys and the view refreshes
   * just those; without, the view reloads.
   */
  refreshRows?: (ids: unknown[]) => void | Promise<void>;
  /** Where the view is: the row under the cursor read again, and announced. */
  refreshActive?: () => void;
  /** The table of the view's rows: a saved record of another is no row of it. */
  model?: string;
  reload?: () => void;
}

type Payload = Record<string, unknown>;

export async function applyResult(response: unknown, ctx: ResultContext): Promise<void> {
  const payload = (response ?? {}) as Payload;

  if (payload.status === 'error') {
    // The id is the line in the server's log: what a person reports, and
    // what turns "it failed" into something that can be looked up.
    await msgbox.error(
      errorText(payload, _('The operation failed')),
      (((payload.data ?? {}) as Payload).detail as string | undefined)
        ?? (payload.traceback as string | undefined),
      ctx.title,
    );
    return;
  }

  await applyBody((payload.data ?? {}) as Payload, ctx, payload.message as string | undefined);
}

async function applyBody(body: Payload, ctx: ResultContext, fallback?: string): Promise<void> {
  switch (body.action) {
    case 'stack_push':
      if (typeof body.panel === 'string') {
        ctx.stack.push(PanelPage, { panelId: body.panel, ...(body.props as object ?? {}) });
      }
      return;

    case 'open_form':
      if (typeof body.page === 'string') {
        ctx.stack.push(DataFormView, {
          formId: body.page,
          ...(body.id != null ? { recordId: body.id } : { draft: body.draft }),
          title: (body.title as string | undefined) ?? ctx.title,
          // A record of the list's own table is one of its rows; anything else
          // (a message sent, a record of another table) is not, and the list
          // reads again the row it was opened from
          onSaved: (saved: Payload, meta?: { model?: string }) => {
            if (saved.id != null && ctx.refreshRows && meta?.model && meta.model === ctx.model) {
              ctx.refreshRows([saved.id]);
            } else if (ctx.refreshActive) ctx.refreshActive();
            else ctx.reload?.();
          },
        });
      }
      if (Array.isArray(body.touched)) await ctx.refreshRows?.(body.touched);
      return;

    case 'choose': {
      const options = (body.options ?? []) as Array<{ label: string; current?: boolean; then?: Payload }>;
      const picked = await msgbox.choose(
        options.map(o => ({ label: o.label, current: o.current, value: o })),
        (body.title as string) ?? ctx.title,
        body.message as string | undefined,
      ) as { then?: Payload } | undefined;
      if (picked?.then) await applyBody(picked.then, ctx);
      return;
    }

    case 'endpoint': {
      if (typeof body.op !== 'string') return;
      const confirmText = typeof body.confirm === 'string' ? body.confirm : null;
      if (confirmText && !(await msgbox.confirm(confirmText, ctx.title))) return;
      // The follow-up of a command is a command: it may work as long
      const res = await api.endpoint(body.op, (body.params ?? {}) as Payload,
                                     { timeout: COMMAND_TIMEOUT });
      await applyResult(res, ctx);
      return;
    }

    case 'download': {
      if (typeof body.op !== 'string') return;
      const res = await api.download(body.op, (body.params ?? {}) as Payload);
      // Saved is its own report: a box saying so would be one click too many.
      if (res.status === 'error') await applyResult(res, ctx);
      return;
    }

    case 'form': {
      const view = body.view as FormDescriptor | undefined;
      const then = body.then as Payload | undefined;
      if (!view || !then) return;
      const values = (body.values ?? {}) as Payload;
      const title = (body.title as string | undefined) ?? ctx.title;
      const answer = view.presentation === 'dialog'
        ? await formDialog.open(view, values, title)
        : await new Promise<unknown>((resolve) =>
            ctx.stack.push(FormStepPage, { view, values, title }, resolve));
      if (!answer || typeof answer !== 'object') return;
      await applyBody({ ...then, params: { ...((then.params ?? {}) as Payload), ...(answer as Payload) } }, ctx);
      return;
    }

    case 'pick': {
      const table = body.table;
      const then = body.then as Payload | undefined;
      if (typeof table !== 'string' || !then) return;
      const page = typeof body.page === 'string' ? body.page : `${table.toLowerCase()}_list`;
      const key = typeof body.key === 'string' ? body.key : 'id';
      const param = typeof body.param === 'string' ? body.param : key;
      const row = await new Promise<unknown>((resolve) =>
        ctx.stack.push(FKPickerView, {
          table, page, title: (body.title as string | undefined) ?? ctx.title,
        }, resolve));
      const value = row && typeof row === 'object' ? (row as Payload)[key] : undefined;
      if (value === undefined || value === null) return;
      await applyBody({ ...then, params: { ...((then.params ?? {}) as Payload), [param]: value } }, ctx);
      return;
    }

    case 'upload': {
      if (typeof body.op !== 'string') return;
      const accept = Array.isArray(body.accept) ? (body.accept as string[]).join(',') : undefined;
      if (body.multiple === true) {
        await uploadMany(body.op, (body.params ?? {}) as Payload, await pickFiles(accept), ctx);
        return;
      }
      const file = await pickFile(accept);
      if (!file) return;               // the picker closed: nothing asked, nothing done
      const res = await callJudged(body.op, (body.params ?? {}) as Payload, ctx.title,
                                   (op, params) => api.sendFile(op, params, file));
      if (res.cancelled) return;
      if (res.status === 'success' && res.flow) await presentOutcome(res.flow, ctx);
      await applyResult(res, ctx);
      return;
    }

    case 'set_query_params':
      ctx.setQueryParams?.((body.params ?? {}) as Payload);
      return;
  }

  await msgbox.show({
    title: ctx.title,
    message: (body.message as string) ?? fallback ?? _('Done'),
    detail: body.detail as string | undefined,
    detailLabel: body.detail_label as string | undefined ?? _('Show what was done'),
    variant: 'info',
    buttons: [{ label: 'OK', value: undefined, variant: 'primary' }],
  });
  if (Array.isArray(body.touched) && ctx.refreshRows) await ctx.refreshRows(body.touched);
  else ctx.reload?.();
}

/**
 * Several files, one call each: a refusal stops nothing, and the box at the
 * end names the files refused with the reason. A question dismissed stops the
 * ones not sent yet.
 */
async function uploadMany(op: string, params: Payload, files: File[], ctx: ResultContext): Promise<void> {
  if (!files.length) return;
  let sent = 0;
  const refused: string[] = [];
  for (const file of files) {
    const res = await callJudged(op, params, ctx.title,
                                 (o, p) => api.sendFile(o, p, file));
    if (res.cancelled) break;
    if (res.status === 'success') sent++;
    else refused.push(`${file.name}: ${errorText(res, _('The operation failed'))}`);
  }
  await msgbox.show({
    title: ctx.title,
    message: refused.length
      ? _t('{sent} of {total} files sent; the others were refused.', { sent, total: files.length })
      : _t('{sent} files sent.', { sent }),
    detail: refused.length ? refused.join('\n') : undefined,
    detailLabel: _('Show the refused ones'),
    variant: refused.length ? 'warning' : 'info',
    buttons: [{ label: 'OK', value: undefined, variant: 'primary' }],
  });
  ctx.reload?.();
}

/** The browser's file picker, for several files: none when it closes without. */
export function pickFiles(accept?: string): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.hidden = true;
    input.dataset.kbPicker = '';
    if (accept) input.accept = accept;
    const done = (files: File[]) => { input.remove(); resolve(files); };
    input.addEventListener('change', () => done(Array.from(input.files ?? [])), { once: true });
    input.addEventListener('cancel', () => done([]), { once: true });
    document.body.appendChild(input);
    input.click();
  });
}

/**
 * The browser's file picker, for one file. Null when it closes without one:
 * `cancel` is how the input says so, where the browser supports it.
 */
export function pickFile(accept?: string): Promise<File | null> {
  return new Promise((resolve) => {
    // In the document while it waits: some browsers do not tell an input that
    // is not about the file chosen
    const input = document.createElement('input');
    input.type = 'file';
    input.hidden = true;
    input.dataset.kbPicker = '';
    if (accept) input.accept = accept;
    const done = (file: File | null) => { input.remove(); resolve(file); };
    input.addEventListener('change', () => done(input.files?.[0] ?? null), { once: true });
    input.addEventListener('cancel', () => done(null), { once: true });
    document.body.appendChild(input);
    input.click();
  });
}
