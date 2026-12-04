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
// the hydro dam (models.js writeDam): wall sections either side of the spillway, the powerhouse out at the foot of the
// sections' full 130 m (in the game they reach into the ground and the house stands at the dam's toe)
const DAM_WALL = [[-20, 0, 0, 0, 0, 0], [20, 0, 0, 0, 0, 0], [-40, 0, 0, 0, 0, 0], [40, 0, 0, 0, 0, 0]];
Object.assign(PLANE_AT, { dam_block: DAM_WALL[0], dam_crest: DAM_WALL[0], dam_road: DAM_WALL[0], dam_house: [45, -130, 127, 0, 0, 0], dam_house_dark: [45, -130, 127, 0, 0, 0] });   // (at the foot of the sections' full 130 m, beside the spillway, as damSite sets it)
// the power station (models.js writePlant, shared/plant.js PLANT): two towers, the hall, the chimney, as laid out
const TOWER_B = [-5, 0, 0, 0, 0, 0], HALL = [78, 0, 0, 0, 0, 0], STACK = [128, 0, -14, 0, 0, 0];
Object.assign(PLANE_AT, { plant_tower: [-95, 0, 0, 0, 0, 0], plant_tower_dark: [-95, 0, 0, 0, 0, 0], plant_hall: HALL, plant_hall_dark: HALL, plant_hall_gear: HALL,
  plant_chimney: STACK, plant_bands: STACK, plant_chimney_gear: STACK });
// the refinery (models.js writeRefinery, shared/refinery.js REFINERY): laid out whole as its layout has it - every column,
// sphere and tank at its scale (a copy's 7th number), the rack's sections; lab.js adds the pipes between them
const RL = { column: [[-92, -12, 1], [-74, 12, 0.8], [-56, -8, 0.68]], sphere: [[-12, 26, 1], [10, 26, 1], [32, 26, 1]], tank: [[82, -20, 1], [120, -20, 1], [82, 22, 0.75], [114, 22, 0.75]],
  rack: [-90, -70, -50, -30, -10, 10, 30, 50, 70].map((x) => [x, 0, 1]), heater: [[-24, -26, 1]], flare: [[-128, -36, 1]] };
const RF_MESHES = { column: ['ref_column', 'ref_column_gear'], sphere: ['ref_sphere', 'ref_sphere_legs'], tank: ['ref_tank', 'ref_tank_gear'], rack: ['ref_rack', 'ref_pipes'], heater: ['ref_heater'], flare: ['ref_flare', 'ref_flare_bands'] };
const RF_EXTRA = {};
for (const [kind, list] of Object.entries(RL)) for (const name of RF_MESHES[kind]) {
  const [[x, z, s], ...rest] = list;
  PLANE_AT[name] = [x, 0, z, 0, 0, 0, s];
  if (rest.length) RF_EXTRA[name] = rest.map(([x2, z2, s2]) => [x2, 0, z2, 0, 0, 0, s2]);
}
// the rocket launch site (models.js writeRocket, shared/rocket.js ROCKET): the pad, the tower and its two swing arms, the
// rocket on the mount with its four boosters, the four masts, the blockhouse (the spheres are the refinery's)
const LP_DECK = 2 + 9, LP_ARM = (y) => [13.5, 2 + 1 + y, 0, 0, 0, 0];
Object.assign(PLANE_AT, { lp_pad: [0, 0, 0, 0, 0, 0], lp_pad_dark: [0, 0, 0, 0, 0, 0], lp_tower: [17, 0, 0, 0, 0, 0], lp_arm: LP_ARM(55),
  lr_body: [0, LP_DECK, 0, 0, 0, 0], lr_dark: [0, LP_DECK, 0, 0, 0, 0], lp_mast: [-36, 0, -32, 0, 0, 0], lp_bunker: [78, 0, 52, 0, 0, 0] });
const LP_BOOST = [0, 1, 2, 3].map((k) => { const a = (k + 0.5) / 4 * Math.PI * 2; return [Math.cos(a) * 2.85, LP_DECK, Math.sin(a) * 2.85, 0, 0, 0]; });
PLANE_AT.lr_booster = PLANE_AT.lr_booster_dark = LP_BOOST[0];
const LP_EXTRA = { lp_arm: [LP_ARM(38)], lr_booster: LP_BOOST.slice(1), lr_booster_dark: LP_BOOST.slice(1), lp_mast: [[36, 0, -32, 0, 0, 0], [-36, 0, 32, 0, 0, 0], [36, 0, 32, 0, 0, 0]] };
// the crashed airliner (models.js writeWreck, shared/wreck.js WRECK): its pieces along the furrow, as it lies
const AW = (u, v) => [u, -0.6, v, 0, 0, 0];
Object.assign(PLANE_AT, { aw_tail: AW(0, 1.4), aw_tail_dark: AW(0, 1.4), aw_tail_paint: AW(0, 1.4), aw_aft: AW(12, 0), aw_aft_dark: AW(12, 0), aw_aft_paint: AW(12, 0),
  aw_fwd: AW(35, -1.2), aw_fwd_dark: AW(35, -1.2), aw_fwd_paint: AW(35, -1.2), aw_wing: AW(26, -3), aw_engine: AW(45, 8), aw_engine_dark: AW(45, 8) });
// a wind turbine (models.js writeTurbine, shared/turbines.js): as offshore, its tower on the monopile's deck 14 m up
Object.assign(PLANE_AT, { wt_base: [0, 0, 0, 0, 0, 0], wt_base_yellow: [0, 0, 0, 0, 0, 0], wt_tower: [0, 14, 0, 0, 0, 0], wt_nacelle: [0, 94, 0, 0, 0, 0],
  wt_hub: [0, 95.9, -4.2, 0, 0, 0], wt_blade: [0, 95.9, -4.6, 0, 0, 0.3] });
const WT_EXTRA = { wt_blade: [[0, 95.9, -4.6, 0, 0, 0.3 + 2.0944], [0, 95.9, -4.6, 0, 0, 0.3 + 4.1888]] };
// the radio telescope (models.js writeTelescope, shared/telescope.js): the mount turned, the dish tipped 35 degrees up
Object.assign(PLANE_AT, { rt_base: [0, 0, 0, 0, 0, 0], rt_dark: [0, 0, 0, 0, 0, 0], rt_mount: [0, 12, 0, 0.6, 0, 0], rt_dish: [0, 34, 0, 0.6, 0.6, 0] });
// the airship (models.js writeAirship): its propellers at their pods
Object.assign(PLANE_AT, { as_prop: [-7.5, -10.2, 1.6, 0, 0, 0.4] });
const AS_EXTRA = { as_prop: [[7.5, -10.2, 1.6, 0, 0, 1.2]] };
// the viaduct and its train (models.js writeViaduct / writeTrain, shared/railway.js): three spans in a row, the
// locomotive and a box wagon, a tank wagon and their frames on them
Object.assign(PLANE_AT, { vd_span: [0, 0, -25, 0, 0, 0], vd_rail: [0, 0, -25, 0, 0, 0], tr_loco: [0, 0, -20, 0, 0, 0], tr_loco_dark: [0, 0, -20, 0, 0, 0],
  tr_wagon: [0, 0, -2, 0, 0, 0], tr_tanker: [0, 0, 13.5, 0, 0, 0], tr_under: [0, 0, -2, 0, 0, 0] });
const VD_EXTRA = { vd_span: [[0, 0, 0, 0, 0, 0], [0, 0, 25, 0, 0, 0]], vd_rail: [[0, 0, 0, 0, 0, 0], [0, 0, 25, 0, 0, 0]], tr_under: [[0, 0, 13.5, 0, 0, 0]] };
// the ski jump (models.js writeSkijump): the inrun 70 m up, the judges' tower beside where its landing hill would be
Object.assign(PLANE_AT, { sj_inrun: [0, 70, 0, 0, 0, 0], sj_dark: [0, 70, 0, 0, 0, 0], sj_judges: [30, 0, 120, 0, 0, 0], sj_judges_dark: [30, 0, 120, 0, 0, 0] });
// the solar power tower (models.js writeSolarTower / writeSolarField): a row of heliostats' pedestals in front of it
Object.assign(PLANE_AT, { cs_heliostat: [0, 0, 30, 0, 0, 0] });
// the castle (models.js writeCastle): on its whole base (30 m: the game scales it to the crag)
Object.assign(PLANE_AT, { ca_stone: [0, 30, 0, 0, 0, 0], ca_roof: [0, 30, 0, 0, 0, 0], ca_dark: [0, 30, 0, 0, 0, 0], ca_base: [0, 30, 0, 0, 0, 0] });
// the bucket-wheel excavator (models.js writeExcavator): its wheel at the boom's head (EXCAVATOR.wheel)
Object.assign(PLANE_AT, { bx_wheel: [0, 14, -62, 0, 0, 0] });
// the howitzer (models.js writeBarrels): its barrel on the trunnion at its firing elevation (ARTY.elev)
Object.assign(PLANE_AT, { hz_barrel: [0, 1.55, 0, 0, 0.55, 0] });
// the racing yacht (models.js writeYacht): its sails on the mast's foot
Object.assign(PLANE_AT, { yt_sail: [0, 0, -1, 0, 0, 0] });
const CS_EXTRA = { cs_heliostat: [[-12, 0, 30, 0, 0, 0], [12, 0, 30, 0, 0, 0], [-6, 0, 44, 0, 0, 0], [6, 0, 44, 0, 0, 0]] };
// more copies of a part, where the game draws it more than once: [[x, y, z, yaw, pitch, roll], ...]
export const PART_EXTRA = { ...RF_EXTRA, ...LP_EXTRA, ...WT_EXTRA, ...AS_EXTRA, ...VD_EXTRA, ...CS_EXTRA, plant_tower: [TOWER_B], plant_tower_dark: [TOWER_B], dam_block: DAM_WALL.slice(1), dam_crest: DAM_WALL.slice(1), dam_road: [...DAM_WALL.slice(1), [0, 0, 0, 0, 0, 0]], plane_prop: [[-5, 1.32, -6.7, 0, 0, 0.7], [5, 1.32, -6.7, 0, 0, 1.4], [10, 1.32, -6.7, 0, 0, 2.1]] };
export const partAt = (name) => PLANE_AT[name] || (name === 'mag' || name === 'mag_round' ? RIFLE_MAG : name === 'gun_pistol_mag' ? [0, -0.04, 0.062, 0, -0.3, 0]
  : /^gun_[a-z]+_mag(_brass)?$/.test(name) ? GUN_MAG : name === 'rocket' || name === 'rocket_tip' ? ROCKET_IN : null);
