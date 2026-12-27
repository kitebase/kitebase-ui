/**
 * Who holds changes not saved yet, and in which frames of a stack: asked before
 * a frame is left by a gesture that is not the form's own Cancel.
 *
 * A form names every frame it is inside of, the outer ones included, so closing
 * an outer frame finds it even through a stack nested in a page.
 */
import { msgbox } from '../components/msgbox.svelte';
import { _ } from '../i18n';

/** Context key: the ids of the frames around a component, the outermost first. */
export const FRAMES = 'kb:frames';

const holders = new Map<() => boolean, string[]>();

/** Register a form; the answer takes it off (on destroy). */
export function holdUnsaved(frames: string[], unsaved: () => boolean): () => void {
  holders.set(unsaved, frames);
  return () => { holders.delete(unsaved); };
}

export function hasUnsaved(frames: string[]): boolean {
  return [...holders].some(([unsaved, at]) => at.some((id) => frames.includes(id)) && unsaved());
}

// One question at a time: Back pressed again while it is asked is not an answer.
let asking = false;

/** True when these frames may close: nothing to lose, or the person says so. */
export async function mayLeave(frames: string[]): Promise<boolean> {
  if (asking) return false;
  if (!hasUnsaved(frames)) return true;
  asking = true;
  try {
    return await msgbox.confirm(_('The changes to this record will be lost.'), _('Unsaved changes'),
      { confirm: _('Discard changes'), cancel: _('Keep editing'), danger: true });
  } finally {
    asking = false;
  }
}
