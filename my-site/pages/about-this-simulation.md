---
title: About this simulation
---

The protein in the middle of this site is not a recorded animation. It is a small physics simulation that runs in your browser while you watch.

## What the model is

It is a simplified model of a protein, known as a Gō model, with one bead per residue. Each residue (amino acid) is a single bead, placed where that residue's central carbon atom sits, and the beads are joined into a chain. A real protein has thousands of atoms and is surrounded by water. None of that detail is here.

## What it can't do

The model is built from the known final structure. It starts from a structure that was solved by experiment, notes which residues touch each other in it, and makes exactly those pairs attract. The chain is pulled towards a shape that was known in advance.

So it does not predict how a protein folds from its sequence, and it can't tell you the shape of a protein nobody has solved. What it shows is how a chain can find a known shape through random thermal motion.

## Time is not real time

The steps of the simulation don't stand for seconds or microseconds. A fold that takes a few seconds on your screen says nothing about how long the real protein takes, so please don't read speeds off it.

## Heat

The heat slider sets how hard the beads are shaken at random. When it is low, the folded shape holds. When it is high, the chain falls apart. The scale is the model's own and is not in degrees.

When the chain has come together, the site cools it a little and checks that the fold holds. While that check runs, the status reads "Checking the fold". "Folded" appears only once the check has passed. If the check fails, the site warms the chain up and checks again. If it fails a second time, the site heats the chain until it falls apart and lets it fold again from the start; the status then reads "The fold did not hold. Starting over". The site does this by changing the heat and nothing else. Nothing steers the chain towards its folded shape.

Once a fold has been checked and left alone, the folded chain is played more slowly. It is the same simulation with fewer steps per second.

## Pulling on the chain

Dragging a residue pulls on that one bead with a spring. Nothing else is moved, and nothing pushes the chain back towards its folded shape except the model itself. While you hold a bead the simulated surroundings are made thicker (more friction), so the chain stretches instead of being towed along, and the picture keeps the chain in the middle.

## Fold it yourself

The game changes the model so that there is something for you to do. The attractions are turned down to a tenth, so the chain cannot finish alone. A pair you hold together locks: it attracts two and a half times more strongly than usual until it is pulled apart. Your spring is one and a half times stiffer, and the larger proteins move more slowly than when they fold by themselves. On the two larger proteins the end of your spring also stays where you put it, and the surroundings are not made thicker while you hold a bead.

## The numbers on screen

**% folded** is the share of the contacts in the real structure that are formed at this moment. At 100% every pair of residues that touches in the real structure is touching in the model. A stretched-out chain is close to 0%.

**RMSD** (root-mean-square deviation) is the typical distance between each bead and the place it has in the real structure, after the two shapes are laid over each other as well as they will go. It is given in ångströms (Å). One ångström is a ten-millionth of a millimetre. The smaller the number, the closer the model is to the real structure.

## Folding a structure from the viewer

"Fold this one" in View mode builds the same kind of model from the structure you are looking at, in your browser. It works for a single protein chain of 10 to 120 residues with no residues missing from the middle of the chain. If the entry gives no position for the first or the last residue, the model leaves that residue out, so the fold view can count one or two residues fewer than the viewer. The list at the end of this window says so for each protein it applies to.

The four proteins that come with this site have settings (the temperatures, and how long a fold usually takes) that were measured for each of them. For a structure you bring over from the viewer, those settings are estimated automatically from its length and its number of contacts, and nobody has checked them by hand.

In a test of 31 small proteins with estimated settings, 28 folded to their real shape in every one of ten runs, usually in under half a minute. One more passed the site's own check in all ten runs, but a loose end kept it further from the real structure in most of them. One folded in nine runs out of ten, and one in only two. So some proteins fold slowly here or not at all, and the site says so when a fold has not finished after about a minute (a minute and a half on a slow device). That is a limit of this simple model and its automatic settings. It says nothing about the real protein.

"Fold it yourself" is not offered for these proteins, because the game was only tuned on the four that come with the site.

## The structures

Each protein here comes from an entry in the Protein Data Bank. The entries used are listed below.
