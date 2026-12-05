// The HD texture pack's layers (Settings > Graphics > HD textures; public/js/hdtex.js): photographed, scanned
// surfaces from Poly Haven (polyhaven.com, CC0 - free for any use, no attribution required; credited in
// public/textures/hd/CREDITS.md all the same). Each layer is one slice of the client's texture arrays, in this order:
// the shaders name the slices by these indices (HD in shaders.js), so append, never reorder.
//   asset   Poly Haven's id (its 2K JPEGs: diffuse, nor_dx, disp, ao)
//   metres  how much ground one repeat covers (the scan's own size, where it is real)
//   delight how much of the scan's large-scale light and colour drift is taken out (0..1: the patterns of the tiling
//           show otherwise; the game's own fields carry the large-scale variation)
//   ao      how much of the ambient occlusion is folded into the albedo (crevices)
export const LAYERS = [
  { name: 'grass', asset: 'sparse_grass', metres: 2.0, delight: 0.85, ao: 0.4 },
  { name: 'leaves', asset: 'forest_leaves_04', metres: 1.5, delight: 0.85, ao: 0.45 },
  { name: 'needles', asset: 'forest_ground_04', metres: 3.15, delight: 0.85, ao: 0.4 },
  { name: 'dirt', asset: 'brown_mud', metres: 1.3, delight: 0.85, ao: 0.4 },
  { name: 'rock', asset: 'rock_face_03', metres: 3.5, delight: 0.7, ao: 0.5 },
  { name: 'sandstone', asset: 'sandstone_cracks', metres: 2.5, delight: 0.75, ao: 0.45 },
  { name: 'sand', asset: 'sand_02', metres: 2.14, delight: 0.9, ao: 0.3 },
  { name: 'hardpan', asset: 'dry_ground_rocks', metres: 4.0, delight: 0.85, ao: 0.4 },
  { name: 'snow', asset: 'snow_01', metres: 2.0, delight: 0.9, ao: 0.25 },
  { name: 'road', asset: 'stony_dirt_path', metres: 2.17, delight: 0.85, ao: 0.4 },
  { name: 'setts', asset: 'cobblestone_05', metres: 2.4, delight: 0.8, ao: 0.5 },
  { name: 'mud', asset: 'mud_forest', metres: 2.35, delight: 0.85, ao: 0.4 },
  { name: 'soil', asset: 'farm_soil', metres: 2.0, delight: 0.85, ao: 0.4 },
  { name: 'plaster', asset: 'grey_plaster', metres: 1.0, delight: 0.9, ao: 0.35 },
  { name: 'concrete', asset: 'dirty_concrete', metres: 3.0, delight: 0.8, ao: 0.3 },
  { name: 'wood', asset: 'rough_wood', metres: 0.5, delight: 0.85, ao: 0.4 },
  { name: 'rust', asset: 'rusty_metal_04', metres: 1.5, delight: 0.75, ao: 0.3 },
  { name: 'adobe', asset: 'clay_plaster', metres: 2.0, delight: 0.85, ao: 0.35 },
];
