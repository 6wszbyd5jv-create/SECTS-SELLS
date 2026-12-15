# 'Sects Sells: design plan

(Earlier names: Brood Brawl, Big Bet Bugs. 'Sects Sells is the name for all of development.)

The goal: Horsey Game-level fun. Breed bugs, mostly fail to get them to do what you want, find weird
traits, and discover where each trait is useful (fights, races, pulling weight, sumo).

## Done so far
- Physics bugs with genetic body plans: segments, every leg its own gene, an orderly gait, wobbly weapons.
- Body-part genes: head (jaws, mandibles, horns by size and count, stag, plate, sprayer), arms (mantis, pincers),
  a feature per segment (spikes, armor, hairs, wings on the thorax; web, stinger, acid butt, scorpion tail on the tail).
- One-hit kills (damage and hearts code kept in case we go back). Armor pops after one hit and regrows overnight.
- Movement styles, aggression, defensive reflexes, grabs that carry the victim to the mouth.
- Screens: Terrarium, Shop, Arena, Sandbox. Your bugs are docked at the side.
- Pro brackets (Local, Regional, Nationals) bred by arena generations in the background. Bet on pro fights,
  buy pro winners, or enter your own bug blind (no betting on it).
- Selling turns a bug into food. Six tank gear items shape every egg.

## Build order (as of 13 Nov)
1. Butt split (fanning Acid Butt, lobbing Bombardier, inherited range) and an arm size gene.
2. **Species roster redesign** (below). It comes before the events because sumo, races and pulling should be
   tuned against real species, not random part piles.
3. Sumo. 4. Races (open track and lanes). 5. Weight pulling. 6. Economy (stud fees, upgrades), catching zone.

## Species roster: built 14 Nov
- 22 species in data/species.json (body, parts, movement, reflex, temper, stats, natural color).
  `?roster` shows a lineup of all of them; `?speciessim=N` runs N 6-bug purebred brawls and prints win rates.
- Ancestry is tracked on every bug. Purebreds can't enter the arena. Starters: Cockroach, Ant Guard, Grasshopper.
  The bug catcher sells purebreds (sometimes a pricier hybrid). Pros are bred in the background from purebreds, so all are hybrids.
- The old jousting horn is now the Assassin Bug's **Needle Nose** (thinner art). New: Rhino Horn (lifts and flips,
  gores a flipped bug), Snap Jaws (one big snap, 3.5 s reset, sometimes mistimed), Acid Butt (a fan of poison
  backward), Bombardier Butt (a lobbed mortar that lands a bit off target), Rear Pincers (hold behind and pinch),
  Glow Lantern (flash that stuns nearby bugs).
- Behaviors: Kicker reflex (scaled by the new Hind legs gene, which also powers hops), Lurker (mantis stalks),
  Flutterer (bee and wasp), Crawler (caterpillars). Every bug moves in on a foe that is down.
- One shared knockdown timer for flips, webs, flashes and rear holds: 3 s base, plus size difference, plus -1 to +3 s.
- Anatomy and behavior already inherit separately (movement and reflex are their own genes, apart from parts),
  so odd mixes like grabbing arms on a bug that never approaches happen naturally.
- Purebred brawl win rates after tuning (1.00 = average): Scorpion, Spiny Caterpillar and Centipede about 2;
  Mantis, Grasshopper and Trap-Jaw Ant about 0.2. Intended: purebreds are uneven, and the weak fighters should
  shine in races and sumo.
- Later: an arm size gene; a weta-style kick only from the back legs; webs could slow instead of stopping.

## Sumo: built 14 Nov
- Arena screen has Fights / Sumo tabs. Sumo: a ring on open sand, 40 s. Out of the ring (body middle past the
  rope) loses; standing on a flipped foe for 0.6 s pins it. On time: closest to the middle wins.
- Foam pads: no kills, no lost legs or popped armor, spikes don't break. Weapons shove (horns, rhino horns and
  stag pincers shove hardest and can still flip), grabbers still grab and drag, bombs and kicks still knock back.
- Pushing power = strength times legs on the ground. Bugs steer away from the rope like a wall (Ant March bugs
  don't, and sometimes walk right out).
- Each day: one bout of two random hybrids to bet on, and one entry of a fed hybrid (free, wins 2 food).
  No sumo pros yet.
- Purebred sumo win rates (`?speciessim=500&sumo`): Rhino Beetle, Weta and Stick Insect best; Flea, Trap-Jaw Ant
  and Bee worst. Mantis is decent at sumo though hopeless in fights.
- Also 14 Nov: Jumping Legs is its own hind-leg part (folded, darting leaps toward where the bug wants to go;
  grasshopper and flea). Spikes snap off after piercing anything. Spiny caterpillar spikes on every other segment.

## Races: built 14 Nov
- Arena tab "Races". A 640-long track, start on the left, checkered finish on the right, a few stones.
  Two kinds: open track (bugs can bump; weapons padded like sumo; a Savage bug may go after a rival right
  next to it) and lanes (each bug walled into its own lane, can still turn around).
- Each bug is drawn toward the finish like a strong temper, but its own walking style decides how well it
  gets there. Stuck bugs sidestep instead of turning back. First across the line wins; after 60 s, furthest wins.
- Each day: one race of four random hybrids to bet on (open or lanes at random), and one entry of a fed hybrid
  (free, wins 2 food). No race pros yet.
- Purebred results (`?speciessim=200&race=lanes` or `race=open`): Flea, Grasshopper, Tiger Beetle best,
  then the marching ants; heavy, slow and lurking bugs (rhino, scorpion, weta, mantis, caterpillars,
  cockroach) never win. Races average about 14 s.
- Same day: bugs 1.25x faster; sumo out if any foot leaves the ring; weta Kicking Legs (folded; each leg kicks
  on its own, aimed at what is in reach, only if attached); antennae length gene = how far a bug notices foes
  (in fights and the tank); centipede calmer, and long bodies coil and wind when they sense nothing.
- Ideas: courses that favor other things (stones and twigs to climb, tight turns, long endurance runs) so the
  fastest bug doesn't always win; a stamina gene.

## 15 Nov
- Bet payouts round up and always pay at least the bet plus 1 (no break-even bets).
- Third race type, **wander lanes**: walled lanes, nothing pulls bugs toward the finish; they just move their
  usual way. Some never get there; first across or furthest along at time-out wins. Straight marchers (ants) shine.
- Sumo bugs no longer know the ring is there: they move their usual way and can wander straight out.
- Spinning fix: bodies can't curl up (much stiffer joints, long bodies too), spin capped lower for every bug,
  slower coiling, gentler thrashing.
- Balancing purebreds isn't important: they never compete, only hybrids do. Balance work should look at hybrids
  (the sandbox evolve mode and pro brackets) instead.

## Economy pass: 15 Nov
- Start with 10 food (3 starters eat 3 a day, and you can't compete until you hatch a hybrid).
- Hatchlings are small and hungry; two days going to bed fed grows them up. Only grown bugs breed or compete.
- Terrarium: Feed all (hatchlings first). Cards show hungry/hatchling status and each bug's win record.
- Stud service (Fights tab, under each bracket): pay 5 / 12 / 30 food to breed one of your grown bugs with
  one of four pros; you get the egg. Pros are judged by their looks only.
- Shop, Tank upgrades: Bigger Tank (+2 bugs, three sizes: 8 / 16 / 30 food), Heat Lamp (eggs hatch a day
  sooner, 10), Auto-Feeder (feeds hungry bugs overnight while food lasts, 12).
- Sale price adds 2 food per win on the bug's record (half price for hatchlings).
- Ideas for later: premium foods (royal jelly grows a hatchling at once; a pre-race snack), event tiers with
  entry fees and bigger prizes, a trophy shelf, a trait log, tank cleanliness.

## Look and movement pass: 15 Nov
- New heritable look genes (genes.look): waist (a gap and a thin stalk between thorax and abdomen: ants, wasps,
  spiders), shell (beetle wing-cases: a seam down the back and a gloss), pattern (none / stripes / bands / spots)
  in its own color (pcolor). Breeding mixes them; mutations can change the pattern or shift its color.
  Species start with real looks: striped bee and wasp, spotted tiger beetle and spider, banded centipede, etc.
- Legs fan out like a real insect's (front pair forward, middle sideways, hind pair back); long bodies fan less.
- Six- and eight-legged bugs walk in a tripod gait (two alternating sets); longer bodies ripple leg by leg.
- Legs are drawn tapered: thick thigh, thinner shin, a little foot.
- Bugs pause now and then (0.6-2 s every few seconds), except when hunting up close or for styles that
  already stop (hoppers, darters, flyers, lurkers).
- Betting by predicted place (15 Nov): the bookie ranks the field from a rough guess; its pick for 1st pays 2x,
  2nd 4x, 3rd 8x, 4th 16x, 5th 24x, 6th 32x. Long shots need 2-4 food minimum. Races now have six bugs.
- Look pass 3: real wings (a long forewing over a shorter hindwing each side, with a vein, sized to the body,
  opening in flight), compound eyes sized by an inherited look gene (big on tiger beetles, mantises, wasps),
  a chevrons pattern (assassin bug).
- Look pass 4 (14 Nov): every attachment redrawn with glossy shading: curved thorns, a tapered stinger with a
  venom bead, two-layer fuzz, spinnerets with a silk thread, a glowing bombardier chamber with twin nozzles that
  swell when loaded, a bubbling acid sac with a dripping nozzle, glossy toothed rear pincers, a segmented scorpion
  tail with a venom bulb and hooked barb, a jointed needle nose, a ridged forked rhino horn, toothed snap jaws,
  stag jaws with an inner tine, toothed mandibles, a rimmed and ridged head shield, little bladed jaws, a nozzle
  with a poison bead, raptorial mantis arms (spiny thigh, folding bladed shin, hooked claw), crab claws with a
  moving finger. Wings lie flat at rest and open in flight.
- The Ant Guard's head shield now also works in sumo and races: frontal shoves bounce off it.
- Still to do in later look passes: more species-specific silhouettes (head shapes, mandible styles, wing
  shapes, fuzzy bodies for bees), more pattern kinds (chevrons, eyespots, a contrasting thorax).

## 19 Nov
- Fixed the blank-screen bug (a missing import broke breeding whenever an eye mutation rolled; that happened
  overnight and when pro pools refilled). The frame loop now survives errors instead of freezing.
- Prizes: fights 8 / 20 / 50, races 5, sumo 4. Race odds load fast (fewer, coarser test runs).
- Every hit shows an impact ring and a starburst; clashes too.
- New terrarium: love tank chamber (tweezers two bugs in, Breed, egg hatches tomorrow, both rest for the day and
  can't compete; studding also rests your bug), tweezers move bugs and decorations, food pellets (1 food) that
  hungry bugs notice and walk over to eat, Scatter food. Decorations are obstacles placed where you drop them.
  No more random overnight pairing. Heat lamp: hatchlings grow up a day sooner.
- Behaviors (inherited whole, as the movement trait): Stalker (mantis, assassin bug: creeps, freezes when
  watched, sways, pounces with any weapon, backs in tail-first if its weapon is at the rear), Scurrier (cockroach:
  wall-hugging bursts and stops, zigzag escape), Ambusher (spider: sit, rush, back off), Hunter now runs in
  sprints and stops to re-aim (tiger beetle), ants pause to sniff, caterpillars crawl in surges.
- Next idea: split behaviors into hereditary pieces (how it searches, how it approaches, how it attacks, how it
  escapes) so hybrids mix them.
- Weakest bugs and contests they could shine in: Cockroach (escape/survival: last to be caught), Bee (a
  collecting or flower race where flying helps), Earwig (tug-of-war with its rear pincers), Spiny and Acid
  Caterpillars (guard-the-egg defense), Spider (a fly-catching ambush contest), Mantis and Tiger Beetle (a hunting
  contest: catch fleeing crickets), Rhino, Centipede and Ant Guard (weight pulling).

## 19 Nov, later
- Entries: each bug can enter one event a day (fight, sumo or race); there's no daily limit beyond that.
  A bug that competed or bred today is resting.
- Behavior genes: behavior is three inherited pieces. Wandering (the old movement style, used when nothing is
  around), Approach (No Plan, Charge, Sprint and Stop, Stalk and Pounce, Wait and Rush, Circle and Dive) and
  Escape (Stands Firm, Bolt Away, Zigzag, Play Dead, Leap Away). A mild bug uses its Escape when a foe comes
  close; a Pushy or Savage one uses its Approach. Each piece comes from either parent.
- Weight pulling (Arena tab Pulling): four bugs in lanes, each harnessed to a sled of pebbles on a rope.
  Everyone strains equally hard; pulling power (strength, legs on the ground, leg thickness, body weight; zero
  while flipped) decides how fast the sled slides. 35 s; first sled over the line, or the furthest. One pull a day
  to bet on, entries for fed hybrids (5 food). Best purebreds: Scorpion, Rhino, Ant Guard, Weta; worst: Flea,
  Grasshopper, Wasp, Mantis, Spider, caterpillars.
- 20 Nov: lane walls block everything between lanes (no noticing, no hits); lanes are wider (96 per bug) with
  2-4 stones each, and the open track has 8-12 stones.
- Cricket hunt (Arena tab Hunting): eight crickets (a prey species that never appears as a random bug: leaps away
  from danger, harmless) and four hunters, padded against each other. Most crickets caught in 40 s wins (earliest
  last catch breaks a tie). One hunt a day to bet on, entries for fed hybrids (5 food). HUD counts catches.
  Best purebred hunters: Assassin Bug, Flea, Formica Ant, Tiger Beetle; worst: Cockroach, Stick Insect, Earwig.
- Bookie predictions come from a single practice run's finishing order.
- 20 Nov, later:
  - Legs match: one leg-shape gene per bug (blend or either parent), older bugs evened out.
  - Terrarium redesign: full-width tank, slim love tank, a table with a meat grinder (drop a bug in the hopper,
    confirm, it comes out as pellets) and a food bowl (one pellet per food). Tweezers are always the cursor; feed by
    taking a pellet from the bowl. Hover card instead of a bug list; controls along the bottom.
  - Stompathon (Arena tab): a growing shadow, then a shoe; bugs that notice run (antennae, escape style, jumping
    legs help); squash resistance (shell, intact armor, toughness, small size) can survive a hit. Every stomp
    faster. Over/under line (over N pays 2N; under N pays 22-2N, min 2). The bug never comes back.
  - All simulations (odds, pro breeding, tests) now step at the physics rate; they had been running bugs in slow
    motion against the clock.
  - Fight seasons replace the old pro tiers: a 16-bug local bracket, one match a day (picks 2x/4x), season bets
    (pay 2^(rounds left)), Regionals from season 2 (last champ plus 7 tournament winners, 2x, no picks).
  - Jointed pincer arms; arm tips (claws grab, spiked claws stab, sprayer claws spit poison) and scorpion tail tips
    (stinger, sprayer) are their own inherited genes. ?watch=scorpion:spike:sprayer sets tips for testing.
- Plan: a catching area to find wild bugs, with lures (items) that attract certain species. That becomes how new
  bugs arrive, besides studding; the bug catcher shop goes away then.

## Days (14 Nov)
- A day only ends when you press **End day**. Each day you get one of each activity: one pro match to watch
  and bet on, one entry of your own bug (later also one sumo, one race, one pull). Then feed your bugs and end the day.

## Species roster redesign (plan, 13 Nov)
Start from real bugs built out of our existing parts (plus a few new ones), then breed hybrids.
Adapted from a written primer (attachments/Pasted text (182 lines).txt); we keep its spirit, not every detail.

### Rules
- A species is a preset: body plan (morph), parts, movement style, reflex, aggression and stats.
  Nothing new genetically: a species is just a starting point in the one shared gene pool.
- Every bug records its ancestry (e.g. "75% spider, 25% flea"). Generation 1 purebreds can't enter
  competitions. Only hybrids (bred from two different species) can.
- Bugs that arrive without an egg (the bug catcher, strays, the future catching zone) are usually purebreds.
  Exceptions: champions you buy, and stud services, which give hybrids.
- None of the purebreds is very strong. Each is useless at something.
- The same genes drive every mode (fights, sumo, races, pulling). No mode-specific stats or species classes.

### Physical attributes, mostly derived from what we already have
Rather than adding ~17 new stats, compute them from body and legs, adding only a few new genes:
- Mass: size, segment widths, head and armor (already `massOf`).
- Traction and grip: leg count, leg thickness, spider and ant feet. New gene: **grip**.
- Push and pull force: strength times leg count and leg thickness.
- Stability (resists tipping or flipping): wide, low, many legs (already part of `flipVulnOf`).
- Turning: long and segmented bodies turn worse (already partly true).
- Jumping: new gene, **hind-leg power**, with jump distance and erratic landings. Used by flea, grasshopper and weta.
- Endurance: new gene, **stamina**. Speed fades over a long race or pull when stamina is low.

### Starting roster (old part or behavior to use, plus anything new)
- Spider: 8 legs, grip, a web butt, a jaws bite (venom later).
- Flea: tiny, huge hind-leg power, erratic hops (hopper).
- Grasshopper: hind-leg power, directional hops.
- Weta: big hind legs, rear kick (new: kick, a knockback from the back legs).
- Tiger beetle: fast with poor turning (darter), mandibles.
- Centipede: many segments and legs, a poison bite.
- Bee: wings, a stinger, weaving flight. Wasp: wings, a stinger, purposeful flight (chaser).
- Cockroach: low and wide, armor, bolt reflex, recovers fast.
- Stick insect: stilt legs, thin, slow, turns badly.
- Scorpion: pincer arms, scorpion tail, sturdy.
- Mantis: mantis arms, lunges.
- Ant guard: head plate, ant march. Formica ant: acid spray (sprayer).
- Trap-jaw ant: new head, snap jaws (a huge burst with a long reset).
- Rhinoceros beetle: big horns, heavy, slow.
- Spiny caterpillar: many segments, spikes, very slow. Acid caterpillar: acid butt, very slow.
- Earwig: new tail part, rear pincers that grab from behind.
- Assassin bug: a stabbing beak (new head) that poisons.
- Bombardier beetle: bombardier butt.
- Firefly: wings, a flash that stuns briefly (new).

### Behavior changes
- Each species gets behavior that makes sense for it (an existing movement style plus a reflex).
  Add movement styles where needed: flyer (bee and wasp), crawler (caterpillar), stalker (mantis).
- Racing bugs reuse their real movement: the flea still bounces, the centipede still crawls. No generic run.

## Next pass (notes from playtesting, 13 Nov)
### Fixes
- **Acid butt does nothing visible.** Its globs only apply the same delayed poison as the sprayer, are blocked by
  armor and hairs, do nothing if the target is already poisoned, and the blast shoves the target away first.
  Rework it as an area blast behind the bug:
  - Inner circle (direct hit): kills, or pops armor and flips the bug if armor is hit.
  - Outer ring (graze): flips the bug.
- **Flipping:** drop recover times and the "pinned" loss. A flipped bug lies on its back for a fixed time,
  3 to 5 seconds (start at 4, tune in testing), legs waving. The point of a flip is to leave it open to other attacks.
  The flip-back reflex and traits that sped up recovery need new jobs or removal.
- **Pincers are tiny for every bug** (a fixed small size, not a one-off). Give arms a size gene like head size
  does, start pincers bigger, and draw them chunkier.
- **Sandbox evolve:** if a brawl times out, every surviving bug becomes a parent of the next generation,
  not just the top 4 (fill to at least 4 from the ranking if fewer survive).

### Hidden information
- Betting and pro cards: no stats. A big picture of each bug and its name. The picture must show everything
  except behavior and gait: head kind and size, horn count, arms, every segment feature, armor, leg count and
  length, size, body shape. Movement style, reflex, aggression, strength and speed are hidden.
  You learn them by watching.

### More events (each its own venue with its own pro bracket, entry fee and prize)
- **Races:** a lane or loop course with obstacles. Leg count, leg length, speed, wings and gait matter.
- **Sumo (do first):** a ring, no damage at all, just pushing and shoving. The first bug out of the ring loses.
  Blasts still knock back and flip, flipping parts still flip, grabbing parts still grab. Leaves room for
  new parts made for pushing and shoving (e.g. a bulldozer head, gripping feet).

### Done 13 Nov (small pass)
- Flips last a fixed 4 seconds; no more "pinned" loss.
- Acid butt is a real blast: center kills or pops armor and flips, a wider ring flips.
- Pincers are much bigger. Sandbox evolve: on a timeout all survivors breed.
- Stats hidden everywhere (only what you can see is listed). Pro cards are just a big picture and a name.
- Tank bugs react to each other with their real behavior (no harm in the tank).
- Correction: split the butt into two tail parts. **Acid Butt** sprays a stream of poison particles behind it.
  **Bombardier Butt** throws a grenade-like blast that knocks back, flips, and kills in the center.
  Both have a range gene that varies between bugs and is inherited (a small long-range "sniper" is possible).
  Acid fans out from the bug. The bombardier lobs: the shot arcs over bugs and lands like a mortar.

### Sumo rules (answers 13 Nov)
- Same parts as fights, with "foam pads": every weapon knocks back instead of killing. Easy-to-aim parts
  (a swinging butt) should beat hard-to-aim ones (a needle nose) in the ring.
- Acid knocks back no more than it already does. The bomb butt only knocks back.
- Flips last 4 seconds. If a bug walks on top of a flipped bug, it pins it and wins.
- No separate sumo or race pros yet. Get sumo and races working first, then maybe event-specific pros.
  Fighting pros are never used in other events.

### Hunger (answers 13 Nov)
- Each bug shows a hunger thought bubble. Clicking the bubble spends food to feed it.
  (Later, maybe: drop crickets into the tank and the bugs hunt them.)
- Hungry bugs can't breed or compete, and die after a few days unfed.

- Like the Horsey Game: bugs get hungry every day. Non-lethal events (sumo, races) need a fed bug.
- Hatchlings need food to grow; eggs don't. Later: tank traits like "egg eater".

### UI notes (13 Nov)
- Make the terrarium smaller (zoomed in) so the bugs are easier to see.
- Betting: replace the "1 food / 2 food" buttons with a slider from 0 to all the food you have.

### Races (try both)
- Open track: no barriers, bugs can bump and wander, knockback applies. Risk: aggressive bugs just fight,
  so add more bugs to the gene pool that run straight ahead or ignore other bugs.
- Lanes: each bug in its own channel, like the Horsey Game, but it can turn around.

### Betting on events
- You can bet on sumo (and races). Entering your own bug and winning pays a small fixed prize instead.

### Later
- A catching zone: go out into the wild to find new bugs for your tank.
- Still to do: an arm size gene; retire the "flips back" stats and traits that sped up recovery.
- **Weight pulling:** drag a load as far as possible in a set time. Legs, strength and grip matter.
- Every trait should have at least one event where it shines, and most should have one where it hurts.

### Economy: things to spend on
- Upkeep: each bug eats a little food each day, so a big tank costs something.
- Tank upgrades: more capacity, more nest slots.
- Stud fees: breed one of your bugs with a pro for a fee, without buying the pro.
- Entry fees for each event and bracket, with bigger prizes higher up. Higher brackets unlock by winning lower ones
  (a title or trophy).
- Cosmetics or a trophy shelf for wins and rare traits found (a trait log, like a bug-dex).
- Tune so a player is usually short of food: gambling and prizes fund breeding, breeding funds winning.
