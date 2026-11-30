import type { ListKind, SharedListSummary } from '@/api/types';
import type { Tone } from '@/constants/theme';
import type { Strings } from '@/i18n/ru';

// Each kind of list has its own colour and picture, on the list of lists and on the list itself.
export const LIST_LOOK: Record<ListKind, { tone: Tone; emoji: string }> = {
  shopping: { tone: 'coral', emoji: '🛒' },
  home: { tone: 'lavender', emoji: '🏠' },
  movies: { tone: 'sky', emoji: '🎬' },
  places: { tone: 'mint', emoji: '📍' },
  gifts: { tone: 'pink', emoji: '🎁' },
  custom: { tone: 'gold', emoji: '📝' },
};

// Everyday lists first: they are the ones a couple opens most.
export const LIST_KINDS: ListKind[] = ['shopping', 'home', 'movies', 'places', 'gifts', 'custom'];

// Pictures a couple picks for a list of their own.
export const LIST_EMOJIS = ['📝', '🍳', '📚', '🎵', '🎮', '✈️', '🎯', '💡', '🐾', '💊'];

// A ready-made list keeps its name in the reader's language until the couple renames it.
export function listName(s: Strings, list: Pick<SharedListSummary, 'kind' | 'title'>) {
  return list.title ?? s.listKinds[list.kind];
}
