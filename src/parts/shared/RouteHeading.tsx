// RouteHeading: the heading of what the content column shows (an item's
// title, "About", "Page not found"). After every navigation the keyboard focus
// moves here, so a screen reader reads the new page's name and Tab continues
// from the top of the new content. Exactly one must be on screen at a time.
// Safe to change: the look, through className.
import type { JSX, ReactNode } from 'react';

export interface RouteHeadingProps {
  children: ReactNode;
  className?: string;
  /** Heading level. The content column's main heading is 1. */
  level?: 1 | 2;
}

/** The attribute the shell looks for when it moves focus after navigation. */
export const ROUTE_FOCUS_ATTRIBUTE = 'data-route-focus';

export function RouteHeading({ children, className, level = 1 }: RouteHeadingProps): JSX.Element {
  const Tag = level === 1 ? 'h1' : 'h2';
  return (
    <Tag className={className} tabIndex={-1} {...{ [ROUTE_FOCUS_ATTRIBUTE]: '' }}>
      {children}
    </Tag>
  );
}
