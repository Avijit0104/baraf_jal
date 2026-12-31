// The village kids you can play as. Data only (the server uses the names for bots).
// base: which model file; body: which body mesh (long skirts use a body without the hidden skin);
// pieces: mesh name -> [colour, second colour, pattern, pattern scale]. Patterns: plain, check, stripe, hstripe, dots.
//   A piece from the other model file is written 'girl.Kameez' (both files share one skeleton).
// hairdo: the hair made from the kid's own head (js/hair.js): cap 'crop' (boys' short cut) or 'girl'
//   (lies flat, middle of the head), plaits 1 or 2, pony, ribbon colours. hair: an extra modelled hairstyle on top.
// Everyday Indian kids: boys in a red shirt and dark trousers, a school uniform, a tee and knee shorts, a striped tee and half-pant,
// a half-sleeve checked shirt; girls in a frock with two plaits and ribbons, a salwar kameez with a dupatta and
// one long plait, a school pinafore, a kurti and leggings with a ponytail, a frock and a bob. Black hair, skin
// from fair to light wheatish.
const HAIR = 0x382920;
export const CAST = [
  { name: 'Avi', base: 'boy', body: 'Body', skin: 0xecc2a4, brows: 0x140e0b, h: 1.42,
    hairdo: { cap: 'crop', tuft: true, color: HAIR },
    pieces: { Tee: [0xc8372d, 0, 'plain'], Collar: [0xc8372d, 0, 'plain'], Trousers: [0x2b3a55, 0, 'plain'], Sneakers: [0xf2f2f2, 0xc8372d, 'plain'] } },
  { name: 'Titun', base: 'girl', body: 'BodySkirt', skin: 0xf6d4bf, brows: 0x140e0b, h: 1.36,
    hairdo: { cap: 'girl', plaits: 2, ribbon: 0xe0203a, color: HAIR },
    pieces: { Tee: [0xff86b0, 0, 'plain'], Frock: [0xff5c93, 0xffe6ef, 'dots', 14] } },
  { name: 'Vombol', base: 'boy', body: 'Body', skin: 0xe2b393, brows: 0x120c09, h: 1.38,
    hairdo: { cap: 'crop', fringe: true, color: HAIR },
    pieces: { Tee: [0x2a7fd4, 0xf4f4f4, 'hstripe', 16], Shorts: [0x8c7650, 0, 'plain'] } },
  { name: 'Lullu', base: 'girl', body: 'BodySkirt', skin: 0xeabc9f, brows: 0x140e0b, h: 1.15, // the youngest, about 10
    hairdo: { cap: 'girl', plaits: 1, ribbon: 0x1f8a5b, color: HAIR },
    pieces: { Tee: [0xf3a32a, 0, 'plain'], Kameez: [0xf3a32a, 0xffe1a1, 'dots', 18], Trousers: [0xfff1d9, 0, 'plain'], Dupatta: [0x1f8a5b, 0xb9f0d2, 'stripe', 30] } },
  { name: 'Bisu', base: 'boy', body: 'Body', skin: 0xf3ceb6, brows: 0x140e0b, h: 1.44,
    hairdo: { cap: 'crop', part: -1, color: HAIR },
    pieces: { Tee: [0xfafafa, 0, 'plain'], Collar: [0xfafafa, 0, 'plain'], Shorts: [0x1f2f55, 0, 'plain'], Sneakers: [0x1c1c1c, 0xe8e8e8, 'plain'] } },
  { name: 'Kanu', base: 'girl', body: 'BodySkirt', skin: 0xe0b090, brows: 0x120c09, h: 1.37,
    hairdo: { cap: 'girl', plaits: 2, ribbon: 0xfafafa, color: HAIR },
    pieces: { Tee: [0xfafafa, 0, 'plain'], Collar: [0xfafafa, 0, 'plain'], Frock: [0x263c66, 0x31497a, 'check', 8], Sneakers: [0x1c1c1c, 0xe8e8e8, 'plain'] } },
  { name: 'Suvo', base: 'boy', body: 'Body', skin: 0xdaa888, brows: 0x110b08, h: 1.35,
    hairdo: { cap: 'crop', fringe: true, color: HAIR },
    pieces: { Tee: [0xf2c230, 0, 'plain'], KneeShorts: [0x3f5f8a, 0, 'plain'] } },
  { name: 'Munu', base: 'girl', body: 'BodySkirt', skin: 0xf0c9ae, brows: 0x140e0b, h: 1.39,
    hairdo: { cap: 'girl', pony: true, ribbon: 0xffc83d, color: HAIR },
    pieces: { Tee: [0x168a8a, 0, 'plain'], Kameez: [0x168a8a, 0xf6d36b, 'dots', 16], Trousers: [0xf7f2ea, 0, 'plain'], Sneakers: [0xffffff, 0x168a8a, 'plain'] } },
  { name: 'Guddu', base: 'boy', body: 'Body', skin: 0xe7ba9b, brows: 0x140e0b, h: 1.43,
    hairdo: { cap: 'crop', part: 1, color: HAIR },
    pieces: { Tee: [0x2c6fb4, 0xdbe8f6, 'check', 10], Collar: [0x2c6fb4, 0xdbe8f6, 'check', 10], Trousers: [0x5a5048, 0, 'plain'], Sneakers: [0x4a3426, 0xd8c7b0, 'plain'] } },
  { name: 'Priyanka', base: 'girl', body: 'BodySkirt', hair: ['Hair_Long', HAIR], skin: 0xf8d9c6, brows: 0x140e0b, h: 1.34,
    hairdo: { cap: 'girl', color: HAIR, locks: false },
    pieces: { Tee: [0xfff0a8, 0, 'plain'], Frock: [0xffcf1f, 0xff6f91, 'dots', 12] } },
];

export const BOT_NAMES = CAST.map((c) => c.name);
