// Painting guide: what each brush is good for, subject "recipes" (brushes + colours + steps),
// and colour recommendations (shadow / highlight / accent) for the current colour.
import { app } from '../app/app';
import { PRESETS } from '../engine/brush';
import { fromOklch, hexToRgb, oklch, rgbToHex, type RGB } from '../core/color';
import { h, svgIcon } from '../ui/dom';
import { icon } from '../ui/icons';
import { button } from '../ui/controls';
import { openDialog } from '../ui/dialog';

export const BRUSH_TIPS: Record<string, { best: string; how: string }> = {
  watercolor: { best: 'Skies, flowers, soft landscapes, loose illustration.', how: 'Work light to dark. Let a stroke settle, then glaze a second colour over it - it tints instead of covering. Light pressure = small, pale marks.' },
  wash: { best: 'Big backgrounds, skies, first colour layer.', how: 'Use big, quick horizontal strokes. Drop a second colour in while it is still wet so they bleed together.' },
  oil: { best: 'Portraits, still life, rich textured paintings.', how: 'Block in big shapes first, then paint into wet paint - it picks up and mixes the colour beneath. Turns with your stroke.' },
  gouache: { best: 'Illustration, posters, flat graphic shapes.', how: 'Covers cleanly in one pass. Great for laying flat colour over a sketch, then adding highlights on top.' },
  flat: { best: 'Buildings, rocks, blocky planes, bold strokes.', how: 'Drag sideways for a wide stroke, along the edge for a thin line. Twist your direction for variety.' },
  fan: { best: 'Grass, fur, hair, foliage texture.', how: 'Flick short strokes in the direction things grow. Vary colour slightly between flicks.' },
  airbrush: { best: 'Smooth shading, glows, soft gradients.', how: 'Low flow builds up gently - pass over the same area several times instead of pressing hard.' },
  pencil: { best: 'Sketching, line drawing, under-drawing.', how: 'Press lightly to sketch, harder for darker lines. Put sketches on their own layer so you can hide them later.' },
  chalk: { best: 'Pastel portraits, textured skies, soft strokes.', how: 'The paper grain shows through on light pressure; press harder for solid colour.' },
  drybrush: { best: 'Wood grain, weathered textures, sparkling water.', how: 'Drag quickly with light pressure over existing colour to leave broken streaks.' },
  ink: { best: 'Line art, comics, lettering.', how: 'Turn up the Stabilizer for smooth confident lines. Taper strokes by easing off the pen at the end.' },
  brushpen: { best: 'Expressive line art, calligraphy, manga.', how: 'Very pressure-sensitive: press for bold, lift for hairlines.' },
  marker: { best: 'Design sketches, quick colouring, cel shading.', how: 'Overlapping strokes darken - go over an area twice for a shadow tone of the same colour.' },
  smudge: { best: 'Blending edges, softening transitions, hair strands.', how: 'Drag from one colour into another. Short strokes for subtle blends, long strokes to pull colour.' },
  blender: { best: 'Smooth skin, skies, soft gradients.', how: 'Circle gently over the border between two colours until they melt together.' },
  knife: { best: 'Impasto texture, rocks, bold abstract marks.', how: 'Short confident swipes. Each swipe drags the colour under it.' },
  eraser: { best: 'Fixing mistakes, cleaning edges.', how: 'Tip: undo (Ctrl+Z) is often faster than erasing.' },
  'eraser-hard': { best: 'Crisp edges, cutting shapes out.', how: 'Combine with a selection for perfectly clean edges.' },
  lift: { best: 'Clouds, highlights in watercolour, soft light.', how: 'Dab lightly on paint to lift some pigment back off, like a tissue on wet watercolour.' },
  rainbow: { best: 'Fun lettering, decorations, kids art.', how: 'Long continuous strokes show the most colours.' },
  'rainbow-water': { best: 'Dreamy skies, magical backgrounds.', how: 'Big slow strokes; the colours bleed softly into each other.' },
  sparkle: { best: 'Stars, snow, glitter, distant leaves.', how: 'Tap or drag quickly. Use on a separate layer so you can adjust it.' },
  sable: { best: 'Fine details, branches, eyelashes, lettering.', how: 'Press lightly for hairlines, a little more for a fuller stroke. Lift off at the end for a sharp point.' },
  sumi: { best: 'Ink landscapes, bamboo, expressive monochrome studies.', how: 'One confident stroke per shape. Light pressure gives pale grey, firm pressure deep black.' },
  glaze: { best: 'Deepening shadows, warming light, unifying colours.', how: 'Pick a transparent colour (e.g. a blue-violet for shadows) and wash it over finished paint on the same layer.' },
  impasto: { best: 'Thick expressive oil textures, flowers, skies with relief.', how: 'Short, chunky strokes. Strokes catch light like real thick paint.' },
  charcoal: { best: 'Gesture drawing, dramatic value studies, portraits.', how: 'Block in with light pressure, then press for the darkest darks. Smudge with the Soft blender.' },
  crayon: { best: 'Playful illustration, kids style, textured colour.', how: 'Layer different colours; the paper tooth keeps them lively.' },
  graphite: { best: 'Shading, realistic pencil drawing.', how: 'Build tone slowly with many light passes. Tilt the pen for broader strokes.' },
  liner: { best: 'Technical outlines, hatching, comics.', how: 'Constant width - use it for outlines and cross-hatching. Combine with Guides for straight lines.' },
  calligraphy: { best: 'Lettering, signatures, ornaments.', how: 'Keep the nib angle fixed: down-strokes become thick, side strokes thin.' },
  highlighter: { best: 'Annotations, glowing accents, cel shading.', how: 'Overlap strokes to build stronger colour; it never fully hides what is below.' },
  sponge: { best: 'Foliage masses, rocks, rust, texture.', how: 'Dab rather than drag. Use dark first, then lighter colours on top.' },
  splatter: { best: 'Galaxies, sea spray, grunge, energy.', how: 'Quick flicks. Try white over dark for stars, or on its own layer for control.' },
  leaves: { best: 'Bushes, tree canopies, vines.', how: 'Follow the shape of the branch. Go dark-to-light in two or three passes with different greens.' },
  grass: { best: 'Meadows, lawns, foregrounds.', how: 'Drag along the ground line. Darker green first, lighter yellow-green tips on top.' },
  clouds: { best: 'Cumulus clouds, smoke, mist.', how: 'Stamp white puffs on blue, then glaze a grey-violet underneath for volume.' },
  'bristle-dabs': { best: 'Fur, skin texture, impressionist dabs.', how: 'Tap repeatedly in slightly different colours.' },
  stars: { best: 'Night skies, magic, decorations.', how: 'Few big stars, many small ones.' },
  hearts: { best: 'Cards, decorations, fun doodles.', how: 'Long strokes cycle through the rainbow.' },
  snow: { best: 'Winter scenes.', how: 'White on a dark blue sky, on its own layer.' },
  'eraser-texture': { best: 'Weathered edges, breaking up shapes.', how: 'Dab at edges to make them look aged or broken.' },
};

interface Recipe { title: string; icon: string; brushes: string[]; colors: string[]; steps: string[] }
export const RECIPES: Recipe[] = [
  { title: 'Sky & clouds', icon: 'paper', brushes: ['wash', 'watercolor', 'lift', 'blender'],
    colors: ['#3d6fb6', '#7fb3e0', '#cfe3f3', '#f6d7b8', '#f4a77a', '#ffffff'],
    steps: ['Wash the whole sky: darker blue at the top, lighter toward the horizon.', 'While wet, drop a warm peach near the horizon for depth.', 'Lift out cloud shapes with the "Lift paint" eraser, then shade their bottoms with a grey-violet.'] },
  { title: 'Trees & foliage', icon: 'brush', brushes: ['oil', 'fan', 'gouache', 'sparkle'],
    colors: ['#1f3a2b', '#2e5d3a', '#4f8a3c', '#8fbf5a', '#d9e58a', '#5b3a24'],
    steps: ['Block in the dark mass of the tree with a deep green.', 'Dab mid-greens on the sunny side with the fan brush.', 'Add a few light yellow-green highlights last - fewer is better.'] },
  { title: 'Water & reflections', icon: 'ellipse', brushes: ['wash', 'watercolor', 'drybrush', 'blender'],
    colors: ['#1d3f5e', '#2f6f8a', '#6fb8bb', '#bfe3e0', '#ffffff'],
    steps: ['Paint water darker than the sky it reflects.', 'Use horizontal strokes only - reflections are vertical, ripples are horizontal.', 'Drag the dry brush quickly across for sparkling light.'] },
  { title: 'Skin & portraits', icon: 'heart', brushes: ['oil', 'blender', 'airbrush', 'brushpen'],
    colors: ['#f6d0b1', '#e8ad8a', '#c7856a', '#a8634e', '#7a4a3a', '#d46a6a', '#8a6fa8'],
    steps: ['Lay a mid skin tone first, not the lightest.', 'Shade with a warmer, redder tone near the edges (ears, nose) and a cooler tone in deep shadow.', 'Blend softly, then add a few small bright highlights on forehead, nose and lips.'] },
  { title: 'Flowers', icon: 'sparkles', brushes: ['watercolor', 'gouache', 'brushpen', 'fan'],
    colors: ['#e2486a', '#f59ab5', '#f5c518', '#ff8c42', '#6c3fa0', '#3f7a24'],
    steps: ['Paint each petal with one stroke, pressing then lifting.', 'Drop a darker tint of the same colour at the flower centre while wet.', 'Add stems and leaves last in a cool green so the flowers pop.'] },
  { title: 'Night scenes & glow', icon: 'star', brushes: ['wash', 'airbrush', 'sparkle', 'ink'],
    colors: ['#0b1026', '#1b2a5e', '#4a3a78', '#ffd36e', '#fff4c2', '#7fd6ff'],
    steps: ['Fill the background with a deep blue, never pure black.', 'Paint lights small and bright; use the airbrush on a layer set to "Add (glow)" for halos.', 'Sprinkle stars with the sparkle spray on its own layer.'] },
  { title: 'Line art & comics', icon: 'line', brushes: ['pencil', 'ink', 'brushpen', 'marker'],
    colors: ['#111111', '#3a3a3a', '#f2c6a0', '#5b8cff', '#e2483d', '#ffd166'],
    steps: ['Sketch loosely with the pencil on its own layer.', 'Ink on a new layer above with Stabilizer around 40 for smooth lines.', 'Colour on a layer BELOW the ink with the Fill tool ("Look at all layers" on) or markers.'] },
];

/** Shadow, highlight, accent and neutral suggestions for a colour (perceptual OKLCH). */
export function colorAdvice(c: RGB): { label: string; color: RGB; why: string }[] {
  const [L, C, H] = oklch(c);
  const towards = (h: number, target: number, amt: number) => { let d = ((target - h + 540) % 360) - 180; return (h + d * amt + 360) % 360; };
  const shadow = fromOklch(Math.max(0.12, L - 0.2), C * 0.9 + 0.02, towards(H, 265, 0.35));
  const deep = fromOklch(Math.max(0.08, L - 0.35), C * 0.7 + 0.02, towards(H, 275, 0.45));
  const light = fromOklch(Math.min(0.97, L + 0.15), C * 0.85, towards(H, 85, 0.3));
  const accent = fromOklch(Math.min(0.85, Math.max(0.45, L)), Math.max(0.1, C), (H + 180) % 360);
  const neutral = fromOklch(L, C * 0.25, H);
  const clamp = (x: RGB) => x.map((v) => Math.max(0, Math.min(1, v))) as RGB;
  return [
    { label: 'Highlight', color: clamp(light), why: 'Lighter and a little warmer - how sunlight hits this colour.' },
    { label: 'Shadow', color: clamp(shadow), why: 'Darker and cooler (towards blue-violet). Real shadows are rarely just darker or black.' },
    { label: 'Deep shadow', color: clamp(deep), why: 'For the darkest creases and contact shadows.' },
    { label: 'Muted', color: clamp(neutral), why: 'A greyed version - use it for things further away or out of focus.' },
    { label: 'Accent', color: clamp(accent), why: 'The opposite colour: a small touch makes this colour pop. Don\'t use equal amounts.' },
  ];
}

export function brushTipBox(): HTMLElement {
  const box = h('div', { class: 'tip-box' });
  const render = () => {
    const b = app.brush, t = BRUSH_TIPS[b.id];
    box.innerHTML = '';
    if (!t) { box.append(h('strong', null, b.name), h('p', null, b.description || 'Your custom brush.')); return; }
    box.append(h('div', { class: 'tip-head' }, svgIcon(icon('help')), h('strong', null, `${b.name}`)),
      h('p', null, h('b', null, 'Best for: '), t.best), h('p', null, h('b', null, 'How: '), t.how));
  };
  app.events.on('brush', render);
  render();
  return box;
}

export function openGuide(): void {
  const d = openDialog('Painting guide', { width: 900, icon: 'help', subtitle: 'Not sure what to use? Pick what you want to paint - click a brush or colour to start with it.' });
  const byId = (id: string) => PRESETS.find((p) => p.id === id);
  const recipes = h('div', { class: 'recipes' });
  for (const r of RECIPES) {
    const card = h('div', { class: 'recipe' },
      h('div', { class: 'recipe-title' }, svgIcon(icon(r.icon)), h('strong', null, r.title)),
      h('div', { class: 'recipe-label' }, 'Brushes'),
      h('div', { class: 'recipe-brushes' }, ...r.brushes.map((id) => {
        const b = byId(id)!;
        return button(b.name, { small: true, tip: { title: b.name, desc: BRUSH_TIPS[id]?.how ?? b.description }, onClick: () => { app.selectBrush(b); app.toast(`Brush: ${b.name}`, 'success'); } });
      })),
      h('div', { class: 'recipe-label' }, 'Colours'),
      h('div', { class: 'recipe-colors' }, ...r.colors.map((hex) => {
        const sw = h('button', { class: 'swatch', type: 'button', style: `background:${hex}`, tip: { title: hex, desc: 'Click to paint with this colour.' } });
        sw.addEventListener('click', () => { app.setColor(hexToRgb(hex)!); app.pushRecent(); });
        return sw;
      }), button('Use as swatches', { small: true, tip: 'Replace your swatches with these colours.', onClick: () => { app.settings.swatches = [...r.colors]; app.saveSettings(); app.toast(`Swatches set for "${r.title}".`, 'success'); } })),
      h('ol', { class: 'recipe-steps' }, ...r.steps.map((s) => h('li', null, s))));
    recipes.append(card);
  }
  const general = h('div', { class: 'guide-general' },
    h('div', { class: 'sub-title' }, 'Golden rules'),
    h('ul', null,
      h('li', null, 'Big to small: block in large shapes with big brushes first, details last with small ones.'),
      h('li', null, 'Use layers: sketch, colour and details on separate layers.'),
      h('li', null, 'Squint at your painting (or use a reference\'s "Values" button): if light and dark read clearly, colours will work.'),
      h('li', null, 'Limit your palette: 4-6 colours plus their shades looks more harmonious than 20 random ones. Try Create → Extract colour palette on a photo you like.'),
      h('li', null, 'Shadows: cooler and darker, not black. Highlights: lighter and warmer, not pure white. The Colour panel suggests both for any colour.'),
      h('li', null, 'Flip the canvas (Image → Flip) now and then - mistakes jump out.')));
  d.body.append(recipes, general);
  d.footer.append(button('Close', { primary: true, onClick: () => d.close() }));
}

export function adviceRow(): HTMLElement {
  const row = h('div', { class: 'advice' });
  const render = () => {
    row.innerHTML = '';
    for (const a of colorAdvice(app.color)) {
      const b = h('button', { class: 'advice-item', type: 'button', tip: { title: `${a.label} ${rgbToHex(a.color)}`, desc: a.why + ' Click to use.' } },
        h('span', { class: 'swatch', style: `background:${rgbToHex(a.color)}` }), h('span', null, a.label));
      b.addEventListener('click', () => app.setColor(a.color));
      row.append(b);
    }
  };
  let skip = false;
  app.events.on('color', () => { if (skip) { skip = false; return; } render(); });
  row.addEventListener('click', () => (skip = true), true);
  render();
  return row;
}
