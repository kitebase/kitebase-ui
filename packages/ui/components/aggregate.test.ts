import { describe, it, expect } from 'vitest';
import {
  newAggregate, loadedAggregate, draftAggregate, addRow, removeRow, setValues, serialize,
  liveRows, rowsOf, keyedValues, isDirty, hasContent, cloneNode, collectionNodes, snapshot, applyRows,
  moveRows, moveRow, renumber, mergeTrees, newRow, cloneNode as clone, snapshotWithRow,
  type TreeNode,
} from './aggregate';

/** What `load_tree` hands back: real ids, no `op` anywhere. */
const loaded = (): TreeNode => ({
  id: 7,
  values: { title: '1984', isbn: '0-452-28423-4' },
  children: {
    authors: [
      { id: 42, values: { author_id: 3, notes: 'first' }, children: {} },
      { id: 43, values: { author_id: 4, notes: null }, children: {} },
    ],
  },
});

describe('what travels, and what stays home', () => {
  it('sends the root alone when nothing was touched', () => {
    const agg = loadedAggregate('book_form', loaded());
    const { root } = serialize(agg);

    // The root always carries the touch the lock will want; the untouched rows
    // below it are pruned rather than re-sent as updates.
    expect(root).toEqual({ op: 'update', id: 7, values: {}, children: {} });
  });

  it('sends back the version the root was loaded with, and nothing of a row', () => {
    const tree = { ...loaded(), $version: 'abc' };
    tree.children.authors[0] = { ...tree.children.authors[0], $version: 'row' } as TreeNode;
    const agg = loadedAggregate('book_form', tree);
    rowsOf(agg.root, 'authors')[0].op = 'delete';

    const { root } = serialize(agg);
    expect(root.$version).toBe('abc');
    expect(root.children.authors[0]).toEqual({ op: 'delete', id: 42, values: {}, children: {} });
  });

  it('sends only the keys the user changed', () => {
    const agg = loadedAggregate('book_form', loaded());
    setValues(agg.root, { title: 'Nineteen Eighty-Four', isbn: '0-452-28423-4' });

    expect(serialize(agg).root.values).toEqual({ title: 'Nineteen Eighty-Four' });
  });

  it('does not mistake a reloaded null for a change', () => {
    const agg = loadedAggregate('book_form', loaded());
    const row = rowsOf(agg.root, 'authors')[1];

    expect(setValues(row, { notes: undefined })).toBe(false);
    expect(row.op).toBeUndefined();
  });

  it('carries a new row whole, without the parent key', () => {
    const agg = loadedAggregate('book_form', loaded());
    addRow(agg, agg.root, 'authors', { author_id: 9 });

    const { root } = serialize(agg);
    expect(root.children.authors).toEqual([
      { op: 'create', id: -1, values: { author_id: 9 }, children: {} },
    ]);
  });

  it('drops a row that was created and then removed', () => {
    const agg = loadedAggregate('book_form', loaded());
    const row = addRow(agg, agg.root, 'authors', { author_id: 9 });
    removeRow(agg.root, 'authors', row.id);

    expect(serialize(agg).root.children).toEqual({});
    expect(liveRows(agg.root, 'authors')).toHaveLength(2);
  });

  it('reads a collection that does not exist without creating it', () => {
    // A count beside a button label reads the buffer while rendering, and
    // Svelte refuses a write inside a derived: on a new record, where nothing
    // has been added yet, creating the key on read blanked the whole form.
    const agg = newAggregate('book_form');

    expect(liveRows(agg.root, 'authors')).toEqual([]);
    expect(agg.root.children).toEqual({});
  });

  it('keeps a saved row in the buffer, wearing its deletion', () => {
    const agg = loadedAggregate('book_form', loaded());
    removeRow(agg.root, 'authors', 42);

    expect(rowsOf(agg.root, 'authors')).toHaveLength(2);
    expect(liveRows(agg.root, 'authors').map((r) => r.id)).toEqual([43]);
    expect(serialize(agg).root.children.authors).toEqual([
      { op: 'delete', id: 42, values: {}, children: {} },
    ]);
  });

  it('sends a deleted row alone — its parts go with it', () => {
    const agg = loadedAggregate('book_form', {
      id: 7, values: {}, children: {
        chapters: [{
          id: 1, values: {}, children: { notes: [{ id: 5, values: {}, children: {} }] },
        }],
      },
    });
    setValues(rowsOf(rowsOf(agg.root, 'chapters')[0], 'notes')[0], { text: 'edited' });
    removeRow(agg.root, 'chapters', 1);

    expect(serialize(agg).root.children.chapters).toEqual([
      { op: 'delete', id: 1, values: {}, children: {} },
    ]);
  });
});

describe('the rows that are only on the way', () => {
  it('carries an untouched ancestor with no op', () => {
    const agg = loadedAggregate('book_form', {
      id: 7, values: {}, children: {
        chapters: [{
          id: 1, values: { title: 'Arrakis' },
          children: { notes: [{ id: 5, values: { text: 'spice' }, children: {} }] },
        }],
      },
    });
    setValues(rowsOf(rowsOf(agg.root, 'chapters')[0], 'notes')[0], { text: 'melange' });

    const chapter = serialize(agg).root.children.chapters[0];
    expect(chapter.op).toBeUndefined();
    expect(chapter.id).toBe(1);
    expect(chapter.values).toEqual({});          // nothing is written on the way
    expect(chapter.children.notes).toEqual([
      { op: 'update', id: 5, values: { text: 'melange' }, children: {} },
    ]);
  });

  it('prunes a branch where nothing at all happened', () => {
    const agg = loadedAggregate('book_form', {
      id: 7, values: {}, children: {
        chapters: [
          { id: 1, values: {}, children: { notes: [{ id: 5, values: {}, children: {} }] } },
          { id: 2, values: {}, children: {} },
        ],
      },
    });
    setValues(rowsOf(agg.root, 'chapters')[1], { title: 'Caladan' });

    expect(serialize(agg).root.children.chapters).toEqual([
      { op: 'update', id: 2, values: { title: 'Caladan' }, children: {} },
    ]);
  });
});

describe('temporary ids', () => {
  it('allocates from one counter for the whole tree', () => {
    const agg = loadedAggregate('book_form', loaded());
    const chapter = addRow(agg, agg.root, 'chapters', {});
    const note = addRow(agg, chapter, 'notes', {});
    const author = addRow(agg, agg.root, 'authors', {});

    expect([chapter.id, note.id, author.id]).toEqual([-1, -2, -3]);
  });

  it('starts a new record at -1 and keeps counting past it', () => {
    const agg = newAggregate('book_form', { title: 'Dune' });
    expect(agg.root).toMatchObject({ op: 'create', id: -1, values: { title: 'Dune' } });
    expect(addRow(agg, agg.root, 'authors', {}).id).toBe(-2);
  });

  it('opens a draft the server prepared as a new tree, at every depth', () => {
    const agg = draftAggregate('order_form', {
      values: { publisher_id: 1 },
      children: { lines: [{ values: { book_id: 4 }, children: { notes: [{ values: { text: 'x' } }] } },
                          { values: { book_id: 5 } }] },
    });

    expect(isDirty(agg.root)).toBe(true);
    expect(serialize(agg)).toEqual({
      page: 'order_form',
      root: {
        op: 'create', id: -1, values: { publisher_id: 1 },
        children: { lines: [
          { op: 'create', id: -2, values: { book_id: 4 },
            children: { notes: [{ op: 'create', id: -3, values: { text: 'x' }, children: {} }] } },
          { op: 'create', id: -4, values: { book_id: 5 }, children: {} },
        ] },
      },
    });
  });

  it('writes a whole new tree in one call', () => {
    const agg = newAggregate('book_form', { title: 'Dune' });
    addRow(agg, agg.root, 'authors', { author_id: 9 });

    expect(serialize(agg)).toEqual({
      page: 'book_form',
      root: {
        op: 'create', id: -1, values: { title: 'Dune' },
        children: { authors: [{ op: 'create', id: -2, values: { author_id: 9 }, children: {} }] },
      },
    });
  });
});

describe('dirty and copies', () => {
  it('rises from any depth', () => {
    const agg = loadedAggregate('book_form', loaded());
    expect(isDirty(agg.root)).toBe(false);

    setValues(rowsOf(agg.root, 'authors')[0], { notes: 'second' });
    expect(isDirty(agg.root)).toBe(true);
  });

  it('a new record is dirty, but holds nothing until a row is added', () => {
    const agg = loadedAggregate('book_form', loaded());
    expect(hasContent(agg.root)).toBe(false);
    agg.root.op = 'create';
    agg.root.children = {};
    expect(isDirty(agg.root)).toBe(true);
    expect(hasContent(agg.root)).toBe(false);
    agg.root.children = { authors: [{ ...cloneNode(agg.root), children: {} }] };
    expect(hasContent(agg.root)).toBe(true);
  });

  it('leaves the buffer alone until a copy is handed back', () => {
    const agg = loadedAggregate('book_form', loaded());
    const copy = cloneNode(rowsOf(agg.root, 'authors')[0]);
    setValues(copy, { notes: 'edited elsewhere' });

    expect(rowsOf(agg.root, 'authors')[0].values.notes).toBe('first');
    expect(isDirty(agg.root)).toBe(false);
  });
});

describe('finding the collections a form declares', () => {
  it('reads them wherever the layout puts them', () => {
    const layout = [
      { type: 'section', columns: [{ fields: [{ name: 'title' }] }] },
      { type: 'collection', id: 'authors', model: 'BookAuthor', fk: 'book_id' },
      {
        type: 'tabs',
        pages: [{ label: 'More', layout: [
          { type: 'collection', id: 'reviews', model: 'Review', fk: 'book_id' },
        ] }],
      },
    ];

    expect(collectionNodes(layout).map((c) => c.id)).toEqual(['authors', 'reviews']);
  });

  it('does not look inside a node — a nested collection is declared in the row form', () => {
    const layout = [{
      type: 'collection', id: 'chapters', model: 'Chapter', fk: 'book_id',
      view: { type: 'table', layout: [{ type: 'collection', id: 'smuggled', model: 'User', fk: 'x' }] },
    }];

    expect(collectionNodes(layout).map((c) => c.id)).toEqual(['chapters']);
  });
});

describe('what a proposal reads, and what it hands back', () => {
  it('reads the whole document, with the draft over the stored values', () => {
    const agg = loadedAggregate('book_form', loaded());
    removeRow(agg.root, 'authors', 43);
    addRow(agg, agg.root, 'authors', { author_id: 9 });

    const doc = snapshot(agg.root, { title: 'Animal Farm' });

    expect(doc.values.title).toBe('Animal Farm');
    expect(doc.children.authors.map((r) => r.id)).toEqual([42, -1]);
    expect('op' in doc.children.authors[0]).toBe(false);
  });

  it('touches the known rows, creates the new ones, removes the ones left out', () => {
    const agg = loadedAggregate('book_form', loaded());

    const moved = applyRows(agg, agg.root, 'authors', [
      { id: 43, values: { author_id: 4, notes: 'second' } },
      { values: { author_id: 5, notes: null } },
    ]);

    expect(moved).toBe(true);
    expect(liveRows(agg.root, 'authors').map((r) => [r.id, r.values.notes]))
      .toEqual([[43, 'second'], [-1, null]]);
    const out = serialize(agg).root.children.authors;
    expect(out).toContainEqual({ op: 'delete', id: 42, values: {}, children: {} });
    expect(out).toContainEqual({ op: 'update', id: 43, values: { notes: 'second' }, children: {} });
    expect(out.find((r) => r.op === 'create')?.values).toEqual({ author_id: 5, notes: null });
  });

  it('the rows it adds have a key each, for the grid, that the save does not see', () => {
    const agg = loadedAggregate('book_form', loaded());
    applyRows(agg, agg.root, 'authors', [{ values: { author_id: 5 } }, { values: { author_id: 6 } }]);

    const rows = liveRows(agg.root, 'authors');
    expect(rows.map((r) => keyedValues(r, 'id').id)).toEqual([-1, -2]);
    expect(rows.every((r) => !('id' in r.values))).toBe(true);
  });

  it('a row never written simply goes, and a row already going stays going', () => {
    const agg = loadedAggregate('book_form', loaded());
    removeRow(agg.root, 'authors', 43);
    const fresh = addRow(agg, agg.root, 'authors', { author_id: 9 });

    applyRows(agg, agg.root, 'authors', [{ id: 42, values: { author_id: 3, notes: 'first' } }]);

    const ids = rowsOf(agg.root, 'authors').map((r) => [r.id, r.op]);
    expect(ids).toEqual([[42, undefined], [43, 'delete']]);
    expect(ids.some(([id]) => id === fresh.id)).toBe(false);
  });

  it('the same rows in the same order move nothing', () => {
    const agg = loadedAggregate('book_form', loaded());
    const same = snapshot(agg.root).children.authors.map((r) => ({ id: r.id, values: r.values }));

    expect(applyRows(agg, agg.root, 'authors', same)).toBe(false);
    expect(isDirty(agg.root)).toBe(false);
  });
});


describe('a proposal from the frame of a row', () => {
  it('sees the row as typed in its place, and the header as typed', () => {
    const agg = loadedAggregate('book_form', loaded());
    const editing = clone(rowsOf(agg.root, 'authors')[1]);

    const doc = snapshotWithRow(agg.root,
      { parent: agg.root, collection: 'authors', parentValues: { title: 'Animal Farm' } },
      editing, { author_id: 4, notes: 'typed' });

    expect(doc.values.title).toBe('Animal Farm');
    expect(doc.children.authors.map((r) => [r.id, r.values.notes])).toEqual([[42, 'first'], [43, 'typed']]);
    // The buffer is untouched until the row is confirmed
    expect(rowsOf(agg.root, 'authors')[1].values.notes).toBe(null);
  });

  it('sees a new row, not attached yet, at the end', () => {
    const agg = loadedAggregate('book_form', loaded());
    const fresh = newRow(agg, {});

    const doc = snapshotWithRow(agg.root, { parent: agg.root, collection: 'authors' },
      fresh, { author_id: 9 });

    expect(doc.children.authors.map((r) => r.id)).toEqual([42, 43, fresh.id]);
    expect(doc.values.title).toBe('1984');
  });
});


describe('the order of the rows', () => {
  const lines = (): TreeNode => ({
    id: 1, values: {},
    children: { lines: [
      { id: 10, values: { book: 'a', sequence: 1 }, children: {} },
      { id: 11, values: { book: 'b', sequence: 2 }, children: {} },
      { id: 12, values: { book: 'gone', sequence: 3 }, children: {}, op: 'delete' },
      { id: -2, values: { book: 'new', sequence: 0 }, children: {}, op: 'create' },
    ] },
  });
  const books = (node: TreeNode) => node.children.lines.map((r) => r.values.book);

  it('follows the order the grid shows, the rows going out stay at the end', () => {
    const node = lines();
    moveRows(node, 'lines', [-2, 10, 11]);
    expect(books(node)).toEqual(['new', 'a', 'b', 'gone']);
  });

  it('marks a changed order as something to save, and the same order as nothing', () => {
    const loadedLines = loadedAggregate('order_form', {
      id: 1, values: {},
      children: { lines: [{ id: 10, values: {}, children: {} }, { id: 11, values: {}, children: {} }] },
    }).root;
    moveRows(loadedLines, 'lines', [10, 11]);
    expect(isDirty(loadedLines)).toBe(false);
    moveRows(loadedLines, 'lines', [11, 10]);
    expect(isDirty(loadedLines)).toBe(true);
    expect(serialize({ page: 'order_form', root: loadedLines, seq: 0 }).root).not.toHaveProperty('reordered');
  });

  it('moves one row a step, and nowhere past an end', () => {
    const node = lines();
    moveRow(node, 'lines', -2, -1);
    expect(books(node)).toEqual(['a', 'new', 'b', 'gone']);
    moveRow(node, 'lines', 10, -1);
    expect(books(node)).toEqual(['a', 'new', 'b', 'gone']);
  });

  it('numbers the live rows from 1, and only a changed number is a change', () => {
    const node = lines();
    moveRows(node, 'lines', [10, -2, 11]);
    renumber(node, 'lines', 'sequence');
    expect(liveRows(node, 'lines').map((r) => [r.values.book, r.values.sequence, r.op]))
      .toEqual([['a', 1, undefined], ['new', 2, 'create'], ['b', 3, 'update']]);
  });
});


describe('touched remembers what was loaded', () => {
  it('keeps the value a key had before its first change', () => {
    const agg = loadedAggregate('book_form', loaded());
    setValues(agg.root, { title: 'Animal Farm' });
    setValues(agg.root, { title: 'Homage to Catalonia' });
    expect(agg.root.touched).toEqual({ title: '1984' });
  });

  it('forgets a key brought back, and the row is clean again', () => {
    const agg = loadedAggregate('book_form', loaded());
    const row = agg.root.children.authors[0];
    setValues(row, { notes: 'second' });
    expect(row.op).toBe('update');
    setValues(row, { notes: 'first' });
    expect(row.touched).toEqual({});
    expect(row.op).toBeUndefined();
    expect(isDirty(agg.root)).toBe(false);
  });

  it('a new row lists its keys and stays a create', () => {
    const agg = loadedAggregate('book_form', loaded());
    const row = addRow(agg, agg.root, 'authors', { author_id: 9 });
    setValues(row, { author_id: undefined });
    expect(row.op).toBe('create');
    expect(Object.keys(row.touched!)).toEqual(['author_id']);
  });
});

describe('merging my tree onto theirs', () => {
  /** The tree after a save of theirs: `change` edits a copy of the loaded one. */
  const theirs = (change: (node: TreeNode) => void = () => {}): TreeNode => {
    const node = loaded();
    change(node);
    return { ...node, $version: 'v2' };
  };
  const mine = () => loadedAggregate('book_form', { ...loaded(), $version: 'v1' });

  it('puts my change on theirs when we touched different fields', () => {
    const agg = mine();
    setValues(agg.root, { title: 'Animal Farm' });
    const { root, changes, conflicts } = mergeTrees(agg.root, theirs((n) => { n.values.isbn = 'X'; }));

    expect(root.values).toEqual({ title: 'Animal Farm', isbn: 'X' });
    expect(root.op).toBe('update');
    expect(root.touched).toEqual({ title: '1984' });
    expect(conflicts).toEqual([]);
    expect(changes).toEqual([{ kind: 'field', path: [], field: 'isbn', from: '0-452-28423-4', to: 'X' }]);
  });

  it('a field we both changed is a conflict, provisionally mine', () => {
    const agg = mine();
    setValues(agg.root, { title: 'Animal Farm' });
    const { root, conflicts } = mergeTrees(agg.root, theirs((n) => { n.values.title = 'Burmese Days'; }));

    expect(conflicts).toEqual([{ kind: 'field', path: [], field: 'title',
                                 base: '1984', mine: 'Animal Farm', theirs: 'Burmese Days' }]);
    expect(root.values.title).toBe('Animal Farm');
    // Based on theirs now: taking their value back makes the field clean
    expect(root.touched).toEqual({ title: 'Burmese Days' });
  });

  it('the same value written by both is no conflict and no change of mine', () => {
    const agg = mine();
    setValues(agg.root, { title: 'Animal Farm' });
    const { root, conflicts } = mergeTrees(agg.root, theirs((n) => { n.values.title = 'Animal Farm'; }));
    expect(conflicts).toEqual([]);
    expect(root.op).toBeUndefined();
  });

  it('a list compares by what it holds', () => {
    const tagged = (): TreeNode => ({ ...loaded(), values: { ...loaded().values, tags: [1, 2] } });
    const agg = loadedAggregate('book_form', tagged());
    setValues(agg.root, { tags: [1, 2, 3] });
    const { conflicts, changes } = mergeTrees(agg.root, { ...tagged(), $version: 'v2' });
    expect(conflicts).toEqual([]);
    expect(changes).toEqual([]);
  });

  it('carries their version, so the next save passes the check', () => {
    const agg = mine();
    setValues(agg.root, { title: 'Animal Farm' });
    const merged = mergeTrees(agg.root, theirs());
    const { root } = serialize({ ...agg, root: merged.root });
    expect(root.$version).toBe('v2');
    expect(root.values).toEqual({ title: 'Animal Farm' });
  });

  it('a row they added is there, mine stays after the row it followed', () => {
    const agg = mine();
    const added = addRow(agg, agg.root, 'authors', { author_id: 8 });
    // mine is last on my side: after 43
    const { root, changes } = mergeTrees(agg.root, theirs((n) => {
      n.children.authors.push({ id: 44, values: { author_id: 5, notes: null }, children: {} });
    }));
    expect(root.children.authors.map((r) => r.id)).toEqual([42, 43, added.id, 44]);
    expect(root.children.authors[2].op).toBe('create');
    expect(changes).toEqual([{ kind: 'added', path: [], cid: 'authors', id: 44 }]);
  });

  it('a row they removed and I left alone just goes', () => {
    const agg = mine();
    const { root, conflicts, changes } = mergeTrees(agg.root, theirs((n) => {
      n.children.authors.splice(1, 1);
    }));
    expect(root.children.authors.map((r) => r.id)).toEqual([42]);
    expect(conflicts).toEqual([]);
    expect(changes).toEqual([{ kind: 'removed', path: [], cid: 'authors', id: 43 }]);
  });

  it('a row they removed and I changed is a conflict that keeps what I had', () => {
    const agg = mine();
    setValues(agg.root.children.authors[1], { notes: 'mine' });
    const { root, conflicts } = mergeTrees(agg.root, theirs((n) => { n.children.authors.splice(1, 1); }));
    expect(root.children.authors.map((r) => r.id)).toEqual([42]);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({ kind: 'removed', cid: 'authors', row: { id: 43, values: { notes: 'mine' } } });
  });

  it('a row I removed and they changed is a conflict, still removed', () => {
    const agg = mine();
    removeRow(agg.root, 'authors', 42);
    const { root, conflicts, changes } = mergeTrees(agg.root, theirs((n) => {
      n.children.authors[0].values.notes = 'theirs';
    }));
    expect(conflicts).toEqual([{ kind: 'changed', path: [], cid: 'authors', id: 42 }]);
    expect(changes).toEqual([{ kind: 'field', path: [{ cid: 'authors', id: 42 }],
                               field: 'notes', from: 'first', to: 'theirs' }]);
    expect(liveRows(root, 'authors').map((r) => r.id)).toEqual([43]);
    expect(serialize({ ...agg, root }).root.children.authors).toEqual(
      [{ op: 'delete', id: 42, values: {}, children: {} }]);
  });

  it('a row I removed and they left alone stays removed, quietly', () => {
    const agg = mine();
    removeRow(agg.root, 'authors', 42);
    const { conflicts } = mergeTrees(agg.root, theirs((n) => { n.values.isbn = 'X'; }));
    expect(conflicts).toEqual([]);
  });

  it('a change of mine in a row merges by the row, not by its position', () => {
    const agg = mine();
    setValues(agg.root.children.authors[1], { notes: 'mine' });
    const { root, conflicts } = mergeTrees(agg.root, theirs((n) => {
      n.children.authors.reverse();
      n.children.authors[1].values.notes = 'first, theirs';
    }));
    expect(conflicts).toEqual([]);
    expect(root.children.authors.map((r) => [r.id, r.values.notes])).toEqual(
      [[43, 'mine'], [42, 'first, theirs']]);
  });

  it('touches neither tree', () => {
    const agg = mine();
    setValues(agg.root, { title: 'Animal Farm' });
    const before = JSON.stringify(agg.root);
    const other = theirs((n) => { n.values.isbn = 'X'; });
    const otherBefore = JSON.stringify(other);
    mergeTrees(agg.root, other);
    expect(JSON.stringify(agg.root)).toBe(before);
    expect(JSON.stringify(other)).toBe(otherBefore);
  });
});

