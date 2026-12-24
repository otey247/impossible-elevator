/* Written by scripts/bake/polar/mattes.py: where each path-traced matte sits in its picture. */
export const RANGES = { width: 6144, height: 824, cols: 240, rows: 5, from: -0.25, layers: [[0, 384], [384, 272], [656, 168]] }; // [first row, rows]
export const BERGS = { width: 2048, height: 768, items: [ // [left, right, bottom, top] degrees, distance, [x, y, w, h] pixels
  { deg: [-32.426, -11.574, -0.35, 10.24], dist: 310, px: [2, 2, 584, 297] }, // arch
  { deg: [-155.606, -140.394, -0.35, 7.525], dist: 390, px: [590, 2, 426, 221] }, // spire
  { deg: [138.664, 165.336, -0.35, 5.831], dist: 340, px: [2, 303, 747, 173] }, // slab
  { deg: [-57.762, -28.238, -0.35, 4.802], dist: 400, px: [2, 480, 827, 144] }, // shelf
  { deg: [58.922, 81.078, -0.35, 4.55], dist: 380, px: [2, 628, 620, 137] }, // tilt
  { deg: [14.541, 27.459, -0.35, 4.178], dist: 460, px: [626, 628, 362, 127] }, // wedge
] };
