// ContentBrowser: the cards of the content column. A search field stays at
// the top. Under it: the categories (All, and one per menu section that holds
// items, each with its number of items), then one line with how many items
// are listed and, on its right, the order they are in. Then the cards. On the
// start page the featured cards come first, then "Recent": every other item
// as a compact card, newest first (an item is not shown twice, once large and
// once small). On a section's page only that section's items show. Typing in
// the search field narrows the list as you type. A search, or another order,
// shows one plain list of every item that fits, the featured ones included,
// without the big cards.
// The categories are links: choosing one goes to that section's own address
// and keeps what was typed (their numbers say how many items match in each).
// Going to a list any other way (the menu, the search window) starts with an
// empty field; the browser's Back button brings the search back as it was.
// Safe to change: the look in ContentBrowser.css. Labels are in
// my-site/wording.yml (content). Which cards are featured is "featured" and
// "featured-count" in my-site/settings.yml.
import { useEffect, useId, useRef, useState } from 'react';
import type { JSX, MouseEvent } from 'react';
import { countLabel, featuredItems, fill, isItemSectionId, itemSearchText, sectionName, settings, typeName, visibleItems, visibleSections, wording } from '../../content';
import type { ItemSectionId, MenuSection, SiteItem } from '../../content';
import { Link, isPlainPress, useNavigation, useRoute } from '../../routing';
import { FeaturedCard } from '../FeaturedCard/FeaturedCard';
import { ProjectCard } from '../ProjectCard/ProjectCard';
import { Glyph } from '../shared/Glyph';
import { RouteHeading } from '../shared/RouteHeading';
import { VisuallyHidden } from '../shared/VisuallyHidden';
import { countBySection, filterItems, isOrder, orderItems, queryAfterNavigation, withoutFeatured } from './browse';
import type { Order } from './browse';
import './ContentBrowser.css';

export interface ContentBrowserProps {
  /** The section whose items to list. null = the start page: every item, with the featured cards on top. */
  section: ItemSectionId | null;
}

function isItemSection(entry: MenuSection): entry is MenuSection & { id: ItemSectionId } {
  return isItemSectionId(entry.id);
}

/**
 * What the visitor last typed and chose, for this visit only (nothing is
 * stored in the browser). It lets the list look the same when they come back
 * from an item with the Back button.
 */
const remembered: { query: string; order: Order } = { query: '', order: 'newest' };

const searchTexts = new WeakMap<SiteItem, string>();
function searchText(item: SiteItem): string {
  let text = searchTexts.get(item);
  if (text === undefined) {
    text = itemSearchText(item, typeName(item.type));
    searchTexts.set(item, text);
  }
  return text;
}

const ORDER_LABELS: Record<Order, () => string> = {
  newest: () => wording.content.sortNewest,
  oldest: () => wording.content.sortOldest,
  az: () => wording.content.sortAZ,
};

/** A press on one of the categories under the search field is on its way: the search stays as typed. */
let categoryPressed = false;
function keepSearch(event: MouseEvent<HTMLAnchorElement>): void {
  // Only a press that changes the list here (not one that opens a new tab).
  if (isPlainPress(event)) categoryPressed = true;
}

export function ContentBrowser({ section }: ContentBrowserProps): JSX.Element {
  const navigation = useNavigation();
  const path = useRoute().path;
  // Coming back with the browser's Back button: the search is as it was left.
  // Arriving any other way (a link, the menu, a fresh visit): an empty field.
  const [query, setQuery] = useState(() => queryAfterNavigation(remembered.query, navigation.kind, false));
  const [order, setOrder] = useState<Order>(() => remembered.order);
  useEffect(() => {
    remembered.query = query;
    remembered.order = order;
  }, [query, order]);

  // The same part stays on the page from one list to the next (start page ->
  // a section), so what was typed would stay too. It should only when the
  // visitor chose a category under the field, or came with Back or Forward.
  const shownPath = useRef(path);
  useEffect(() => {
    const fromCategory = categoryPressed;
    categoryPressed = false;
    if (shownPath.current === path) return;
    shownPath.current = path;
    setQuery((typed) => queryAfterNavigation(typed, navigation.kind, fromCategory));
  }, [path, navigation.kind, navigation.sequence]);

  const root = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const featuredId = useId();
  const listId = useId();

  const everything = visibleItems();
  const searching = query.trim() !== '';
  const found = filterItems(everything, query, searchText);
  const counts = countBySection(found);
  const inSection = orderItems(section === null ? found : found.filter((item) => item.section === section), order);
  // The start page as it opens: the featured cards, then "Recent" with the rest, newest first.
  // Anything else (a section, a search, another order) is one list of everything that fits,
  // without the big cards: no item is ever on the page twice.
  const recent = section === null && !searching && order === 'newest';
  const featured = recent ? featuredItems().slice(0, settings.featuredCount) : [];
  const list = recent ? withoutFeatured(inSection, featured) : inSection;
  // How many items this page lists, the big cards included.
  const count = countLabel(inSection.length);
  // With big cards above it the list has its own heading ("Recent"); otherwise the line with the count heads it.
  const listHasOwnHeading = featured.length > 0;
  const CountLine = listHasOwnHeading ? 'p' : 'h2';
  // The start page's heading carries the name of the person the site is about: it is what a search engine
  // reads as the page's main heading. A section's heading is the section's name.
  const title = section === null ? fill(wording.content.homeHeading, { name: settings.name, page: sectionName('home') }) : sectionName(section);

  const changeQuery = (text: string): void => {
    setQuery(text);
    // A new search starts at the top of its results.
    const scroller = root.current?.closest<HTMLElement>('[data-scroll-root]');
    if (scroller) scroller.scrollTop = 0;
  };
  const clear = (): void => {
    changeQuery('');
    field.current?.focus();
  };

  if (everything.length === 0) {
    return (
      <div className="content-browser" ref={root}>
        <RouteHeading className="visually-hidden">{title}</RouteHeading>
        <p className="content-browser__empty">{wording.content.nothingYet}</p>
      </div>
    );
  }

  return (
    <div className="content-browser" ref={root}>
      {/* The page's name, for screen readers and for the keyboard focus after navigation.
          On screen the category that is marked below says the same. */}
      <RouteHeading className="visually-hidden">{title}</RouteHeading>

      <div className="ui-bar right-column__bar content-browser__bar" role="search">
        <input
          ref={field}
          className="ui-input content-browser__field"
          type="search"
          value={query}
          placeholder={wording.content.searchPlaceholder}
          aria-label={wording.content.searchPlaceholder}
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="search"
          onChange={(event) => changeQuery(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Escape' || query === '') return;
            // The first Escape empties the field; it does not close anything around it.
            event.stopPropagation();
            changeQuery('');
          }}
        />
        {query === '' ? null : (
          <button className="content-browser__clear" type="button" aria-label={wording.content.clearSearch} title={wording.content.clearSearch} onClick={clear}>
            <Glyph name="close" />
          </button>
        )}
      </div>
      {/* Read out by screen readers while typing: how many items are left. */}
      <p className="visually-hidden" role="status">
        {!searching ? '' : list.length === 0 ? fill(wording.content.nothingFound, { query: query.trim() }) : countLabel(list.length)}
      </p>

      <div className="content-browser__body">
        <nav className="content-browser__categories" aria-label={wording.content.categories}>
          <ul>
            <li>
              <Link className="content-browser__category" to="/" onClick={keepSearch}>
                <span className="content-browser__category-name">{wording.content.allCategories}</span>
                <span className="content-browser__count" aria-hidden="true">
                  {found.length}
                </span>
                <VisuallyHidden>, {countLabel(found.length)}</VisuallyHidden>
              </Link>
            </li>
            {visibleSections()
              .filter(isItemSection)
              .map((entry) => {
                const count = counts.get(entry.id) ?? 0;
                return (
                  <li key={entry.id}>
                    <Link className="content-browser__category" to={entry.path} onClick={keepSearch}>
                      <span className="content-browser__category-name">{entry.name}</span>
                      <span className="content-browser__count" aria-hidden="true">
                        {count}
                      </span>
                      <VisuallyHidden>, {countLabel(count)}</VisuallyHidden>
                    </Link>
                  </li>
                );
              })}
          </ul>
        </nav>

        {/* How many items, and the order: always in sight, above the cards. */}
        <div className="content-browser__head">
          <CountLine className="content-browser__label" id={listHasOwnHeading ? undefined : listId}>
            {count}
          </CountLine>
          <label className="content-browser__order">
            <VisuallyHidden>{wording.content.sortLabel}</VisuallyHidden>
            <select
              value={order}
              onChange={(event) => {
                if (isOrder(event.currentTarget.value)) setOrder(event.currentTarget.value);
              }}
            >
              {(Object.keys(ORDER_LABELS) as Order[]).map((value) => (
                <option key={value} value={value}>
                  {ORDER_LABELS[value]()}
                </option>
              ))}
            </select>
          </label>
        </div>

        {featured.length === 0 ? null : (
          <section className="content-browser__group" aria-labelledby={featuredId}>
            <h2 className="content-browser__label" id={featuredId}>
              {wording.content.featured}
            </h2>
            <ul className="content-browser__featured">
              {featured.map((item) => (
                <li key={item.slug}>
                  <FeaturedCard item={item} />
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Every item is already a featured card: nothing is left to list under them. */}
        {list.length === 0 && featured.length > 0 ? null : (
          <section className={listHasOwnHeading ? 'content-browser__group' : 'content-browser__group content-browser__group--under-head'} aria-labelledby={listId}>
            {listHasOwnHeading ? (
              <h2 className="content-browser__label" id={listId}>
                {wording.content.recent}
              </h2>
            ) : null}
            {list.length === 0 ? (
              <div className="content-browser__empty">
                <p>{searching ? fill(wording.content.nothingFound, { query: query.trim() }) : wording.content.nothingYet}</p>
                {searching ? (
                  <button className="ui-button" type="button" onClick={clear}>
                    {wording.content.clearSearch}
                  </button>
                ) : null}
              </div>
            ) : (
              <ul className="content-browser__list">
                {list.map((item) => (
                  <li key={item.slug}>
                    <ProjectCard item={item} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
