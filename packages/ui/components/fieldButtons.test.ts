import { describe, expect, it } from 'vitest';
import { buttonOf, buttonsRoom, fieldButtons } from './fieldButtons';

const today = { id: 'today', label: 'Rate of the day', endpoint: 'rate_today', proposal: true };
const field = { name: 'rate', buttons: [today, { ...today, id: 'other' }] };

describe('the buttons inside a field', () => {
  it('are on text and number fields, in the order declared', () => {
    for (const widget of ['text', 'number']) {
      expect(fieldButtons(field, widget, false).map((b) => b.id)).toEqual(['today', 'other']);
    }
  });

  it('are not on a field that has its own, or that cannot be written', () => {
    expect(fieldButtons(field, 'fk', false)).toEqual([]);
    expect(fieldButtons(field, 'date', false)).toEqual([]);
    expect(fieldButtons(field, 'text', true)).toEqual([]);
    expect(fieldButtons({ name: 'rate' }, 'text', false)).toEqual([]);
  });

  it('run as those of the layout, each with a key of its own in the form', () => {
    expect(buttonOf(field, today)).toEqual({ ...today, type: 'button', id: 'rate.today' });
  });

  it('take room one by one', () => {
    expect(buttonsRoom(2)).toBe('3.25rem');
  });
});
