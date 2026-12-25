/**
 * Where each plant sits on the baked sheets, in texels from the bottom left: [x0, y0, x1, y1, stalk x, stalk y].
 * The sheets are modelled and rendered by scripts/bake/forest_understory.py and forest_conifer.py.
 */
export const UNDER = { // 2048 x 1024, 1 mm a texel (sorrel and the dead leaf 0.33 mm)
  w: 2048, h: 1024, mm: 1,
  sword: [4, 2, 190, 1008, 96, 8], swordB: [196, 2, 380, 1008, 288, 8], swordDead: [396, 2, 570, 1008, 480, 8],
  lady: [588, 2, 882, 990, 736, 10],
  huckA: [896, 512, 1174, 1022, 1046, 520], huckB: [900, 2, 1150, 500, 940, 6],
  maple: [1236, 514, 1636, 1022, 1408, 520],
  sorrelA: [1162, 266, 1398, 502, 1280, 384], sorrelB: [1418, 266, 1654, 502, 1536, 384], sorrelC: [1162, 10, 1398, 246, 1280, 128], leaf: [1418, 10, 1654, 246, 1536, 128],
  drapeA: [1666, 30, 1854, 1014, 1760, 1010], drapeB: [1858, 30, 2046, 1014, 1952, 1010],
};
export const CONIFER = { // 1024 x 1024: a spray (1.15 mm a texel) and a limb from above and the side (10.5 mm)
  w: 1024, h: 1024, mm: 1.15,
  spray: [2, 4, 510, 1022, 238, 12], limbTop: [650, 519, 932, 1022, 769, 519], limbSide: [730, 6, 911, 514, 901, 6],
};
/** Four whole trees, 15 x 60 m each, side by side: two old, two young. */
export const TREES = { cells: 4, width: 15, height: 60 };
