// NotFound: shown in the content column when the address leads nowhere (a
// mistyped link, a page that was renamed). The protein keeps running and the
// menu still works.
// Safe to change: the look in NotFound.css. The words are in
// my-site/wording.yml (content: page-not-found, page-not-found-text, go-home);
// the button names the Home section as the menu does.
import type { JSX } from 'react';
import { fill, sectionName, wording } from '../../content';
import { Link } from '../../routing';
import { RouteHeading } from '../shared/RouteHeading';
import './NotFound.css';

export function NotFound(): JSX.Element {
  return (
    <div className="not-found">
      <header className="ui-bar right-column__bar right-column__bar--title">
        <RouteHeading className="right-column__title">{wording.content.pageNotFound}</RouteHeading>
      </header>
      <div className="not-found__body">
        <p className="not-found__text">{wording.content.pageNotFoundText}</p>
        <p className="not-found__actions">
          <Link className="ui-button" to="/">
            {fill(wording.content.goHome, { home: sectionName('home') })}
          </Link>
        </p>
      </div>
    </div>
  );
}
