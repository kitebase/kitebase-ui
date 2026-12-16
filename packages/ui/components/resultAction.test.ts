import { describe, it, expect, vi, beforeEach } from 'vitest';

// The pages and dialogs the actions open are not rendered here: the stack
// below records what is pushed, and answers for the person
vi.mock('./FKPickerView.svelte', () => ({ default: 'FKPickerView' }));
vi.mock('./PanelPage.svelte', () => ({ default: 'PanelPage' }));
vi.mock('./FormStepPage.svelte', () => ({ default: 'FormStepPage' }));
vi.mock('./DataFormView.svelte', () => ({ default: 'DataFormView' }));
vi.mock('./formDialogState.svelte', () => ({ formDialog: { open: vi.fn() } }));
vi.mock('./msgbox.svelte', () => ({ msgbox: { show: vi.fn(), confirm: vi.fn(), choose: vi.fn() } }));
vi.mock('./flow', () => ({ callJudged: vi.fn(), presentOutcome: vi.fn() }));
vi.mock('../i18n', () => ({ _: (key: string) => key, _t: (key: string) => key }));
vi.mock('../api/client', () => ({
  COMMAND_TIMEOUT: 1,
  api: { endpoint: vi.fn(async () => ({ status: 'success', data: { message: 'Linked.' } })) },
}));

import { applyResult } from './resultAction';
import { api } from '../api/client';
import type { StackInstance } from '$kitebase/stack/stack.svelte';

/** A stack that answers each push with `row`, as a person choosing it would. */
function stackAnswering(row: unknown) {
  const pushed: Array<{ component: unknown; props: Record<string, unknown> }> = [];
  const stack = {
    push: (component: unknown, props: Record<string, unknown>, onReturn?: (d?: unknown) => void) => {
      pushed.push({ component, props });
      onReturn?.(row);
      return 'frame';
    },
  } as unknown as StackInstance;
  return { stack, pushed };
}

const pick = (extra: Record<string, unknown> = {}) => ({
  status: 'success',
  data: {
    action: 'pick', table: 'Document', page: 'dms_documents',
    then: { action: 'endpoint', op: 'dms_record_link', params: { model: 'Partner', id: 3 } },
    ...extra,
  },
});

describe('pick: a row chosen from a list, then the next step', () => {
  beforeEach(() => vi.mocked(api.endpoint).mockClear());

  it('opens the page as a picker and sends the chosen key with the params', async () => {
    const { stack, pushed } = stackAnswering({ id: 12, title: 'Quote' });
    await applyResult(pick({ param: 'document_id' }), { stack, title: 'Link a document' });
    expect(pushed[0]).toEqual({ component: 'FKPickerView',
      props: { table: 'Document', page: 'dms_documents', title: 'Link a document' } });
    expect(api.endpoint).toHaveBeenCalledWith('dms_record_link',
      { model: 'Partner', id: 3, document_id: 12 }, { timeout: 1 });
  });

  it('takes another column of the row when `key` says so', async () => {
    const { stack } = stackAnswering({ id: 12, uuid: 'u-12' });
    await applyResult(pick({ key: 'uuid' }), { stack });
    expect(api.endpoint).toHaveBeenCalledWith('dms_record_link',
      { model: 'Partner', id: 3, uuid: 'u-12' }, { timeout: 1 });
  });

  it('picks from the list of the table when no page is named', async () => {
    const { stack, pushed } = stackAnswering({ id: 1 });
    await applyResult(pick({ page: undefined, table: 'Partner' }), { stack });
    expect(pushed[0].props.page).toBe('partner_list');
  });

  it('ends the chain when the list is closed without a choice', async () => {
    const { stack } = stackAnswering(undefined);
    await applyResult(pick(), { stack });
    expect(api.endpoint).not.toHaveBeenCalled();
  });
});

describe('open_form: a document the server prepared or wrote', () => {
  it('refreshes the rows the server changed on the way, saved or not', async () => {
    const { stack, pushed } = stackAnswering(undefined);
    const refreshRows = vi.fn();
    await applyResult({ status: 'success', data: {
      action: 'open_form', page: 'opportunity_form', id: 9, touched: [4] } }, { stack, refreshRows });
    expect(pushed[0].props).toMatchObject({ formId: 'opportunity_form', recordId: 9 });
    expect(refreshRows).toHaveBeenCalledWith([4]);
  });

  it('leaves the view alone when nothing was changed yet', async () => {
    const { stack } = stackAnswering(undefined);
    const refreshRows = vi.fn();
    await applyResult({ status: 'success', data: {
      action: 'open_form', page: 'opportunity_form', draft: { values: {} } } }, { stack, refreshRows });
    expect(refreshRows).not.toHaveBeenCalled();
  });
});
