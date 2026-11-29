import type { ListKind, SharedListSummary } from '@/api/types';
import type { Tone } from '@/constants/theme';
import type { Strings } from '@/i18n/ru';

// Each kind of list has its own colour, on the list of lists and on the list itself.
export const LIST_LOOK: Record<ListKind, { tone: Tone }> = {
  movies: { tone: 'sky' },
  places: { tone: 'mint' },
  gifts: { tone: 'pink' },
  custom: { tone: 'gold' },
};

export const LIST_KINDS: ListKind[] = ['movies', 'places', 'gifts', 'custom'];

// Pictures a couple picks for a list of their own.
export const LIST_EMOJIS = ['📝', '🍳', '📚', '🎵', '🛒', '🎮', '🏠', '✈️', '🎯', '💡'];

// A ready-made list keeps its name in the reader's language until the couple renames it.
export function listName(s: Strings, list: Pick<SharedListSummary, 'kind' | 'title'>) {
  return list.title ?? s.listKinds[list.kind];
}
