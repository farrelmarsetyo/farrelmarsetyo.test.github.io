// PageView: the About page and the Contact page, opened in the content column.
// Like an item: a Back link stays in the bar at the top, and the page's name
// is the heading above its text.
// About shows the text of my-site/pages/about.md and, when my-site/files holds
// a cv.pdf, a "Download CV" button above the text. Contact shows
// my-site/pages/contact.md and the links from my-site/settings.yml that are
// filled in. The "## headings" of About can be linked to (/about/#education).
// Safe to change: the look in PageView.css. Labels are in my-site/wording.yml
// (content). How the page's own text looks is in RightColumn/prose.css.
import { useId } from 'react';
import type { JSX } from 'react';
import { pages, sectionName, settings, site, wording } from '../../content';
import type { PageId } from '../../routing';
import { LinkList } from '../LinkList/LinkList';
import { BackLink } from '../shared/BackLink';
import { RichText } from '../shared/RichText';
import { RouteHeading } from '../shared/RouteHeading';
import './PageView.css';

export function PageView({ page }: { page: PageId }): JSX.Element {
  const content = page === 'about' ? pages.about : pages.contact;
  const cv = page === 'about' ? site.cv : null;
  const links = page === 'contact' ? settings.links : [];
  const linksId = useId();
  return (
    <article className="page-view">
      <div className="ui-bar right-column__bar">
        <BackLink to="/" />
      </div>
      <div className="page-view__body">
        <RouteHeading className="right-column__title">{content.title ?? sectionName(page)}</RouteHeading>
        {cv ? (
          <p className="page-view__actions">
            <a className="ui-button" href={cv.url} download={cv.fileName}>
              {wording.content.downloadCv}
            </a>
            <span className="page-view__file">{cv.fileName}</span>
          </p>
        ) : null}
        {content.html === '' ? null : <RichText className="page-view__text" html={content.html} />}
        {links.length === 0 ? null : (
          <section className="page-view__links">
            <h2 className="page-view__label" id={linksId}>
              {wording.content.links}
            </h2>
            <LinkList links={links} labelledBy={linksId} full />
          </section>
        )}
      </div>
    </article>
  );
}
