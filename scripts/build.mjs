// Generates the README's SVG assets in the style of rubensrojas.com ("Storybook harbor").
//
//   node scripts/build.mjs
//
// GitHub strips <style>/<script>/class/id from README HTML, but an SVG loaded through <img>
// keeps its own CSS (animations included) and can carry fonts and pictures as base64.
//
// Needs Python with fonttools and brotli (pip install fonttools brotli; $PYTHON picks the
// interpreter): the text is measured with it, since pills and cards are as wide as their
// labels, and each SVG's fonts are cut down to the glyphs it uses.
//
// scripts/art holds the portfolio's pixel art at its own size (its src/assets/art) and
// scripts/fonts its three typefaces. DISSOLVE below is its dissolve picture, square by square.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'assets');
mkdirSync(out, { recursive: true });
const python = process.env.PYTHON || 'python3';

// The portfolio's colours, and GitHub's own text and rule colours for what sits on its page.
const C = {
  paper: '#f5f5f2',
  ink: '#0b1238',
  secondary: '#5b6480',
  sky: '#4392ea',
  chat: '#2c2c2c',
  mist: '#fbfbf8',
  seaLight: '#63cbc9',
  cream: '#fff5de',
  onLight: { text: '#0b1238', rule: '#d0d7de' },
  onDark: { text: '#f0f6fc', rule: '#30363d' },
};

// ---------- fonts ----------
const FONTS = {
  d: { file: 'funnel-display-latin-wght-normal.woff2', range: '300 800', stack: "D,'Funnel Display',system-ui,sans-serif", weights: [400, 600] },
  b: { file: 'onest-latin-wght-normal.woff2', range: '100 900', stack: "B,Onest,system-ui,-apple-system,'Segoe UI',sans-serif", weights: [450, 500, 600] },
  m: { file: 'martian-mono-latin-wght-normal.woff2', range: '100 800', stack: "M,'Martian Mono',ui-monospace,Menlo,monospace", weights: [400] },
};
const fontFile = f => join(root, 'scripts/fonts', FONTS[f].file);

// Advance widths of every glyph at each weight used, keyed "<font><weight>".
const METRICS = JSON.parse(
  execFileSync(
    python,
    [
      '-c',
      `import sys, json
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
out = {}
for r in json.load(sys.stdin):
    for w in r['wght']:
        f = TTFont(r['file'])
        instantiateVariableFont(f, {'wght': w}, inplace=True)
        hmtx = f['hmtx']
        out[r['key'] + str(w)] = {'upm': f['head'].unitsPerEm, 'adv': {chr(c): hmtx[g][0] for c, g in f.getBestCmap().items()}}
json.dump(out, sys.stdout)`,
    ],
    {
      input: JSON.stringify(Object.entries(FONTS).map(([key, f]) => ({ key, file: fontFile(key), wght: f.weights }))),
      maxBuffer: 1 << 26,
    }
  )
);
/** Width of a line of text. `track` is its letter-spacing in em. */
function tw(f, weight, size, str, track = 0) {
  const m = METRICS[f + weight];
  let w = 0;
  for (const ch of str) {
    if (!(ch in m.adv)) throw new Error(`${FONTS[f].file} has no "${ch}"`);
    w += m.adv[ch];
  }
  return (w / m.upm) * size + track * size * [...str].length;
}
function subset(f, chars) {
  const dir = mkdtempSync(join(tmpdir(), 'ft-'));
  const dest = join(dir, 'sub.woff2');
  execFileSync(python, ['-m', 'fontTools.subset', fontFile(f), `--text=${[...chars].join('')} `, '--flavor=woff2', `--output-file=${dest}`, '--layout-features=*'], { stdio: 'ignore' });
  const data = readFileSync(dest).toString('base64');
  rmSync(dir, { recursive: true });
  return data;
}

// ---------- svg helpers ----------
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const n = v => +v.toFixed(2);
const art = name => `data:image/png;base64,${readFileSync(join(root, 'scripts/art', name)).toString('base64')}`;

/** The glyphs the SVG being built uses, per font; svg() embeds just those. */
let used = { d: new Set(), b: new Set(), m: new Set() };

/** A line of text. `str` is a string, or [text, fill] parts for a line in two colours. */
function t(f, x, y, size, str, { w = 400, fill = C.ink, track = 0, anchor, op } = {}) {
  const parts = typeof str === 'string' ? [[str]] : str;
  for (const [s] of parts) for (const ch of s) used[f].add(ch);
  const inner = parts.length === 1 ? esc(parts[0][0]) : parts.map(([s, c]) => `<tspan fill="${c}">${esc(s)}</tspan>`).join('');
  return `<text class="${f}" x="${n(x)}" y="${n(y)}" font-size="${size}" font-weight="${w}"${track ? ` letter-spacing="${track}em"` : ''}${parts.length === 1 ? ` fill="${fill}"` : ''}${op ? ` fill-opacity="${op}"` : ''}${anchor ? ` text-anchor="${anchor}"` : ''}>${inner}</text>`;
}

function svg({ w, h, body, css = '', title }) {
  const faces = Object.entries(used)
    .filter(([, chars]) => chars.size)
    .map(([f, chars]) => `@font-face{font-family:${f.toUpperCase()};font-weight:${FONTS[f].range};src:url(data:font/woff2;base64,${subset(f, chars)}) format('woff2')}\n.${f}{font-family:${FONTS[f].stack}}`);
  used = { d: new Set(), b: new Set(), m: new Set() };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(title)}">
<title>${esc(title)}</title>
<style>
${faces.join('\n')}
.px{image-rendering:pixelated}
${css}
</style>
${body}
</svg>
`;
}
const write = (name, content) => {
  writeFileSync(join(out, name), content);
  console.log(`${name}  ${(Buffer.byteLength(content) / 1024).toFixed(1)} KB`);
};

/** A rounded card: everything inside is clipped to it, with a hairline round it. */
const card = (id, w, h, rx, inner) =>
  `<clipPath id="${id}"><rect width="${w}" height="${h}" rx="${rx}"/></clipPath>
<g clip-path="url(#${id})">${inner}</g>
<rect x=".5" y=".5" width="${w - 1}" height="${h - 1}" rx="${rx - 0.5}" fill="none" stroke="${C.ink}" stroke-opacity=".1"/>`;

// The portfolio's icons (24px grid) and its arrow (16px grid).
const ICON = {
  out: 'M7 7h10v10M7 17 17 7',
  mail: 'M4 5.5h16a1.5 1.5 0 0 1 1.5 1.5v10a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 17V7A1.5 1.5 0 0 1 4 5.5zM3 7l9 6.5L21 7',
  linkedin:
    'M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z',
};
const icon = (name, x, y, size, color) =>
  name === 'linkedin'
    ? `<path transform="translate(${n(x)} ${n(y)}) scale(${n(size / 24)})" d="${ICON[name]}" fill="${color}"/>`
    : `<path transform="translate(${n(x)} ${n(y)}) scale(${n(size / 24)})" d="${ICON[name]}" fill="none" stroke="${color}" stroke-width="${name === 'out' ? 2.25 : 1.9}" stroke-linecap="round" stroke-linejoin="round"/>`;
const arrow = (x, y, size, color, stroke) =>
  `<path transform="translate(${n(x)} ${n(y)}) scale(${n(size / 16)})" d="M3 8h10M9 4l4 4-4 4" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round"/>`;

// ---------- pixel art ----------
// The portfolio's dissolve picture: 80 squares across, thinning out upwards from the paper.
const DISSOLVE = [
  '...................#..#...............................................#.........',
  '#............#.............................#...........#..#................#....',
  '.....#......#...#......##.#...........#..........#..............#.#.#...##....#.',
  '...#...#.#.#.#..................#...........#..#.#......#....#...####....#..#...',
  '#....##.#...#...............#.##.......##...#........##.....##.......#..##..#..#',
  '..#...#...##....#..#.....##.#.#....#.#...#...#.#.#.##..#####...#.#....###..#....',
  '.#..#....#..####.#.#..#.#...##.#.###.##.#.#.#.###.####..#..##.###.##...###...#.#',
  '#.##########.######.###.###.####.##.##..####.##..#.#######.#####.#..###....##.##',
  '#####.###.#########.##.#####...##.##.#.########################.########.#######',
  '################################################################################',
  '################################################################################',
];
/** Path data for the dissolve's rows from `first` down, `square` px a square, its last row ending at `bottom`. */
function dissolve(first, square, bottom) {
  const rows = DISSOLVE.slice(first);
  let d = '';
  rows.forEach((row, i) => {
    const y = bottom - (rows.length - i) * square;
    for (const run of row.matchAll(/#+/g)) d += `M${run.index * square} ${y}h${run[0].length * square}v${square}h${-run[0].length * square}z`;
  });
  return d;
}

// The scene's water sparkles: a pixel lit sea-light, cream, sea-light for two frames each
// (12 a second), then dark for the rest of 2 or 4 seconds.
const SPARKLE_CSS = `.sp{opacity:0;animation:sp2 2s steps(1,end) infinite}.sp4{animation:sp4 4s steps(1,end) infinite}
@keyframes sp2{0%{opacity:1;fill:${C.seaLight}}8.33%{fill:${C.cream}}16.67%{fill:${C.seaLight}}25%,100%{opacity:0}}
@keyframes sp4{0%{opacity:1;fill:${C.seaLight}}4.17%{fill:${C.cream}}8.33%{fill:${C.seaLight}}12.5%,100%{opacity:0}}
@media (prefers-reduced-motion:reduce){.sp{animation:none}}`;
/** `count` sparkles on art pixels where `sea(x, y)` holds, inside [x0, x1) x [y0, y1). */
function sparkles(count, seed, [x0, y0, x1, y1], sea, scale, top = 0) {
  let s = seed;
  const rand = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  let g = '';
  for (let made = 0; made < count; ) {
    const x = Math.floor(x0 + rand() * (x1 - x0));
    const y = Math.floor(y0 + rand() * (y1 - y0));
    if (!sea(x, y)) continue;
    made++;
    const slow = rand() < 0.5;
    const off = Math.floor(rand() * (slow ? 48 : 24));
    g += `<rect class="sp${slow ? ' sp4' : ''}" x="${n(x * scale)}" y="${n(top + y * scale)}" width="${scale}" height="${scale}" style="animation-delay:-${n(off / 12)}s"/>`;
  }
  return g;
}
const inside = (x, y, [x0, y0, x1, y1]) => x >= x0 && x < x1 && y >= y0 && y < y1;

// ---------- header: the hero, dissolving into the paper and its statement ----------
{
  const W = 1280;
  const HERO = 720;
  const H = 990;
  const TOP = 56; // the scene, 4px an art pixel, starts here; the sky colour continues above
  const PX = 4;

  // Open water in the hero scene: left of the quay, clear of the sailboat and the buoy, and
  // the strip above the quay, clear of the mast.
  const sea = (x, y) =>
    y < 104
      ? !inside(x, y, [190, 0, 212, 104]) && !inside(x, y, [214, 0, 228, 104]) && !inside(x, y, [275, 0, 297, 104])
      : x < 134 - Math.max(0, y - 128) * 0.62 && !inside(x, y, [56, 94, 94, 126]) && !inside(x, y, [113, 104, 127, 118]);

  // Chat cards, bottom centre on the speaker (the portfolio's anchors in the 320x180 scene).
  // They are there from the first frame, for wherever the picture is shown without its motion;
  // every 12 seconds they leave and the two lines are said again.
  const speech = (cls, ax, ay, who, line) => {
    const w = Math.ceil(Math.max(tw('b', 600, 17, who), tw('b', 500, 21, line))) + 34;
    const h = 72;
    const x = Math.round(ax - w / 2);
    const y = ay - h;
    return `<g class="bub ${cls}"><path d="M${x + 20} ${y}H${x + w - 20}a20 20 0 0 1 20 20V${y + h - 20}a20 20 0 0 1-20 20H${x + 7}a7 7 0 0 1-7-7V${y + 20}a20 20 0 0 1 20-20z" fill="#fff" fill-opacity=".88" stroke="#fff" stroke-opacity=".6" filter="url(#bs)"/>${t('b', x + 17, y + 28, 17, who, { w: 600, fill: C.chat, op: 0.6 })}${t('b', x + 17, y + 53, 21, line, { w: 500, fill: C.chat })}</g>`;
  };

  // Top bar: monogram and name; the glass location pill and the site's button on the right.
  const site = 'rubensrojas.com';
  const siteW = Math.ceil(tw('b', 600, 19, site, -0.005)) + 18 + 10 + 16 + 18;
  const siteX = W - 64 - siteW;
  const place = 'Rio de Janeiro · UTC−3';
  const placeW = Math.ceil(tw('b', 450, 19, place, 0.01)) + 32;
  const placeX = siteX - 12 - placeW;

  // The statement's facts, centred as a row.
  const facts = [
    { value: ['6+'], label: 'Years shipping' },
    { value: ['5'], label: 'US startups, remote' },
    { value: ['Idea', 'Prod'], label: 'End-to-end ownership' },
  ].map(f => {
    const parts = f.value.map(v => tw('d', 400, 54, v, -0.035));
    const valueW = parts.reduce((a, b) => a + b, 0) + (parts.length - 1) * (30 + 24);
    return { ...f, parts, valueW, w: Math.max(valueW, tw('b', 500, 18, f.label)) };
  });
  const GAP = 104;
  let fx = (W - facts.reduce((a, f) => a + f.w, 0) - GAP * (facts.length - 1)) / 2;
  const factsSvg = facts
    .map(f => {
      const mid = fx + f.w / 2;
      let x = mid - f.valueW / 2;
      let g = '';
      f.value.forEach((v, i) => {
        if (i) {
          g += arrow(x + 12, 884 - 19 - 15, 30, C.ink, 1.2);
          x += 30 + 24;
        }
        g += t('d', x, 884, 54, v, { track: -0.035 });
        x += f.parts[i];
      });
      g += t('b', mid, 922, 18, f.label, { w: 500, fill: C.secondary, anchor: 'middle' });
      fx += f.w + GAP;
      return g;
    })
    .join('');

  const body = `<defs>
<radialGradient id="scrim" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1" gradientTransform="translate(333 216) scale(896 540)"><stop stop-color="#0e3056" stop-opacity=".34"/><stop offset=".55" stop-color="#0e3056" stop-opacity=".15"/><stop offset=".85" stop-color="#0e3056" stop-opacity="0"/></radialGradient>
<linearGradient id="glass" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#fff" stop-opacity=".28"/><stop offset="1" stop-color="#fff" stop-opacity=".16"/></linearGradient>
<filter id="ts" x="-5%" y="-20%" width="110%" height="140%"><feDropShadow dx="0" dy="1" stdDeviation="3" flood-color="#0c223a" flood-opacity=".26"/></filter>
<filter id="bs" x="-10%" y="-20%" width="120%" height="150%"><feDropShadow dx="0" dy="2" stdDeviation="3" flood-color="#000" flood-opacity=".1"/></filter>
<filter id="ms" x="-50%" y="-50%" width="200%" height="220%"><feDropShadow dx="0" dy="6" stdDeviation="6" flood-color="#0a0828" flood-opacity=".3"/></filter>
</defs>
${card(
  'c',
  W,
  H,
  28,
  `<rect width="${W}" height="${HERO}" fill="${C.sky}"/>
<image class="px" href="${art('hero-narrow.png')}" x="0" y="${TOP}" width="${W}" height="${180 * PX}"/>
<rect width="${W}" height="${HERO}" fill="url(#scrim)"/>
${sparkles(24, 7, [2, 90, 134, 176], sea, PX, TOP)}${sparkles(8, 3, [140, 90, 318, 104], sea, PX, TOP)}
<path d="${dissolve(4, 16, HERO)}M0 ${HERO}h${W}v${H - HERO}h${-W}z" fill="${C.paper}"/>

<rect x="64" y="44" width="44" height="44" rx="13" fill="#fff" filter="url(#ms)"/>
${t('d', 86, 75, 26, 'R.', { w: 600, track: -0.03, anchor: 'middle' })}
<g filter="url(#ts)">
${t('b', 122, 75, 25, 'Rubens Rojas', { w: 600, fill: '#fff', track: -0.01 })}
${t('b', 64, 152, 22, 'Senior full-stack engineer', { w: 500, fill: '#fff', op: 0.94, track: 0.01 })}
${t('d', 61, 222, 66, 'I take products from', { fill: '#fff', track: -0.035 })}
${t('d', 61, 292, 66, 'idea to production.', { fill: '#fff', track: -0.035 })}
${t('b', 64, 334, 21, 'Design, front-end, back-end, infrastructure, and', { w: 450, fill: '#fff', op: 0.94, track: 0.01 })}
${t('b', 64, 364, 21, 'the deploy that puts it in people’s hands.', { w: 450, fill: '#fff', op: 0.94, track: 0.01 })}
</g>
<rect x="${placeX}" y="44" width="${placeW}" height="44" rx="10" fill="url(#glass)"/>
<path d="M${placeX + 10} 44.5h${placeW - 20}" stroke="#fff" stroke-opacity=".3"/><path d="M${placeX + 10} 87.5h${placeW - 20}" stroke="#000" stroke-opacity=".1"/>
${t('b', placeX + 16, 72.5, 19, place, { w: 450, fill: C.mist, track: 0.01 })}
<rect x="${siteX}" y="44" width="${siteW}" height="44" rx="13" fill="#fff" filter="url(#ms)"/>
${t('b', siteX + 18, 72.5, 19, site, { w: 600, track: -0.005 })}
${icon('out', siteX + siteW - 18 - 16, 58, 16, C.secondary)}

${speech('b1', 646, TOP + 412, 'You', 'Hey, I got an idea!')}
${speech('b2', 966, TOP + 444, 'Rubens', 'Let’s ship it.')}

${t('d', W / 2, 806, 48, 'One engineer, the whole stack.', { track: -0.035, anchor: 'middle' })}
${factsSvg}`
)}`;
  const css = `${SPARKLE_CSS}
.bub{transform-box:fill-box;transform-origin:50% 100%;animation:12s infinite}.b1{animation-name:b1}.b2{animation-name:b2}
@keyframes b1{0%,86%{opacity:1;transform:none}89%,91%{opacity:0;transform:translateY(10px) scale(.96);animation-timing-function:cubic-bezier(.22,1,.36,1)}95.6%,100%{opacity:1;transform:none}}
@keyframes b2{0%,86%{opacity:1;transform:none}89%,95.4%{opacity:0;transform:translateY(10px) scale(.96);animation-timing-function:cubic-bezier(.22,1,.36,1)}100%{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.bub{animation:none}}`;
  write('header.svg', svg({ w: W, h: H, body, css, title: 'Rubens Rojas — Senior Full-Stack Engineer. I take products from idea to production.' }));
}

// ---------- section labels (light + dark variants): a stamp and the section's name ----------
{
  // The stamps are pixel pictures; Contact's is cut from the hero: the visitor and the easel.
  const stamp = {
    About: `<image class="px" href="${art('stamp-sailboat.png')}" y="4" width="48" height="48"/>`,
    Toolkit: `<image class="px" href="${art('stamp-lighthouse.png')}" y="4" width="48" height="48"/>`,
    Contact: `<svg y="4" width="48" height="48" viewBox="145 91 57 57"><image class="px" href="${art('hero-narrow.png')}" width="320" height="180"/></svg>`,
  };
  for (const name of Object.keys(stamp)) {
    for (const theme of ['light', 'dark']) {
      const on = theme === 'dark' ? C.onDark : C.onLight;
      const W = 880;
      const end = 66 + tw('d', 400, 32, name, -0.035);
      const body = `<clipPath id="s"><rect y="4" width="48" height="48" rx="12"/></clipPath>
<g clip-path="url(#s)">${stamp[name]}</g>
${t('d', 66, 39, 32, name, { fill: on.text, track: -0.035 })}
<line x1="${n(end + 20)}" y1="28.5" x2="${W}" y2="28.5" stroke="${on.rule}"/>`;
      write(`section-${name.toLowerCase()}-${theme}.svg`, svg({ w: W, h: 56, body, title: name }));
    }
  }
}

// ---------- toolkit: the portfolio's section, as a sheet of paper ----------
{
  const groups = [
    ['Front-end', 'The product people touch', [['JavaScript', 6], ['React', 6], ['TypeScript', 6], ['Tailwind CSS', 5], ['Vue', 4], ['Next.js', 3], ['Nuxt.js', 2], ['React Native', 1]]],
    ['Back-end & infra', 'The systems behind it', [['Node.js', 5], ['PostgreSQL', 5], ['Docker', 4], ['Python', 2], ['GCP', 2], ['AWS', 1], ['Laravel', 1], ['PHP', 1], ['Firebase', 1]]],
    ['Other', 'Product, design and workflow', [['Git', 6], ['Figma', 2], ['AI-Powered Product Development', 2]]],
  ];
  const W = 1280;
  const PAD = 64;
  const PILLS = 448; // where the pills start
  const PILL = 52;

  let y = 216;
  let rows = '';
  groups.forEach(([title, sub, tools], i) => {
    if (i) rows += `<line x1="${PAD}" y1="${y}" x2="${W - PAD}" y2="${y}" stroke="${C.ink}" stroke-opacity=".1"/>`;
    const top = y + (i ? 44 : 0);
    rows += t('d', PAD, top + 34, 36, title, { track: -0.035 });
    rows += t('b', PAD, top + 70, 20, sub, { w: 450, fill: C.secondary });
    let x = PILLS;
    let py = top;
    for (const [name, yrs] of tools) {
      const years = `${yrs} ${yrs === 1 ? 'yr' : 'yrs'}`;
      const nameW = tw('b', 500, 20, name);
      const w = Math.ceil(18 + nameW + 10 + tw('m', 400, 16, years) + 18);
      if (x + w > W - PAD) {
        x = PILLS;
        py += PILL + 10;
      }
      rows += `<rect x="${x + 0.5}" y="${py + 0.5}" width="${w - 1}" height="${PILL - 1}" rx="${PILL / 2 - 0.5}" fill="#fff" stroke="${C.ink}" stroke-opacity=".08"/>`;
      rows += t('b', x + 18, py + 33, 20, name, { w: 500 });
      rows += t('m', x + 18 + nameW + 10, py + 32, 16, years, { fill: C.secondary });
      x += w + 10;
    }
    y = Math.max(py + PILL, top + 82) + 44;
  });
  const H = y + 154;
  const quote = [
    ['Different stacks, same job: ', C.ink],
    ['get the product into people’s hands.', C.secondary],
  ];
  const body = card(
    'c',
    W,
    H,
    28,
    `<rect width="${W}" height="${H}" fill="${C.paper}"/>
${t('d', PAD - 3, 144, 76, [['Design. Build. ', C.ink], ['Ship.', C.secondary]], { track: -0.035 })}
${t('b', 772, 82, 21, 'The whole path from Figma to production—', { w: 450, fill: C.secondary })}
${t('b', 772, 113, 21, 'front-end, back-end, and infrastructure.', { w: 450, fill: C.secondary })}
${t('b', 772, 144, 21, 'Years of hands-on use per tool.', { w: 450, fill: C.secondary })}
${rows}
<line x1="${PAD}" y1="${y}" x2="${W - PAD}" y2="${y}" stroke="${C.ink}" stroke-opacity=".1"/>
${t('d', W / 2, y + 88, 36, quote, { track: -0.035, anchor: 'middle' })}`
  );
  write('toolkit.svg', svg({ w: W, h: H, body, title: 'Toolkit — front-end, back-end & infra, product and design, with years of hands-on use per tool.' }));
}

// ---------- contact buttons ----------
{
  const H = 64;
  const button = (name, label, { lead, primary = false }) => {
    const fg = primary ? '#fff' : C.ink;
    const labelW = tw('b', 600, 20, label, -0.005);
    const x = 26 + (lead ? 22 + 12 : 0);
    const w = Math.ceil(x + labelW + (primary ? 0 : 12 + 18) + 26);
    const body = `<rect x=".5" y=".5" width="${w - 1}" height="${H - 1}" rx="18.5" fill="${primary ? C.sky : '#fff'}" stroke="${primary ? C.sky : C.ink}"${primary ? '' : ' stroke-opacity=".14"'}/>
${lead ? icon(lead, 26, 21, 22, fg) : ''}${t('b', x, 39, 20, label, { w: 600, fill: fg, track: -0.005 })}${primary ? '' : icon('out', w - 26 - 18, 23, 18, C.secondary)}`;
    write(`btn-${name}.svg`, svg({ w, h: H, body, title: label }));
  };
  button('email', 'rubensrojascompany@gmail.com', { lead: 'mail', primary: true });
  button('portfolio', 'rubensrojas.com', {});
  button('linkedin', 'LinkedIn', { lead: 'linkedin' });
}

// ---------- footer: the portfolio's last picture, Rubens sailing on ----------
{
  const W = 1280;
  const H = 224; // the 400x70 scene, 3.2px an art pixel
  const sea = (x, y) => !inside(x, y, [148, 0, 236, 62]);
  const body = card('c', W, H, 28, `<image class="px" href="${art('footer.png')}" width="${W}" height="${H}"/>${sparkles(26, 11, [2, 43, 398, 69], sea, 3.2)}`);
  write('footer.svg', svg({ w: W, h: H, body, css: SPARKLE_CSS, title: 'Pixel art: Rubens, in his yellow cap, sails a small red sailboat across a calm sea and waves.' }));
}
