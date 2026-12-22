// ProjectCard: one item as a compact card in a list: a small square picture
// (or a plate with the year when there is none), the title, and a grey line
// with its kind and date. The whole card is one link to the item, so it can
// also be opened in a new tab.
// Safe to change: the look in ProjectCard.css. The grey line's pattern is
// "meta-line" in my-site/wording.yml (content).
import type { JSX } from 'react';
import { metaLine } from '../../content';
import type { SiteItem } from '../../content';
import { Link } from '../../routing';
import { ItemImage } from '../PlaceholderImage/PlaceholderImage';
import './ProjectCard.css';

export function ProjectCard({ item }: { item: SiteItem }): JSX.Element {
  return (
    <Link className="project-card" to={item.path}>
      {/* decorative: the title next to it already says what this is. */}
      <ItemImage image={item.image} shape="thumb" mark={String(item.date.year)} decorative />
      <span className="project-card__text">
        <span className="project-card__title">{item.title}</span>
        <span className="project-card__meta">{metaLine(item)}</span>
      </span>
    </Link>
  );
}
