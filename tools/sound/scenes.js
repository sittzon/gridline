// The sound lab's scenes: each one plays the game's own Audio (public/js/audio.js) into an OfflineAudioContext.
// The listener stands at the origin facing -z; ahead(d) is a point d metres in front, side(d) to the right.
// play(a, h): a is the Audio, h.at(t, fn) runs fn at t seconds into the render (for anything that unfolds: engines,
// reload stages, repeated shots), h.every(dt, from, to, fn(t)) runs it at every step.
// ambience: true starts the wind bed and creatures (setWeather is then the scene's to call).
const ahead = (d, y = 0) => [0, y, -d];
const side = (d, y = 0) => [d, y, 0];
const burst = (h, n, dt, fn) => { for (let i = 0; i < n; i++) h.at(0.05 + i * dt, fn); };
// a vehicle driving: speed and throttle as functions of time, from 6 m ahead
const drive = (type, secs, speed, throttle, pos = ahead(6)) => (a, h) => h.every(1 / 30, 0, secs - 0.4, (t) => {
  a.engine(1, type, pos, throttle(t), speed(t), Math.round(t * 30));
  a.pruneEngines(Math.round(t * 30));
});

// a rocket's motor in flight from t0 to t1, at(s) its place s seconds after t0
const rocket = (a, h, t0, t1, at, vel) => { h.every(1 / 60, t0, t1, (t) => { const f = Math.round(t * 60); a.rocketFlight?.(7, at(t - t0), vel, f); a.pruneEngines(f); }); h.at(t1 + 0.02, () => a.pruneEngines(1e6)); };

export const SCENES = [
  // weapons
  { id: 'rifle-local', group: 'weapons', secs: 1.6, desc: 'your own rifle, one shot', play: (a) => a.shot(null, 0, true) },
  { id: 'rifle-burst-local', group: 'weapons', secs: 2.2, desc: 'your own rifle, 6 rounds at 650 rpm', play: (a, h) => burst(h, 6, 60 / 650, () => a.shot(null, 0, true)) },
  { id: 'shotgun-local', group: 'weapons', secs: 2, desc: 'your own M-12 shotgun, two shots', play: (a, h) => { const snd = { rate: 0.72, weight: 1.9 }; h.at(0.05, () => a.shot(null, 0, true, snd)); h.at(0.9, () => a.shot(null, 0, true, snd)); } },
  { id: 'shotgun-40m', group: 'weapons', secs: 2, desc: 'an M-12 shotgun 40 m ahead', play: (a) => a.shot(ahead(40), 0, false, { rate: 0.72, weight: 1.9 }) },
  { id: 'smoke-pop-10m', group: 'weapons', secs: 6.5, desc: 'a smoke grenade popping 10 m ahead, hissing out', play: (a) => a.smokePop(ahead(10)) },
  { id: 'suppressed-local', group: 'weapons', secs: 1.6, desc: 'your own suppressed AR-7, 4 rounds', play: (a, h) => burst(h, 4, 60 / 650, () => a.shot(null, 0, true, { rate: 1, weight: 1, quiet: true })) },
  { id: 'suppressed-30m', group: 'weapons', secs: 1.4, desc: 'a suppressed rifle 30 m ahead', play: (a) => a.shot(ahead(30), 0, false, { rate: 1, weight: 1, quiet: true }) },
  { id: 'rifle-40m', group: 'weapons', secs: 2, desc: 'a rifle 40 m ahead', play: (a) => a.shot(ahead(40), 0, false) },
  { id: 'rifle-150m', group: 'weapons', secs: 2.4, desc: 'a rifle 150 m ahead', play: (a) => a.shot(ahead(150), 0, false) },
  { id: 'rifle-400m', group: 'weapons', secs: 3, desc: 'a rifle 400 m ahead', play: (a) => a.shot(ahead(400), 0, false) },
  { id: 'launcher-local', group: 'weapons', secs: 3, desc: 'your own rocket launcher', play: (a) => a.shot(null, 1, true) },
  { id: 'launcher-12m', group: 'weapons', secs: 3, desc: 'a rocket launcher 12 m ahead', play: (a) => a.shot(ahead(12), 1, false) },
  { id: 'launcher-40m', group: 'weapons', secs: 3, desc: 'a rocket launcher 40 m ahead', play: (a) => a.shot(ahead(40), 1, false) },
  { id: 'launcher-150m', group: 'weapons', secs: 3.5, desc: 'a rocket launcher 150 m ahead', play: (a) => a.shot(ahead(150), 1, false) },
  { id: 'launcher-400m', group: 'weapons', secs: 4.5, desc: 'a rocket launcher 400 m ahead', play: (a) => a.shot(ahead(400), 1, false) },
  // (synth: the sound files left out - what plays where they are off or haven't loaded)
  { id: 'launcher-local-synth', group: 'weapons', secs: 3, synth: true, desc: 'your own rocket launcher, the synthesised fallback', play: (a) => a.shot(null, 1, true) },
  { id: 'launcher-40m-synth', group: 'weapons', secs: 3, synth: true, desc: 'a rocket launcher 40 m ahead, the synthesised fallback', play: (a) => a.shot(ahead(40), 1, false) },
  { id: 'launcher-shot-and-flight', group: 'weapons', secs: 4, desc: 'your own rocket launcher and its rocket flying off', play: (a, h) => { a.shot(null, 1, true); rocket(a, h, 0.1, 3.5, (t) => ahead(1 + 75 * t), [0, 0, -75]); } },
  { id: 'rocket-incoming', group: 'weapons', secs: 4, desc: 'a rocket fired 150 m ahead, passing 4 m to the right', play: (a, h) => { a.shot(ahead(150), 1, false); rocket(a, h, 0.05, 3.2, (t) => [4, 0, -150 + 75 * t], [0, 0, 75]); } },
  { id: 'mg-burst-local', group: 'weapons', secs: 2.4, desc: 'your own vehicle MG, 8 rounds', play: (a, h) => burst(h, 8, 0.11, () => a.mg(null, true)) },
  { id: 'mg-100m', group: 'weapons', secs: 2.4, desc: 'a vehicle MG 100 m ahead, 5 rounds', play: (a, h) => burst(h, 5, 0.11, () => a.mg(ahead(100), false)) },
  { id: 'cannon-local', group: 'weapons', secs: 4, desc: 'your own tank gun, with the loader', play: (a) => a.cannon(null, true) },
  { id: 'cannon-15m', group: 'weapons', secs: 4, desc: 'a tank gun 15 m ahead', play: (a) => a.cannon(ahead(15), false) },
  { id: 'cannon-60m', group: 'weapons', secs: 4, desc: 'a tank gun 60 m ahead', play: (a) => a.cannon(ahead(60), false) },
  { id: 'cannon-200m', group: 'weapons', secs: 4, desc: 'a tank gun 200 m ahead', play: (a) => a.cannon(ahead(200), false) },
  { id: 'cannon-600m', group: 'weapons', secs: 5, desc: 'a tank gun 600 m ahead', play: (a) => a.cannon(ahead(600), false) },
  { id: 'knife', group: 'weapons', secs: 0.8, desc: 'knife swing that connects', play: (a) => a.knife(null, 3) },
  { id: 'reload', group: 'weapons', secs: 2.6, desc: 'magazine release, seat, bolt', play: (a, h) => { h.at(0.05, () => a.reload('release')); h.at(1.1, () => a.reload('seat')); h.at(1.7, () => a.reload('bolt')); } },
  { id: 'breech-ready', group: 'weapons', secs: 0.8, desc: 'tank gun loaded', play: (a) => a.breechReady() },
  { id: 'whiz', group: 'weapons', secs: 0.6, desc: 'a round passing close on the right', play: (a) => a.whiz(side(2, 0.5)) },
  // explosions and destruction
  { id: 'explosion-20m', group: 'explosions', secs: 4, desc: 'big explosion 20 m ahead', play: (a) => a.explosion(ahead(20), true) },
  { id: 'explosion-150m', group: 'explosions', secs: 4.5, desc: 'big explosion 150 m ahead', play: (a) => a.explosion(ahead(150), true) },
  { id: 'grenade-15m', group: 'explosions', secs: 3.5, desc: 'small explosion 15 m ahead', play: (a) => a.explosion(ahead(15), false) },
  { id: 'vehicle-explosion-40m', group: 'explosions', secs: 4.5, desc: 'a vehicle blowing up 40 m ahead', play: (a) => a.vehicleExplosion(ahead(40)) },
  { id: 'crumble-30m', group: 'explosions', secs: 2.5, desc: 'masonry coming down 30 m ahead', play: (a) => a.crumble(ahead(30)) },
  { id: 'mast-fall-200m', group: 'explosions', secs: 14, desc: 'radio mast: snap, groans, crash, 200 m ahead', play: (a, h) => {
    h.at(0.05, () => a.mastSnap(ahead(200))); h.at(1.6, () => a.mastGroan(ahead(200), 0.3)); h.at(3.0, () => a.mastGroan(ahead(200), 0.8));
    h.at(4.2, () => a.mastCrash(ahead(190), [ahead(200), ahead(180), ahead(160), ahead(140)]));
  } },
  { id: 'thunder-600m', group: 'explosions', secs: 7, desc: 'thunder 600 m away', play: (a) => a.thunder(600) },
  // impacts and world
  { id: 'impacts', group: 'world', secs: 2.6, desc: 'bullet hits 10 m ahead: soft, wood, stone, metal, glass', play: (a, h) => [0, 1, 2, 3, 4].forEach((s, i) => h.at(0.05 + i * 0.5, () => a.impact(ahead(10), s ? 2 : 1, s, true))) },
  { id: 'door-open-close', group: 'world', secs: 2.2, desc: 'a door 3 m ahead opening, then shutting', play: (a, h) => { h.at(0.05, () => a.door(ahead(3), true)); h.at(1.2, () => a.door(ahead(3), false)); } },
  { id: 'glass', group: 'world', secs: 1.2, desc: 'a window breaking 8 m ahead', play: (a) => a.glass(ahead(8)) },
  { id: 'steps', group: 'world', secs: 3.2, desc: 'your footsteps: 4 on dirt, 4 soft, 4 on snow', play: (a, h) => { for (let i = 0; i < 12; i++) h.at(0.05 + i * 0.26, () => a.step(null, true, i >= 4 && i < 8, i >= 8)); } },
  { id: 'steps-surfaces', group: 'world', secs: 8.6, desc: 'your footsteps, 4 each on dirt, grass, wood, stone, metal, snow, sand, water', play: (a, h) => ['dirt', 'grass', 'wood', 'stone', 'metal', 'snow', 'sand', 'water'].forEach((sf, j) => { for (let i = 0; i < 4; i++) h.at(0.05 + j * 1.06 + i * 0.26, () => a.step(null, true, false, sf === 'snow', sf)); }) },
  { id: 'fire-20m', group: 'world', secs: 8, desc: 'a tree burning 20 m ahead, dying down over the last three seconds', play: (a, h) => h.every(1 / 60, 0.05, 7.6, (t) => a.fires(t < 7 ? [{ id: 1, x: 0, y: 4, z: -20, k: Math.min(1, Math.max(0.1, (7 - t) / 3)) }] : [], Math.round(t * 60))) },
  { id: 'splash', group: 'world', secs: 1.5, desc: 'splash 5 m ahead', play: (a) => a.splash(ahead(5)) },
  // UI and feedback
  { id: 'moves', group: 'foley', secs: 2.4, desc: 'a vault, a mantle, a slide (one\'s own)', play: (a, h) => { h.at(0.05, () => a.vault(null)); h.at(0.7, () => a.vault(null, true)); h.at(1.4, () => a.slide(null)); } },
  { id: 'vehicle-hits', group: 'ui', secs: 1.8, desc: 'hits on vehicles: tank armour, a glance off it, a jeep, a kill', play: (a, h) => { h.at(0.05, () => a.vehicleHit(true, false, false)); h.at(0.5, () => a.vehicleHit(true, true, false)); h.at(0.95, () => a.vehicleHit(false, false, false)); h.at(1.35, () => a.vehicleHit(true, false, true)); } },
  { id: 'hit-markers', group: 'ui', secs: 1.4, desc: 'hit, headshot, kill', play: (a, h) => { h.at(0.05, () => a.hit(false, false)); h.at(0.45, () => a.hit(true, false)); h.at(0.85, () => a.hit(false, true)); } },
  { id: 'kill-stings', group: 'ui', secs: 2.4, desc: 'kill sting x1..x4, then a headshot', play: (a, h) => { for (let i = 1; i <= 4; i++) h.at(0.05 + (i - 1) * 0.45, () => a.killSting(i)); h.at(1.9, () => a.killSting(1, true)); } },
  { id: 'hurt', group: 'ui', secs: 1.2, desc: 'taking a hit from the left, then on armour', play: (a, h) => { h.at(0.05, () => a.hurt(Math.PI / 2)); h.at(0.6, () => a.hurt(null, true)); } },
  { id: 'flag-tones', group: 'ui', secs: 1.6, desc: 'flag taken, flag lost', play: (a, h) => { h.at(0.05, () => a.flagTone(true)); h.at(0.8, () => a.flagTone(false)); } },
  // vehicles (one voice 6 m ahead)
  { id: 'tank-pull-away', group: 'vehicles', secs: 9, desc: 'tank: idle, full throttle to 13 m/s, lift off', play: drive(0, 9, (t) => Math.max(0, Math.min(13, (t - 1.5) * 2.2)), (t) => (t < 1.5 ? 0 : t < 7 ? 1 : 0.1)) },
  { id: 'jeep-pull-away', group: 'vehicles', secs: 10, desc: 'jeep: idle, full throttle through the gears to 27 m/s, lift off', play: drive(1, 10, (t) => Math.max(0, Math.min(27, (t - 1.5) * 4)), (t) => (t < 1.5 ? 0 : t < 8.5 ? 1 : 0)) },
  { id: 'boat-pull-away', group: 'vehicles', secs: 9, desc: 'patrol boat: idle, onto the plane, to 24 m/s', play: drive(4, 9, (t) => Math.max(0, Math.min(24, (t - 1.5) * 3.6)), (t) => (t < 1.5 ? 0 : 1)) },
  { id: 'heli-spool', group: 'vehicles', secs: 12, desc: 'helicopter 15 m ahead: rotors spooling up, flying', play: (a, h) => h.every(1 / 30, 0, 11.6, (t) => {
    const f = Math.round(t * 30), rotor = Math.min(30, Math.max(0, (t - 0.5) * 5));
    a.engine(1, 2, ahead(15, 3), rotor > 10 ? 1 : 0, 0, f, rotor); a.pruneEngines(f);
  }) },
  // ambience (the wind bed and creatures on)
  { id: 'ambience-day', group: 'ambience', secs: 12, ambience: true, desc: 'a calm morning, wind 4 m/s', play: (a, h) => h.every(1 / 10, 0, 12, () => a.setWeather(4, 0, false, 7.5)) },
  { id: 'ambience-storm', group: 'ambience', secs: 12, ambience: true, desc: 'storm: wind 18 m/s, heavy rain, thunder', play: (a, h) => { h.every(1 / 10, 0, 12, () => a.setWeather(18, 1, false, 15)); h.at(4, () => a.thunder(350)); } },
  { id: 'ambience-night', group: 'ambience', secs: 12, ambience: true, desc: 'a still night, wind 2 m/s', play: (a, h) => h.every(1 / 10, 0, 12, () => a.setWeather(2, 0, false, 23)) },
];
