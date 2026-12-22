// Developer test page for Fold mode (fold-test.html). Not part of the public site.
// Farrel: you do not need to open this file.
//
// It imitates where things will sit in the real site: the protein fills the
// main area with only the readout laid over it, a 330px panel on the right
// holds stand-in content with the controls pinned at its bottom, and under
// 900px wide the controls become a bar at the bottom.
//
//   /fold-test.html            the live view
//   /fold-test.html?static=1   what a browser without WebGL gets: the still drawing and the reason
//   /fold-test.html?idle=4000  unfold and refold after 4 s without input (the site waits longer)
import { StrictMode, useEffect, useState } from 'react';
import type { JSX } from 'react';
import { createRoot } from 'react-dom/client';
import { FoldControls } from '../parts/FoldControls/FoldControls';
import { FoldReadout } from '../parts/FoldReadout/FoldReadout';
import { ProteinStage, configureProteinStage, peekProteinStage } from '../parts/ProteinStage/ProteinStage';
import { proteinCommands, proteinStore } from '../state/proteinStore';
// The spacing steps and the focus ring the parts expect (the site loads this through the Shell).
import '../parts/shared/base.css';
import './fold-test.css';

// Words that exist only on this developer page (Fold mode's own words are in foldWording.ts).
const PAGE = {
  title: 'Fold mode test page',
  note: 'Developer page. Not linked from the site.',
  light: 'Light',
  dark: 'Dark',
  theme: 'Theme',
  standIn: [
    'Stand-in for the right column. In the site this is where a project, a publication or the About page is read.',
    'The controls below stay pinned to the bottom of the column while this text scrolls.',
    'Lorem ipsum dolor sit amet, consectetur adipiscing elit. Integer nec odio. Praesent libero. Sed cursus ante dapibus diam. Sed nisi. Nulla quis sem at nibh elementum imperdiet.',
    'Duis sagittis ipsum. Praesent mauris. Fusce nec tellus sed augue semper porta. Mauris massa. Vestibulum lacinia arcu eget nulla.',
    'Class aptent taciti sociosqu ad litora torquent per conubia nostra, per inceptos himenaeos. Curabitur sodales ligula in libero.',
  ],
} as const;

/** Under this width the controls are a bar at the bottom (the same number is in fold-test.css). */
const NARROW = '(max-width: 899px)';
const QUERY = new URLSearchParams(window.location.search);
const STATIC = QUERY.has('static');
// ?idle=4000: the protein unfolds and refolds after 4 s without input instead of the site's usual wait (for the checks).
const IDLE_MS = Number(QUERY.get('idle'));
configureProteinStage({ idleMs: Number.isFinite(IDLE_MS) && IDLE_MS > 0 ? IDLE_MS : undefined, withoutWebgl: STATIC });

type Theme = 'light' | 'dark';

function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW).matches);
  useEffect(() => {
    const query = window.matchMedia(NARROW);
    const onChange = (): void => setNarrow(query.matches);
    onChange();
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return narrow;
}

function ThemeButton({ theme, onToggle }: { theme: Theme; onToggle(): void }): JSX.Element {
  return (
    <button className="ft-theme" type="button" onClick={onToggle} aria-label={PAGE.theme}>
      {theme === 'light' ? PAGE.dark : PAGE.light}
    </button>
  );
}

function App(): JSX.Element {
  const [theme, setTheme] = useState<Theme>('light');
  const narrow = useNarrow();
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  const toggleTheme = (): void => setTheme(theme === 'light' ? 'dark' : 'light');

  return (
    <div className="ft-page">
      <main className="ft-stage">
        <ProteinStage />
        <div className="ft-overlay">
          <FoldReadout />
        </div>
        {narrow ? (
          <div className="ft-corner">
            <ThemeButton theme={theme} onToggle={toggleTheme} />
          </div>
        ) : null}
      </main>
      {narrow ? (
        <FoldControls variant="bar" />
      ) : (
        <aside className="ft-panel">
          <header className="ft-head">
            <div>
              <strong>{PAGE.title}</strong>
              <p>{PAGE.note}</p>
            </div>
            <ThemeButton theme={theme} onToggle={toggleTheme} />
          </header>
          <div className="ft-stand-in">
            {PAGE.standIn.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
          </div>
          <div className="ft-pinned">
            <FoldControls variant="panel" />
          </div>
        </aside>
      )}
    </div>
  );
}

// What the Playwright checks read and drive.
declare global {
  interface Window {
    foldTest: {
      store: typeof proteinStore;
      commands: typeof proteinCommands;
      stage: typeof peekProteinStage;
    };
  }
}
window.foldTest = { store: proteinStore, commands: proteinCommands, stage: peekProteinStage };

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
