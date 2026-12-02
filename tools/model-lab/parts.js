// Where an asset's meshes go relative to each other when it's shown or measured whole (the model lab's page, lab.js,
// and measure.js): most sit at their own origin; these the game draws on a joint of their own or at another scale.
// Browser and Node both (no imports).

// parts the game draws at another scale than the rest of their asset: the jeep's rim at 0.6 of its tyre's diameter
// and 0.98 of its width (meshWheel in models.js)
export const PART_SCALE = { hub: [0.6, 0.6, 0.98] };

// parts the game draws on a joint of their own (models.js: the magazines at their wells, a loaded rocket in the
// launcher's muzzle): [x, y, z, yaw, pitch, roll] from the weapon's origin, so a weapon shows assembled as it's held
const RIFLE_MAG = [0, -0.08, -0.068, 0, 0.2, 0], GUN_MAG = [0, -0.08, -0.068, 0, 0.05, 0], ROCKET_IN = [0, 0, -0.3, 0, 0, 0];
// the transport plane (models.js PLANE): the ramp and its door shown open on their hinges (the hold seen through), a
// propeller at the first engine (PART_EXTRA: the other three)
const PLANE_AT = { plane_ramp: [0, -1.96, 4.8, 0, 0.36, 0], plane_door: [0, 0.976, 13, 0, 0.42, 0], plane_prop: [-10, 1.32, -6.7, 0, 0, 0] };
// the hydro dam (models.js writeDam): wall sections either side of the spillway, the powerhouse out at the foot of a
// 70 m dam (the sections reach 130 m down, into the ground in the game)
const DAM_WALL = [[-20, 0, 0, 0, 0, 0], [20, 0, 0, 0, 0, 0], [-40, 0, 0, 0, 0, 0], [40, 0, 0, 0, 0, 0]];
Object.assign(PLANE_AT, { dam_block: DAM_WALL[0], dam_crest: DAM_WALL[0], dam_road: DAM_WALL[0], dam_house: [0, -70, 75, 0, 0, 0], dam_house_dark: [0, -70, 75, 0, 0, 0] });
// the power station (models.js writePlant, shared/plant.js PLANT): two towers, the hall, the chimney, as laid out
const TOWER_B = [-5, 0, 0, 0, 0, 0], HALL = [78, 0, 0, 0, 0, 0], STACK = [128, 0, -14, 0, 0, 0];
Object.assign(PLANE_AT, { plant_tower: [-95, 0, 0, 0, 0, 0], plant_tower_dark: [-95, 0, 0, 0, 0, 0], plant_hall: HALL, plant_hall_dark: HALL, plant_hall_gear: HALL,
  plant_chimney: STACK, plant_bands: STACK, plant_chimney_gear: STACK });
// the refinery (models.js writeRefinery, shared/refinery.js REFINERY): one of each part at full size where its layout
// has it, the spheres and the pipe rack's sections all
const RF = { ref_column: [-92, 0, -12], ref_column_gear: [-92, 0, -12], ref_sphere: [-12, 0, 26], ref_sphere_legs: [-12, 0, 26], ref_tank: [82, 0, -20], ref_tank_gear: [82, 0, -20],
  ref_rack: [-40, 0, 0], ref_pipes: [-40, 0, 0], ref_heater: [-24, 0, -26], ref_flare: [-128, 0, -36], ref_flare_bands: [-128, 0, -36] };
for (const [k, [x, y, z]] of Object.entries(RF)) PLANE_AT[k] = [x, y, z, 0, 0, 0];
const RF_SPHERES = [[10, 0, 26, 0, 0, 0], [32, 0, 26, 0, 0, 0]], RF_RACKS = [-20, 0, 20, 40].map((x) => [x, 0, 0, 0, 0, 0]);
// more copies of a part, where the game draws it more than once: [[x, y, z, yaw, pitch, roll], ...]
export const PART_EXTRA = { ref_sphere: RF_SPHERES, ref_sphere_legs: RF_SPHERES, ref_rack: RF_RACKS, ref_pipes: RF_RACKS, plant_tower: [TOWER_B], plant_tower_dark: [TOWER_B], dam_block: DAM_WALL.slice(1), dam_crest: DAM_WALL.slice(1), dam_road: [...DAM_WALL.slice(1), [0, 0, 0, 0, 0, 0]], plane_prop: [[-5, 1.32, -6.7, 0, 0, 0.7], [5, 1.32, -6.7, 0, 0, 1.4], [10, 1.32, -6.7, 0, 0, 2.1]] };
export const partAt = (name) => PLANE_AT[name] || (name === 'mag' || name === 'mag_round' ? RIFLE_MAG : name === 'gun_pistol_mag' ? [0, -0.04, 0.062, 0, -0.3, 0]
  : /^gun_[a-z]+_mag(_brass)?$/.test(name) ? GUN_MAG : name === 'rocket' || name === 'rocket_tip' ? ROCKET_IN : null);
