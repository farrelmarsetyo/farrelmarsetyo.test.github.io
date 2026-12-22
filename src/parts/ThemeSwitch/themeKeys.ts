/**
 * themeKeys: which choice an arrow key leads to in the theme switch. The
 * three choices behave like radio buttons: Left and Up go to the one before,
 * Right and Down to the one after (round and round), Home and End to the
 * first and last. Any other key: null.
 */
import type { ThemeChoice } from '../../content';

/** The three choices, in the order they are drawn. */
export const THEME_CHOICES: readonly ThemeChoice[] = ['system', 'light', 'dark'];

export function choiceForKey(current: ThemeChoice, key: string): ThemeChoice | null {
  const index = THEME_CHOICES.indexOf(current);
  const count = THEME_CHOICES.length;
  switch (key) {
    case 'ArrowLeft':
    case 'ArrowUp':
      return THEME_CHOICES[(index - 1 + count) % count];
    case 'ArrowRight':
    case 'ArrowDown':
      return THEME_CHOICES[(index + 1) % count];
    case 'Home':
      return THEME_CHOICES[0];
    case 'End':
      return THEME_CHOICES[count - 1];
    default:
      return null;
  }
}
