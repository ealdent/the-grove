# NEVERSTRIKE — Pure-SVG First-Person Exploration Game

## Theme & Lore
- **Title**: **NEVERSTRIKE** (*The Unstruck Set*)
- **Artifact**: `svg-forest/ergo-1.0-high-svg-forest.html`
- **Backstory**: At 23:58, the stage manager called places for a dawn scene. The sun missed its entrance. The audience became a hush, the cast became a rumor, and the scenery—never struck—put down roots. The player is the new Prompter, crossing an endless stage beneath a fly-tower sky, finding seven prompt pages that remember the play. The last page is blank: the missing dawn cue must be written by walking.
- **Visual language**: oxblood curtains, blue-black flies, bone canvas, tarnished brass, amber ghost lights, and mint spike marks. Flat scenery is visibly theatrical up close and atmospheric at distance.

## Implementation Plan
- [ ] Build a self-contained HTML file with a responsive inline SVG renderer and no canvas, WebGL, external images, libraries, or fonts.
- [ ] Render a parallax fly-tower sky, Fresnel work-light moon, projected stage-floor grid, atmospheric haze, and distance-faded billboard scenery.
- [ ] Stream deterministic chunks with pooled SVG groups; include canvas oaks, ghost-light lilies, door/window/stair flats, counterweight blooms, paper scraps, and animated prompt moths.
- [ ] Add desktop keyboard/drag-look controls, subtle velocity-scaled head-bob, collision, and pause-on-blur/visibility-loss.
- [ ] Add mobile HTML/CSS dual joysticks with independent pointer/touch identifiers for simultaneous walking and turning; block zoom, pull-to-refresh, and swipe navigation.
- [ ] Place seven discoverable prompt pages with bearings, concise lore, and a dawn finale; keep endless walking available afterward.
- [ ] Verify syntax, pure-SVG constraints, desktop controls, real multitouch independence, resizing, bounded chunk/pool behavior over long walks, and absence of invalid SVG attributes.
- [ ] Add the alphabetically placed Ergo 1.0 High gallery tile and provider metadata.
- [ ] Review the diff, commit only intended files, and push `main`.

## Review Notes
(Verification evidence will be recorded here.)