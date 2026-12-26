// Where a map's scenery past the combat area stands: every showpiece, battery, camp and course, each clear of those placed
// before it, worked out from the map alone (each piece's own rules are in its file). Plain data: the server works it out off
// its loop's thread and sends it beside the map (server/maps.js, /maps/<hash>.scenery), a few KB in place of 30-75 ms of every
// player's main thread at each change of map, and the same for everyone whatever their browser's rounding; a page without it
// (no server, or it hasn't come) works it out itself, as here. Scenery only: nothing in it is collided with - the solid pieces
// (dam, power station, refinery, launch site, wreck) are liveMap's.
import { damCovers, lakeStrips } from './dam.js';
import { plantCovers } from './plant.js';
import { refineryCovers } from './refinery.js';
import { rocketCovers } from './rocket.js';
import { carrierCourses } from './carrier.js';
import { portSite } from './port.js';
import { regattaCourse, REGATTA } from './regatta.js';
import { oilrigSite, OILRIG } from './oilrig.js';
import { excavatorSite } from './excavator.js';
import { railwaySite } from './railway.js';
import { plumeSites } from './plumes.js';
import { balloonFlights } from './balloons.js';
import { gliderFlights } from './paragliders.js';
import { airshipCourse } from './airship.js';
import { freighterSite } from './freighter.js';
import { telescopeSite, TELESCOPE } from './telescope.js';
import { skijumpSite } from './skijump.js';
import { chairliftSite } from './chairlift.js';
import { windFarm } from './turbines.js';
import { waterfallSite } from './waterfall.js';
import { castleSite, CASTLE } from './castle.js';
import { solarSite, SOLAR } from './solar.js';
import { artillerySites, ARTY } from './artillery.js';
import { avalancheSites } from './avalanche.js';
import { warshipCourses, WARSHIPS } from './warships.js';
import { convoySite } from './convoy.js';
import { medevacSites, medLocal } from './medevac.js';
import { mlrsSites } from './mlrs.js';
import { supplySites } from './supply.js';
import { kiteSites } from './kiteballoon.js';
import { villageSite } from './village.js';
import { armourSite, ARMOUR } from './armour.js';
import { seaLane } from './seaconvoy.js';
import { dogfightField } from './dogfight.js';
import { nightPosts } from './searchlights.js';
import { flareField } from './flares.js';
import { airWar } from './airwar.js';
import { landingSites } from './landing.js';

// what the places hold and mean, by number: raise it when that changes, so a page and a server of different builds never read each
// other's (the page then places the scenery itself)
export const SCENERY_V = 1;

// map: a live map as it was generated (nothing destroyed in it yet) -> the places, by piece (null or an empty list: this map
// has none), and `cut`: which of the land past the edge's trees stood where something does now, by their place in
// map.skirt.trees. The map isn't changed (settleScenery does that)
export function placeScenery(map) {
  const all = map.skirt?.trees ?? [], S = { v: SCENERY_V }, near = (x, z, r, px, pz, pr) => Math.hypot(x - px, z - pz) < r + pr;
  try {
    const keep = (f) => { if (map.skirt) map.skirt.trees = map.skirt.trees.filter(f); };   // (as each piece is placed: a later one may look at the trees left)
    const dam = map.dam, plant = map.plant, refinery = map.refinery, rocket = map.rocket;
    S.strips = dam ? lakeStrips(map, dam) : null;   // (the reservoir's water)
    if (dam) keep((t) => !damCovers(dam, t.x, t.z) || map.heightAt(t.x, t.z) > dam.lake.y + 1);
    if (plant) keep((t) => !plantCovers(plant, t.x, t.z));
    if (refinery) keep((t) => !refineryCovers(refinery, t.x, t.z));
    const port = S.port = portSite(map), regatta = S.regatta = regattaCourse(map), oilrig = S.oilrig = oilrigSite(map), digger = S.excavator = excavatorSite(map);
    if (digger) keep((t) => Math.hypot(t.x - digger.x, t.z - digger.z) > 75);
    const rail = S.railway = railwaySite(map);
    if (rail) keep((t) => Math.abs(t.x - rail.x) > 6);
    S.plumes = plumeSites(map);
    S.balloons = balloonFlights(map); S.gliders = gliderFlights(map); S.airship = airshipCourse(map);
    const freighter = S.freighter = freighterSite(map), scope = S.telescope = telescopeSite(map);
    const jump = S.skijump = skijumpSite(map, scope);   // (the other side from the telescope)
    if (jump) keep((t) => { const u = (t.x - jump.x) * jump.dx + (t.z - jump.z) * jump.dz, v = (t.x - jump.x) * jump.dz - (t.z - jump.z) * jump.dx; return !(u > -15 && u < 230 && Math.abs(v) < 34); });
    const lift = S.chairlift = chairliftSite(map, jump);
    if (lift) keep((t) => { const p0 = lift.pts[0], u = (t.x - p0.x) * lift.dx + (t.z - p0.z) * lift.dz, v = (t.x - p0.x) * lift.dz - (t.z - p0.z) * lift.dx; return !(u > -10 && u < lift.len + 10 && Math.abs(v) < 9); });
    if (scope) keep((t) => Math.hypot(t.x - scope.x, t.z - scope.z) > TELESCOPE.r + 14);
    const farm = S.turbines = windFarm(map);
    for (const w of farm) if (!w.sea) keep((t) => Math.hypot(t.x - w.x, t.z - w.z) > 9);
    const falls = S.waterfall = waterfallSite(map, { rail, dam });
    if (falls) keep((t) => !falls.pts.some((p) => Math.hypot(t.x - p[0], t.z - p[2]) < 8));
    const castle = S.castle = castleSite(map, { rail, plant, turbines: farm });
    if (castle) keep((t) => Math.hypot(t.x - castle.x, t.z - castle.z) > CASTLE.r + 14);
    if (rocket) keep((t) => !rocketCovers(rocket, t.x, t.z));
    const solar = S.solar = solarSite(map, (x, z, p) => (refinery && refineryCovers(refinery, x, z, p)) || (rocket && rocketCovers(rocket, x, z, p)));
    if (solar) keep((t) => Math.hypot(t.x - solar.x, t.z - solar.z) > SOLAR.r1 + 8);
    // the war past the edge, clear of every showpiece above
    const clearOf = (x, z, r) => {
      if (dam && damCovers(dam, x, z, r)) return false;
      if (plant && plantCovers(plant, x, z, r)) return false;
      if (refinery && refineryCovers(refinery, x, z, r)) return false;
      if (rocket && rocketCovers(rocket, x, z, r)) return false;
      if (solar && near(x, z, r, solar.x, solar.z, SOLAR.r1 + 10)) return false;
      if (digger && near(x, z, r, digger.x, digger.z, 80)) return false;
      if (castle && near(x, z, r, castle.x, castle.z, 50)) return false;
      if (rail && Math.abs(x - rail.x) < r + 15) return false;
      if (scope && near(x, z, r, scope.x, scope.z, 35)) return false;
      if (farm.some((t) => near(x, z, r, t.x, t.z, 30))) return false;
      if (jump) for (let u = -20; u <= 260; u += 40) if (near(x, z, r, jump.x + jump.dx * u, jump.z + jump.dz * u, 40)) return false;
      if (lift && lift.pts.some((p) => near(x, z, r, p.x, p.z, 20))) return false;
      if (falls && falls.pts.some((p) => near(x, z, r, p[0], p[2], 20))) return false;
      return true;
    };
    const arty = S.artillery = artillerySites(map, clearOf);
    S.avalanches = avalancheSites(map, clearOf);
    const navy = S.warships = warshipCourses(map), convoy = S.convoy = convoySite(map, clearOf);
    if (convoy) keep((t) => !convoy.cars.some((c) => Math.hypot(t.x - c.x, t.z - c.z) < 6));
    const courses = S.carriers = carrierCourses(map), lanes = courses.map((C) => C.side * C.D);
    // (rear: whether r m round (x, z) is clear of the showpieces and of what's been laid out behind the lines so far: each piece
    // added to it as the next is placed)
    let rear = (x, z, r) => clearOf(x, z, r) && !arty.some((A) => A && Math.hypot(x - A.x, z - A.z) < r + ARTY.guns * ARTY.gap / 2 + 20)
      && !(convoy && convoy.cars.some((c) => Math.hypot(x - c.x, z - c.z) < r + 8));
    const also = (f) => { const was = rear; rear = (x, z, r) => was(x, z, r) && f(x, z, r); };
    // each side's field hospital and its landing zone (on the archipelago its hospital ship, clear of all that sails or stands there)
    const med = S.medevac = medevacSites(map, (x, z, r) => rear(x, z, r)
      && !lanes.some((D) => Math.abs(z - D) < r + 40)
      && !(navy || []).some((C) => C && Math.abs(x - C.x) < WARSHIPS.a + WARSHIPS.b + r && Math.abs(z - C.z) < WARSHIPS.b + r)
      && !(regatta && Math.abs(x - regatta.cx) < REGATTA.a + REGATTA.b + r && Math.abs(z - regatta.cz) < REGATTA.b + r)
      && !(freighter && Math.hypot(x - freighter.x, z - freighter.z) < r + 80)
      && !(oilrig && Math.hypot(x - oilrig.x, z - oilrig.z) < r + OILRIG.r)
      && !(port && Math.sign(x) === port.side && Math.abs(x) > Math.abs(port.shipX) - 40 - r));
    also((x, z, r) => !med.some((M) => M && (Math.hypot(x - M.pad.x, z - M.pad.z) < r + 60 || Math.hypot(x - M.lz.x, z - M.lz.z) < r + 20)));
    const rkt = S.mlrs = mlrsSites(map, rear);
    also((x, z, r) => !rkt.some((M) => M && Math.hypot(x - M.x, z - M.z) < r + 25));
    const sup = S.supply = supplySites(map, rear);
    also((x, z, r) => !sup.some((M) => M && Math.hypot(x - M.dump.x, z - M.dump.z) < r + 40));
    const kite = S.kites = kiteSites(map, rear);
    // the burning village on the front, and the tank clash past the other edge from it where it can
    also((x, z, r) => !kite.some((M) => M && Math.hypot(x - M.winch.x, z - M.winch.z) < r + 60));
    const vil = S.village = villageSite(map, (x, z, r) => rear(x, z, r) && !S.plumes.some((p) => Math.hypot(x - p.x, z - p.z) < r + 60)
      && !(map.skirt?.farms || []).some((f) => Math.hypot(x - f.x, z - f.z) < r + 20));
    const clash = S.armour = armourSite(map, (x, z, r) => rear(x, z, r) && !(vil && vil.houses.some((H) => Math.hypot(x - H.x, z - H.z) < r + 20))
      && !(map.skirt?.farms || []).some((f) => Math.hypot(x - f.x, z - f.z) < r + 15), vil ? vil.side : 0);
    S.seaLane = seaLane(map, (z) => !(freighter && Math.abs(z - freighter.z) < 120) && !(regatta && Math.abs(z - regatta.cz) < REGATTA.b + 120));
    S.dogfight = dogfightField(map);
    if (clash) keep((t) => !clash.lanes.some((ls) => ls.some((L) => Math.abs(t.z - L.z - ARMOUR.spread / 4) < ARMOUR.spread / 4 + 6 && (t.x - L.fx) * -L.dir > -ARMOUR.back - 8 && (t.x - L.fx) * -L.dir < ARMOUR.rear + 8)));
    if (vil) keep((t) => !vil.houses.some((H) => Math.hypot(t.x - H.x, t.z - H.z) < Math.max(H.L, H.D) / 2 + (H.church ? 9 : 5)));
    for (const M of sup) if (M) keep((t) => Math.abs(t.z - M.dump.z) > 14 || Math.sign(t.x) !== M.side || Math.abs(t.x) < Math.abs(M.dump.x) - 30);
    const lp = [0, 0];
    for (const M of med) if (M && !M.sea) keep((t) => Math.hypot(t.x - M.lz.x, t.z - M.lz.z) > 22 && medLocal(M, t.x, t.z, lp).some((v, i) => i ? v < -18 || v > 18 : v < -20 || v > 62));
    S.night = nightPosts(map); S.flares = flareField(map);
    S.airwar = airWar(map, skyHeight(map, S));
    // the archipelago's amphibious landings, each side's run in clear of all that sails or stands there
    S.landing = landingSites(map, lanes, (x, z) => {
      for (const C of navy || []) if (C && Math.abs(x - C.x) < WARSHIPS.a + WARSHIPS.b + 40 && Math.abs(z - C.z) < WARSHIPS.b + 40) return false;
      if (regatta && Math.abs(x - regatta.cx) < REGATTA.a + REGATTA.b + 40 && Math.abs(z - regatta.cz) < REGATTA.b + 40) return false;
      if (freighter && Math.hypot(x - freighter.x, z - freighter.z) < 110) return false;
      if (med.some((M) => M && M.ship && Math.abs(x - M.ship.x) < 40 && Math.abs(z - M.ship.z) < 110)) return false;   // (the hospital ships)
      if (oilrig && Math.hypot(x - oilrig.x, z - oilrig.z) < OILRIG.r + 40) return false;
      if (port && Math.sign(x) === port.side && Math.abs(x) > Math.abs(port.shipX) - 60 && Math.abs(z) < 300) return false;
      return true;
    });
    for (const A of arty) if (A) keep((t) => !(Math.abs(t.x - A.x) < 12 && Math.abs(t.z - A.z) < ARTY.guns * ARTY.gap / 2 + 12));
    if (map.skirt) { const left = new Set(map.skirt.trees); S.cut = []; all.forEach((t, i) => { if (!left.has(t)) S.cut.push(i); }); }
    for (const o of looksAt(S)) delete o.map;   // (data alone: settleScenery gives it back)
  } finally { if (map.skirt) map.skirt.trees = all; }
  return S;
}
// the pieces that look at the ground as they move (their rules read `map` off them)
const looksAt = (S) => [S.dogfight, S.flares, S.armour, ...S.supply, ...S.kites, ...S.landing].filter(Boolean);

// how high the airship flies over this map, which the air war, the paradrops and the bombers fly over
export const skyHeight = (map, S) => (S.airship ? S.airship.y : (map.heightAt(0, 0) || 0) + 240);

// the places put to use on this map, once: the pieces that look at it given it, the trees where something stands now taken away
export function settleScenery(map, S) {
  for (const o of looksAt(S)) o.map = map;
  if (!map.skirt || !S.cut?.length) return;
  const gone = new Set(S.cut);
  map.skirt.trees = map.skirt.trees.filter((t, i) => !gone.has(i));
}
