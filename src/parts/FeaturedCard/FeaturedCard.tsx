// FeaturedCard: one of the big cards at the top of the start page: the
// picture on top (when the item has one), then the title, a grey line with
// kind and date, and the summary. The whole card is one link to the item.
// Which items are featured, and in which order, is "featured" in
// my-site/settings.yml; "featured-count" says how many at most.
// Safe to change: the look in FeaturedCard.css.
import type { JSX } from 'react';
import { metaLine } from '../../content';
import type { SiteItem } from '../../content';
import { Link } from '../../routing';
import { ItemImage } from '../PlaceholderImage/PlaceholderImage';
import './FeaturedCard.css';

export function FeaturedCard({ item }: { item: SiteItem }): JSX.Element {
  return (
    <Link className="featured-card" to={item.path}>
      {/* No picture named: the card is text only, rather than a large empty frame.
          A picture that was named but could not be found keeps its place as a plate. */}
      {item.image ? (
        <span className="featured-card__media">
          <ItemImage image={item.image} shape="wide" mark={String(item.date.year)} decorative />
        </span>
      ) : null}
      <span className="featured-card__text">
        <span className="featured-card__title">{item.title}</span>
        <span className="featured-card__meta">{metaLine(item)}</span>
        {item.summary ? <span className="featured-card__summary">{item.summary}</span> : null}
      </span>
    </Link>
  );
}
