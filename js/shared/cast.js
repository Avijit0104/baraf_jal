// The village kids you can play as. Data only (the server uses the names for bots).
// base: which model file; body: which body mesh (long skirts / lungi use a body without the hidden skin);
// pieces: mesh name -> [colour, second colour, pattern, pattern scale]. Patterns: plain, check, stripe, hstripe, dots.
export const CAST = [
  { name: 'Bablu', base: 'boy', body: 'BodyLungi', hair: ['Hair_SimpleParted', 0x1d140f], skin: 0xe8b48f, brows: 0x1a120c, h: 1.42,
    pieces: { Ganji: [0xf4f1e8, 0, 'plain'], Lungi: [0x2d6a4f, 0x1b4332, 'check', 9], Gamcha: [0xd62828, 0xf7f3e3, 'check', 22], Sandals: [0x3b2a20, 0, 'plain'] } },
  { name: 'Pinki', base: 'girl', body: 'BodySkirt', hair: ['Hair_Long', 0x1a120d], skin: 0xf0c4a2, brows: 0x1a120c, h: 1.36,
    pieces: { Tee: [0xff7aa8, 0, 'plain'], Frock: [0xff4f8b, 0xffe3ee, 'dots', 14], Sandals: [0xffffff, 0, 'plain'] } },
  { name: 'Tublu', base: 'boy', body: 'Body', hair: ['Hair_BuzzedFemale', 0x16100b], skin: 0xdfa77f, brows: 0x16100b, h: 1.38,
    pieces: { Tee: [0x2a9df4, 0xffffff, 'hstripe', 16], Shorts: [0x6b4f2a, 0, 'plain'], Sneakers: [0xf2f2f2, 0xd62828, 'plain'] } },
  { name: 'Mithu', base: 'girl', body: 'BodySkirt', hair: ['Hair_Buns', 0x22160f], skin: 0xe9b995, brows: 0x1a120c, h: 1.4,
    pieces: { Tee: [0xffb703, 0, 'plain'], Kameez: [0xfb8500, 0xffd166, 'stripe', 18], Trousers: [0xfff1d6, 0, 'plain'], Dupatta: [0xe63946, 0xffd166, 'stripe', 30], Sandals: [0x8a5a2b, 0, 'plain'] } },
  { name: 'Rontu', base: 'boy', body: 'Body', hair: ['Hair_SimpleParted', 0x120c08], skin: 0xedbd99, brows: 0x120c08, h: 1.44,
    pieces: { Tee: [0xffffff, 0, 'plain'], Collar: [0xffffff, 0, 'plain'], Shorts: [0x1d3557, 0, 'plain'], Sneakers: [0x222222, 0xffffff, 'plain'] } },
  { name: 'Jhuma', base: 'girl', body: 'BodySkirt', hair: ['Hair_SimpleParted', 0x1c130d], skin: 0xdcaa86, brows: 0x1a120c, h: 1.37,
    pieces: { Tee: [0x8ecae6, 0, 'plain'], Frock: [0x219ebc, 0xbde0fe, 'check', 12], Sandals: [0x264653, 0, 'plain'] } },
  { name: 'Golu', base: 'boy', body: 'Body', hair: ['Hair_Buzzed', 0x18110b], skin: 0xe3ae88, brows: 0x18110b, h: 1.35,
    pieces: { Tee: [0xf94144, 0xffd6a5, 'stripe', 14], KneeShorts: [0x43aa8b, 0, 'plain'], Sandals: [0x5c3d2e, 0, 'plain'], Gamcha: [0xffffff, 0xf3722c, 'check', 22] } },
  { name: 'Rimi', base: 'girl', body: 'BodySkirt', hair: ['Hair_Long', 0x2a1a12], skin: 0xf2c9a8, brows: 0x24170f, h: 1.39,
    pieces: { Tee: [0x9b5de5, 0, 'plain'], Kameez: [0x7b2cbf, 0xe0aaff, 'dots', 16], Trousers: [0xe0aaff, 0, 'plain'], Sneakers: [0xffffff, 0x9b5de5, 'plain'] } },
  { name: 'Bapi', base: 'boy', body: 'Body', hair: ['Hair_SimpleParted', 0x241710], skin: 0xd99f78, brows: 0x1a120c, h: 1.43,
    pieces: { Tee: [0x2a9d8f, 0xe9f5db, 'check', 10], Trousers: [0x3d405b, 0, 'plain'], Sneakers: [0xe76f51, 0xffffff, 'plain'] } },
  { name: 'Shona', base: 'girl', body: 'BodySkirt', hair: ['Hair_Buns', 0x1a110b], skin: 0xedc09e, brows: 0x1a120c, h: 1.34,
    pieces: { Tee: [0xfff3b0, 0, 'plain'], Frock: [0xffd60a, 0xff5d8f, 'dots', 12], Sandals: [0xff5d8f, 0, 'plain'] } },
];

export const BOT_NAMES = CAST.map((c) => c.name);
