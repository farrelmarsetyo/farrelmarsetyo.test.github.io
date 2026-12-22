/**
 * foldWording.ts: every word Fold mode shows or reads aloud, in one place.
 *
 * Farrel: these will move to my-site/wording.yml (Milestone 3). Until then this
 * is the only file with Fold mode text. Safe to change: anything between the
 * quotes. Keep the {curly} placeholders: they are filled in by the site
 * (for example {percent} becomes 87).
 *
 * No other file in src/protein, src/parts or src/state may contain interface text.
 */

export interface FoldWording {
  stage: {
    /** Name of the canvas for screen readers. */
    label: string;
    /** Longer description for screen readers. {name} = protein name, {n} = number of residues. */
    description: string;
    /** How to use the keyboard on the canvas. */
    keyboardHelp: string;
    /** Shown while the 3D code or the protein is loading. */
    loading: string;
    /** Shown instead of the live view when the browser has no WebGL. */
    noWebgl: string;
    /** Shown when the 3D view could not be loaded at all. */
    failed: string;
    /** Shown when one protein could not be loaded (the 3D view itself works). */
    proteinFailed: string;
    /** Label next to a residue under the pointer. {name} = residue name, {number} = its number. */
    residue: string;
    /** Reduced motion: the button that starts the folding. */
    playFolding: string;
    /** Read aloud for the still picture of the folded protein. {name} = protein name, {n} = number of residues. */
    pictureLabel: string;
  };
  controls: {
    heat: string;
    unfold: string;
    refold: string;
    pause: string;
    resume: string;
    resetView: string;
    protein: string;
    /** One protein in the picker. {name}, {id} = PDB id, {n} = residues. */
    proteinOption: string;
    /** Second line of a protein in the list. {id} = PDB id, {n} = residues. */
    proteinDetail: string;
    /** Name of the whole group of controls for screen readers. */
    label: string;
    /** The two ends of the heat slider. */
    heatCold: string;
    heatHot: string;
    /** How a screen reader reads the heat slider's position. {value} = 0..100. */
    heatValue: string;
    /** Name of the protein button for screen readers. {protein} = the proteinOption text above. */
    proteinShown: string;
    /** Small screens: the button that opens the rest of the controls, and the name of that pop-up. */
    more: string;
    moreLabel: string;
  };
  readout: {
    /** {percent} = whole number 0..100. */
    percentFolded: string;
    /** {value} = RMSD in Å with one decimal. */
    rmsd: string;
    /** Shown instead of a number before the first measurement. */
    none: string;
    /** Name of the readout for screen readers. */
    label: string;
    /** Read aloud when the chain starts doing something else. {phase} = one of the phase words below, {percent} = 0..100. */
    announce: string;
  };
  /** One short word or two for what the chain is doing. */
  phase: {
    loading: string;
    still: string;
    folding: string;
    folded: string;
    unfolding: string;
    unfolded: string;
    pulling: string;
    challenge: string;
    won: string;
    error: string;
  };
  challenge: {
    start: string;
    stop: string;
    /** {time} = elapsed time such as 1:07. */
    elapsed: string;
    /** {time} = winning time. */
    won: string;
    /** {time} = best time so far for this protein. */
    best: string;
    /** One line telling the player what to do. */
    instruction: string;
    /** How many pairs the player has locked so far. {count} = a whole number. */
    locked: string;
    /** Next to the mark on the progress bar. {percent} = the share needed to win. */
    goal: string;
    /** Shown after a win that beat the previous best time. */
    newBest: string;
    /** After a win: play once more, or go back to watching. */
    again: string;
    done: string;
  };
  about: {
    title: string;
    /** Paragraphs, in order. */
    body: string[];
    /** Heading and sentences on what pulling and the game change in the simulation. */
    handsTitle: string;
    hands: string[];
    /** {id} = PDB id, {citation} = the entry's own primary citation. */
    source: string;
    close: string;
    /** Heading and sentences explaining the two numbers of the readout. */
    measuresTitle: string;
    measures: string[];
    /** Heading above the list of structures. Their titles and citations are copied from the PDB entries, not written here. */
    sourcesTitle: string;
    /** Shown while the list is being fetched. */
    sourcesLoading: string;
    /** Link to the entry on rcsb.org. {id} = PDB id. */
    pdbLink: string;
    /** Link to the paper. {doi} = its DOI. */
    doiLink: string;
    /** The addresses those two links open. {id} = PDB id, {doi} = DOI. */
    pdbUrl: string;
    doiUrl: string;
  };
}

export const foldWording: FoldWording = {
  stage: {
    label: 'Folding simulation',
    description:
      'A live simulation of {name}: a chain of {n} beads, one per amino acid, folding into its known shape.',
    keyboardHelp: 'Arrow keys turn the protein. Plus and minus zoom in and out. 0 or Home resets the view. Escape lets go of a residue.',
    loading: 'Loading the protein…',
    noWebgl: 'This browser cannot show the live 3D view.',
    failed: 'The 3D view could not be loaded. Check the connection and reload the page.',
    proteinFailed: 'This protein could not be loaded. Check the connection and choose it again.',
    residue: '{name} {number}',
    playFolding: 'Play folding',
    pictureLabel: 'Drawing of {name} in its folded shape: a chain of {n} amino acids.',
  },
  controls: {
    heat: 'Heat',
    unfold: 'Unfold',
    refold: 'Fold again',
    pause: 'Pause',
    resume: 'Resume',
    resetView: 'Reset view',
    protein: 'Protein',
    proteinOption: '{name} ({id}, {n} residues)',
    proteinDetail: '{id} · {n} residues',
    label: 'Folding controls',
    heatCold: 'cold',
    heatHot: 'hot',
    heatValue: '{value} out of 100',
    proteinShown: 'Protein: {protein}',
    more: 'More',
    moreLabel: 'More controls',
  },
  readout: {
    percentFolded: '{percent}% folded',
    rmsd: 'RMSD {value} Å',
    none: '–',
    label: 'How folded the protein is',
    announce: '{phase}. {percent}% folded.',
  },
  phase: {
    loading: 'Loading',
    still: 'Folded',
    folding: 'Folding',
    folded: 'Folded',
    unfolding: 'Unfolding',
    unfolded: 'Unfolded',
    pulling: 'Pulling',
    challenge: 'Your turn',
    won: 'You folded it',
    error: 'Not running',
  },
  challenge: {
    start: 'Fold it yourself',
    stop: 'Stop',
    elapsed: 'Time {time}',
    won: 'Folded in {time}',
    best: 'Best {time}',
    instruction: 'Drag the two ringed ends of a dashed line together and hold them: the pair locks. The clock starts with your first pull.',
    locked: 'Pairs locked: {count}',
    goal: 'Goal {percent}%',
    newBest: 'New best',
    again: 'Try again',
    done: 'Done',
  },
  about: {
    title: 'About this simulation',
    body: [
      'This is a real simulation running in your browser, but a simplified one. There is one bead per residue (one per amino acid), so side chains and water are left out.',
      'The model is built from the known final structure: beads that touch in the folded protein attract each other. It shows how a chain can find that shape. It does not predict folding from the sequence.',
      'Time in the simulation is not real time. Nothing here tells you how fast the real protein folds.',
    ],
    handsTitle: 'What your hands change',
    hands: [
      'Dragging a residue pulls on that one bead with a spring. Nothing else is moved, and nothing pushes the chain back towards its folded shape except the model itself. While you hold a bead the simulated surroundings are made thicker (more friction), so the chain stretches instead of being towed along, and the picture keeps the chain in the middle.',
      'The heat slider sets the temperature of the simulation. Once a fold has been checked and left alone, the folded chain is played more slowly; it is the same simulation with fewer steps per second.',
      'Fold it yourself changes the model so that there is something for you to do. The attractions are turned down to a tenth, so the chain cannot finish alone. A pair you hold together locks: it attracts two and a half times more strongly than usual until it is pulled apart. Your spring is one and a half times stiffer, and the larger proteins move more slowly than when they fold by themselves. On the two larger proteins the end of your spring also stays where you put it, and the surroundings are not made thicker while you hold a bead.',
    ],
    source: 'Structure: PDB entry {id}. {citation}',
    close: 'Close',
    measuresTitle: 'What the numbers mean',
    measures: [
      '% folded counts how many of the bead pairs that touch in the finished structure are touching right now.',
      'RMSD is how far, on average, a bead is from its place in the finished structure once the two shapes are laid over each other as closely as possible. It is given in ångströms (1\u00a0Å is a ten-millionth of a millimetre).',
    ],
    sourcesTitle: 'Where the structures come from',
    sourcesLoading: 'Loading the references…',
    pdbLink: 'PDB entry {id}',
    doiLink: 'DOI {doi}',
    pdbUrl: 'https://www.rcsb.org/structure/{id}',
    doiUrl: 'https://doi.org/{doi}',
  },
};

/** Fill the {placeholders} of a wording string: fillWording('{percent}% folded', { percent: 87 }). */
export function fillWording(template: string, values: Readonly<Record<string, string | number>>): string {
  return template.replace(/\{(\w+)\}/g, (whole, key: string) => (key in values ? String(values[key]) : whole));
}

/** 67000 ms -> "1:07". */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const seconds = total % 60;
  return `${Math.floor(total / 60)}:${seconds < 10 ? '0' : ''}${seconds}`;
}
