// Shared fabric definitions for the 3D hero (scene + HUD).
// Specs are typical industry ranges, not per-SKU guarantees.

export type KnitKind = 'jersey' | 'rib' | 'waffle' | 'pique' | 'terry';

export interface HeroFabric {
  id: KnitKind;
  name: string;
  tagline: string;
  color: string;        // base yarn color (sRGB hex)
  sheen: string;        // sheen tint (sRGB hex)
  sheenStrength: number;
  normalStrength: number;
  density: number;      // texture tiles per world unit
  swatch: string;       // real photo swatch
  href: string;
  specs: { label: string; value: string }[];
}

export const HERO_FABRICS: HeroFabric[] = [
  {
    id: 'jersey',
    name: 'Single Jersey',
    tagline: 'The everyday essential. Smooth face, soft hand, effortless drape.',
    color: '#8E1626',
    sheen: '#ffb3b8',
    sheenStrength: 0.55,
    normalStrength: 1.0,
    density: 1.8,
    swatch: '/category/fabric-single-jersey.png',
    href: '/fabrics',
    specs: [
      { label: 'Typical GSM', value: '140 – 200' },
      { label: 'Structure', value: 'Plain weft knit' },
      { label: 'Stretch', value: 'Moderate, 2-way' },
      { label: 'Ideal for', value: 'Tees, tops, dresses' },
    ],
  },
  {
    id: 'waffle',
    name: 'Waffle Knit',
    tagline: 'A raised thermal grid that traps warmth and adds depth.',
    color: '#86AFD8',
    sheen: '#e6f2ff',
    sheenStrength: 0.45,
    normalStrength: 1.35,
    density: 1.35,
    swatch: '/category/fabric-waffle.png',
    href: '/fabrics',
    specs: [
      { label: 'Typical GSM', value: '200 – 300' },
      { label: 'Structure', value: 'Raised cell grid' },
      { label: 'Stretch', value: 'Moderate' },
      { label: 'Ideal for', value: 'Thermals, henleys, lounge' },
    ],
  },
  {
    id: 'terry',
    name: 'French Terry',
    tagline: 'Looped on the inside for warmth that still breathes.',
    color: '#1E355F',
    sheen: '#b9cdf5',
    sheenStrength: 0.7,
    normalStrength: 0.8,
    density: 1.5,
    swatch: '/category/fabric-french-terry.png',
    href: '/fabrics',
    specs: [
      { label: 'Typical GSM', value: '220 – 320' },
      { label: 'Structure', value: 'Jersey face, looped back' },
      { label: 'Stretch', value: 'Low to moderate' },
      { label: 'Ideal for', value: 'Sweats, joggers, lounge' },
    ],
  },
  {
    id: 'pique',
    name: 'Piqué',
    tagline: 'A crisp honeycomb texture that breathes through every move.',
    color: '#D9512F',
    sheen: '#ffc9b5',
    sheenStrength: 0.45,
    normalStrength: 1.15,
    density: 1.8,
    swatch: '/category/fabric-pique.png',
    href: '/fabrics',
    specs: [
      { label: 'Typical GSM', value: '180 – 240' },
      { label: 'Structure', value: 'Textured tuck knit' },
      { label: 'Stretch', value: 'Low' },
      { label: 'Ideal for', value: 'Polos, sportswear' },
    ],
  },
  {
    id: 'rib',
    name: 'Rib Knit',
    tagline: 'Alternating wales that stretch wide and snap right back.',
    color: '#C08A12',
    sheen: '#ffe7a8',
    sheenStrength: 0.5,
    normalStrength: 1.25,
    density: 1.6,
    swatch: '/category/fabric-rib.png',
    href: '/fabrics',
    specs: [
      { label: 'Typical GSM', value: '180 – 280' },
      { label: 'Structure', value: '2×2 rib' },
      { label: 'Stretch', value: 'High, with recovery' },
      { label: 'Ideal for', value: 'Fitted tees, cuffs, collars' },
    ],
  },
];

// ── Scroll choreography (shared so HUD and scene stay in sync) ──
export const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Transition midpoints between consecutive fabrics, in section progress (0..1). */
export const FABRIC_TRANSITIONS = [0.285, 0.415, 0.545, 0.675];
export const TRANSITION_HALF_WIDTH = 0.05;

/** Continuous fabric index (0..4) for a given scroll progress. */
export function fabricFloat(p: number) {
  let f = 0;
  for (const m of FABRIC_TRANSITIONS) f += smoothstep(m - TRANSITION_HALF_WIDTH, m + TRANSITION_HALF_WIDTH, p);
  return f;
}

/** Scroll progress at which fabric i is fully shown (used for rail navigation). */
export function fabricCenter(i: number) {
  return 0.22 + i * 0.13;
}
