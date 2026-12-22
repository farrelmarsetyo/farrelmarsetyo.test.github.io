// ItemDetail: one project, publication, talk or award, opened in the content
// column. A Back link stays at the top. Under it: the kind and date, the
// title, the summary, the picture, the facts (role, authors, where it was
// published), the text, and the links. Whatever the item's file leaves out is
// simply not shown. An item with a PDB id ("pdbId:" in its file) also offers
// "Show structure": it opens that entry in the molecule viewer in the middle.
// Safe to change: the look in ItemDetail.css. Labels are in
// my-site/wording.yml (content); the item's own words are in its file in my-site/.
import { useId } from 'react';
import type { JSX } from 'react';
import { metaLine, section, wording } from '../../content';
import type { SiteItem } from '../../content';
import { Link, VIEW_MODE_AVAILABLE } from '../../routing';
import { LinkList } from '../LinkList/LinkList';
import { ItemImage } from '../PlaceholderImage/PlaceholderImage';
import { BackLink } from '../shared/BackLink';
import { RichText } from '../shared/RichText';
import { RouteHeading } from '../shared/RouteHeading';
import './ItemDetail.css';

/** The facts of an item that are filled in, with their labels, in the order shown. */
export function factsOf(item: SiteItem): [label: string, value: string][] {
  const all: [string, string | null][] = [
    [wording.content.role, item.role],
    [wording.content.authors, item.authors],
    [wording.content.venue, item.venue],
  ];
  return all.filter((fact): fact is [string, string] => fact[1] !== null && fact[1].trim() !== '');
}

export interface ItemDetailProps {
  item: SiteItem;
  /** Offer "Show structure" for an item with a PDB id. Default: yes, as long as the molecule viewer is on the site. */
  structureButton?: boolean;
}

export function ItemDetail({ item, structureButton = VIEW_MODE_AVAILABLE }: ItemDetailProps): JSX.Element {
  const parent = section(item.section)?.path ?? '/';
  const facts = factsOf(item);
  const linksId = useId();

  return (
    <article className="item-detail">
      <div className="ui-bar right-column__bar">
        <BackLink to={parent} />
      </div>

      <div className="item-detail__body">
        <header className="item-detail__head">
          <p className="item-detail__meta">{metaLine(item)}</p>
          <RouteHeading className="right-column__title">{item.title}</RouteHeading>
          {item.summary ? <p className="item-detail__summary">{item.summary}</p> : null}
        </header>

        {/* A picture described only by the item's own title is not read out a second time. */}
        {item.image ? <ItemImage image={item.image} shape="full" mark={String(item.date.year)} decorative={item.image.alt.trim() === item.title} eager /> : null}

        {facts.length === 0 ? null : (
          <dl className="item-detail__facts">
            {facts.map(([name, value]) => (
              <div className="item-detail__fact" key={name}>
                <dt>{name}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        )}

        {item.pdbId === null || !structureButton ? null : (
          <p className="item-detail__actions">
            {/* The same page with ?view=<PDB id>: the molecule viewer in the middle column. */}
            <Link className="ui-button item-detail__structure" to={item.path} view={item.pdbId}>
              {wording.content.showStructure}
              <span className="item-detail__pdb">{item.pdbId}</span>
            </Link>
          </p>
        )}

        {item.html === '' ? null : <RichText className="item-detail__text" html={item.html} />}

        {item.links.length === 0 ? null : (
          <section className="item-detail__links">
            <h2 className="item-detail__label" id={linksId}>
              {wording.content.links}
            </h2>
            <LinkList links={item.links} labelledBy={linksId} />
          </section>
        )}
      </div>
    </article>
  );
}
