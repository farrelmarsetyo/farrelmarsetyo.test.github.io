// ThemeSwitch: three choices side by side at the bottom of the menu column:
// the same as the visitor's device, light, or dark. The choice is remembered
// in the visitor's browser. It works like a group of radio buttons: Tab
// reaches the chosen one, the arrow keys move the choice.
// Safe to change: the look in ThemeSwitch.css. The words are in
// my-site/wording.yml (theme); the colours of both themes and the theme new
// visitors get are in my-site/settings.yml.
import { useRef } from 'react';
import type { JSX, KeyboardEvent } from 'react';
import { wording } from '../../content';
import type { ThemeChoice } from '../../content';
import { themeCommands, themeStore } from '../../state/themeStore';
import { useStore } from '../../state/useStore';
import { VisuallyHidden } from '../shared/VisuallyHidden';
import '../shared/shared.css';
import './ThemeSwitch.css';
import { THEME_CHOICES, choiceForKey } from './themeKeys';

export interface ThemeSwitchViewProps {
  choice: ThemeChoice;
  onChoose(choice: ThemeChoice): void;
}

/** The switch itself, drawn from what it is given (ThemeSwitch below feeds it from the site's state). */
export function ThemeSwitchView({ choice, onChoose }: ThemeSwitchViewProps): JSX.Element {
  const group = useRef<HTMLDivElement>(null);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const next = choiceForKey(choice, event.key);
    if (next === null) return;
    event.preventDefault();
    onChoose(next);
    // As with radio buttons, the keyboard follows the choice.
    group.current?.querySelector<HTMLElement>(`[data-choice="${next}"]`)?.focus();
  };

  return (
    // eslint-disable-next-line jsx-a11y/interactive-supports-focus -- the radio buttons inside take the focus
    <div className="theme-switch" role="radiogroup" aria-label={wording.theme.label} ref={group} onKeyDown={onKeyDown}>
      {THEME_CHOICES.map((option) => (
        <button
          key={option}
          className="theme-switch__option"
          type="button"
          role="radio"
          aria-checked={choice === option}
          tabIndex={choice === option ? 0 : -1}
          data-choice={option}
          title={option === 'system' ? wording.theme.systemHint : undefined}
          onClick={() => onChoose(option)}
        >
          <span className="theme-switch__word">{wording.theme[option]}</span>
          {option === 'system' ? <VisuallyHidden>{` (${wording.theme.systemHint})`}</VisuallyHidden> : null}
        </button>
      ))}
    </div>
  );
}

export function ThemeSwitch(): JSX.Element {
  const choice = useStore(themeStore, (s) => s.choice);
  return <ThemeSwitchView choice={choice} onChoose={themeCommands.choose} />;
}
