/**
 * useSheet: is the phone sheet up, and on which half?
 * Until the visitor opens or closes it, the address decides: a direct link to
 * an item or a page shows it at once (on the content), the start page shows
 * the protein. Server and browser agree on that, because both know the address.
 */
import { useRoute } from '../../routing';
import { layoutStore } from '../../state/layoutStore';
import type { SheetTab } from '../../state/layoutStore';
import { useStore } from '../../state/useStore';
import { whatIsShown } from './sheetLogic';

export function useSheet(): { open: boolean; tab: SheetTab } {
  const route = useRoute();
  const chosen = useStore(layoutStore, (s) => s.sheetOpen);
  const tab = useStore(layoutStore, (s) => s.sheetTab);
  return whatIsShown(route.kind === 'home', chosen, tab);
}
