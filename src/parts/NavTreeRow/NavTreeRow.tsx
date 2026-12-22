// NavTreeRow: one row of the menu. A row is a link. A section row can have a
// [+] / [-] button in front that opens and closes what is under it, and a
// number at its right edge. A row inside a section is drawn with a thin line
// that connects it to its section.
// Safe to change: the look in NavTreeRow.css. The [+] and [-] signs are in
// my-site/wording.yml (signs); the words read out by screen readers are in
// the same file (menu).
import type { JSX, ReactNode } from 'react';
import { Link } from '../../routing';
import { Glyph } from '../shared/Glyph';
import { VisuallyHidden } from '../shared/VisuallyHidden';
import type { LabelPiece } from '../NavTree/treeModel';
import './NavTreeRow.css';

export interface NavTreeRowProps {
  /** The id of the row's link in the page (the arrow keys look rows up by it). */
  id?: string;
  /** Where the row leads, in content form ("/igem", "/igem/igem-2025", "/about"). */
  to: string;
  /** A heading on that page. */
  hash?: string;
  label: string;
  /** The label cut into pieces, to show which part matches the filter. Left out: the plain label. */
  pieces?: readonly LabelPiece[];
  /** The number at the right edge ("2", or "1 of 2" while the filter is in use). Left out: none. */
  count?: string;
  /** Words for the number, for screen readers ("2 items"). */
  countLabel?: string;
  /** 0 = a section, 1 = something inside a section. */
  depth?: 0 | 1;
  /**
   * Given when the row has something under it. `open`: it is showing.
   * `onToggle` left out: the sign is drawn but cannot be pressed (the filter decides what is open).
   */
  branch?: { open: boolean; label: string; controls: string; onToggle?: () => void };
  /** The heading this row points to is the one in the address ("/about/#education"). */
  currentPlace?: boolean;
  /** The open page is somewhere under this row. */
  holdsCurrent?: boolean;
  /** The branch itself (a list), shown under the row. */
  children?: ReactNode;
}

export function NavTreeRow({
  id,
  to,
  hash,
  label,
  pieces,
  count,
  countLabel,
  depth = 0,
  branch,
  currentPlace = false,
  holdsCurrent = false,
  children,
}: NavTreeRowProps): JSX.Element {
  // Link marks the open page itself (aria-current="page"); a heading inside the open page is a "location".
  const place = currentPlace ? ({ 'aria-current': 'location' } as const) : {};
  return (
    <li className="nav-tree-row" data-depth={depth} data-holds-current={holdsCurrent ? '' : undefined} data-open={branch ? branch.open : undefined}>
      <div className="nav-tree-row__line">
        {depth === 1 ? null : branch?.onToggle ? (
          <button
            className="nav-tree-row__toggle"
            type="button"
            aria-expanded={branch.open}
            aria-controls={branch.controls}
            aria-label={branch.label}
            onClick={branch.onToggle}
          >
            <Glyph name={branch.open ? 'expanded' : 'collapsed'} />
          </button>
        ) : (
          <Glyph name={branch ? 'expanded' : 'leaf'} className="nav-tree-row__sign" />
        )}
        <Link id={id} className="nav-tree-row__link" to={to} hash={hash} title={label} {...place}>
          <span className="nav-tree-row__label">
            {pieces ? pieces.map((piece, index) => (piece.match ? <mark key={index}>{piece.text}</mark> : piece.text)) : label}
          </span>
          {count === undefined ? null : (
            <span className="nav-tree-row__count ui-meta">
              <span aria-hidden={countLabel === undefined ? undefined : true}>{count}</span>
              {countLabel === undefined ? null : <VisuallyHidden>{` ${countLabel}`}</VisuallyHidden>}
            </span>
          )}
        </Link>
      </div>
      {children}
    </li>
  );
}
