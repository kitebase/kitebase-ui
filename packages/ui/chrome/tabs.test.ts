import { describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';
import { createTabs } from './tabs';

const Page = () => null;
const page = (): [unknown, Record<string, unknown>] => [Page, {}];
const books = { key: 'books', label: 'Books' };
const loans = { key: 'loans', label: 'Loans' };

const names = (tabs: ReturnType<typeof createTabs>) =>
  get(tabs).list.map((t) => (t.n > 1 ? `${t.label} (${t.n})` : t.label));

describe('opening from the menu', () => {
  it('gives each entry a tab', () => {
    const tabs = createTabs();
    tabs.open(books, page());
    tabs.open(loans, page());
    expect(names(tabs)).toEqual(['Books', 'Loans']);
    expect(tabs.activeTab()?.key).toBe('loans');
  });

  it('goes back to a tab still on its first page', () => {
    const tabs = createTabs();
    tabs.open(books, page());
    tabs.open(loans, page());
    tabs.open(books, page());
    expect(names(tabs)).toEqual(['Books', 'Loans']);
    expect(tabs.activeTab()?.key).toBe('books');
  });

  it('leaves alone a tab that went further', () => {
    const tabs = createTabs();
    tabs.open(books, page());
    const first = tabs.activeTab()!;
    first.stack.push(Page);
    tabs.open(books, page());
    expect(names(tabs)).toEqual(['Books', 'Books (2)']);
    expect(first.stack.length).toBe(2);
  });

  it('opens a copy when asked', () => {
    const tabs = createTabs();
    tabs.open(books, page());
    tabs.open(books, page(), true);
    expect(names(tabs)).toEqual(['Books', 'Books (2)']);
  });

  it('says when there is no room, and opens nothing', () => {
    const tabs = createTabs(1);
    expect(tabs.open(books, page())).toBe(true);
    expect(tabs.open(loans, page())).toBe(false);
    expect(tabs.blank()).toBe(false);
    expect(names(tabs)).toEqual(['Books']);
  });
});

describe('a blank tab', () => {
  it('takes what is opened next, even an entry open elsewhere', () => {
    const tabs = createTabs();
    tabs.open(books, page());
    tabs.blank();
    expect(get(tabs).list).toHaveLength(2);
    tabs.open(books, page());
    expect(names(tabs)).toEqual(['Books', 'Books (2)']);
  });

  it('is one at a time', () => {
    const tabs = createTabs();
    tabs.blank();
    tabs.activate(null);
    tabs.blank();
    expect(get(tabs).list).toHaveLength(1);
    expect(tabs.activeTab()).not.toBeNull();
  });
});

describe('closing', () => {
  it('happens by going back past the first page', () => {
    const tabs = createTabs();
    tabs.open(books, page());
    tabs.open(loans, page());
    tabs.activeTab()!.stack.pop();
    expect(names(tabs)).toEqual(['Books']);
    expect(tabs.activeTab()?.key).toBe('books');
    tabs.activeTab()!.stack.pop();
    expect(get(tabs)).toMatchObject({ list: [], active: null });
  });

  it('from the handle answers whoever waits for a page', () => {
    const tabs = createTabs();
    const answer = vi.fn();
    tabs.open(books, page());
    const tab = tabs.activeTab()!;
    tab.stack.push(Page, {}, answer);
    tabs.close(tab.id);
    expect(answer).toHaveBeenCalledWith(undefined);
    expect(get(tabs).list).toEqual([]);
  });

  it('keeps the front when another tab closes', () => {
    const tabs = createTabs();
    tabs.open(books, page());
    const first = tabs.activeTab()!;
    tabs.open(loans, page());
    tabs.close(first.id);
    expect(tabs.activeTab()?.key).toBe('loans');
  });
});

describe('what opens without a tab', () => {
  it('gets one, named after its title', () => {
    const tabs = createTabs();
    tabs.opener('Import').push(Page, { title: 'Edit Book' });
    tabs.opener('Import').push(Page);
    expect(names(tabs)).toEqual(['Edit Book', 'Import']);
  });

  it('has its tab again when a closed form opens something', () => {
    const tabs = createTabs();
    tabs.opener('New').push(Page);
    const { stack } = tabs.activeTab()!;
    stack.pop();
    expect(get(tabs).list).toEqual([]);
    stack.push(Page);
    expect(names(tabs)).toEqual(['New']);
    expect(tabs.activeTab()?.stack).toBe(stack);
  });
});
