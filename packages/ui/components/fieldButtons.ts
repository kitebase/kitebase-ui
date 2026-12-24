import type { ButtonNode, FieldButton, FormField } from './dataform.types';

/** The widgets with room for a button: the others have one of their own there. */
const HOSTS = new Set(['text', 'number']);

/** The buttons a field shows: none when it cannot be written. */
export function fieldButtons(field: FormField, widget: string, readonly: boolean): FieldButton[] {
  return readonly || !HOSTS.has(widget) ? [] : (field.buttons ?? []);
}

/** The button of a field as one of the layout, so that both run the same way. */
export function buttonOf(field: FormField, button: FieldButton): ButtonNode {
  return { ...button, type: 'button', id: `${field.name}.${button.id}` };
}

/** The room the buttons take inside the field. */
export function buttonsRoom(count: number): string {
  return `${count * 1.625}rem`;
}
