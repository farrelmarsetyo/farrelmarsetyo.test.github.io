// VisuallyHidden: words that a screen reader reads but the eye does not see.
// Use it for the label of a button that shows only a sign such as [+], and for
// "opens in a new tab" after a link to another website.
// Safe to change: nothing (the hiding itself is the class .visually-hidden in shared.css).
import type { JSX, ReactNode } from 'react';
import './shared.css';

export function VisuallyHidden({ children }: { children: ReactNode }): JSX.Element {
  return <span className="visually-hidden">{children}</span>;
}
