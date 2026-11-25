# Adaptive quality plan

Goal: the best picture at the highest steady frame rate, with nothing for the player to set. On phones frame rate and
resolution come before effects. Any dial can be pinned by hand. The controller lives in fieldkit.

Status: investigation and plan, against `95091e3` (2026-11-22). Phases 1-5 are implemented on branch
`adaptive-phase1` (2026-11-23); Phase 0 (measurements on real phones) is not, so Phase 5's done criteria are
unverified. Phase 4's steps are ordered by this plan, not yet by cost
measured on each device class (`BF.benchSteps()` measures it).

## Summary

1. **Today's controller mistakes hitches for load.** One doubled frame every 2 s, with 7 ms of work in a 33 ms budget,
   drives it to 45% resolution and relief 8. Trimming the two worst frames of each window fixes that (tested on a copy).
2. **"Auto" can only subtract.** Phones start on Low at 30 fps and desktops at 40. However strong the device, auto
   never goes above either.
3. **There is no CPU dial.** All eight relief levels took render JS from 0.8 to 0.6 ms of a ~4 ms frame. When the CPU is
   the limit, the controller turns effects and resolution back *up* and has nothing to turn down. This is the
   iPhone 12's case.
4. **Manual override is broken.** Since `7dc8ab4` a changed setting isn't applied until the next Deploy from the title.
5. **Proposal:** small fixes first, then make CPU work adjustable, then replace `AdaptiveQuality` with a governor that
   owns three tracks (frame-rate tier, CPU detail, GPU detail), finds what limits the frame and moves only that track.

## How this was checked

| Label | Method | What it can't tell us |
|---|---|---|
| code | Read the source | |
| sim | The real `AdaptiveQuality` and a copy of the frame gate, on modelled devices (CPU, GPU queue, vsync) | Real cost curves, heat, clock scaling |
| live | Chromium pane on an M1 Pro, East Glen with bots, desktop and emulated-phone code paths | Phone speed, WebKit. The pane was hidden and delivered ~30 Hz with 1 s gaps, so its fps figures are not used |
| web | Browser documentation and bug trackers | Partly second-hand |

Nothing was measured on an iPhone. Phase 0 exists to close that gap.

## What is wrong today

### Bugs

| # | Finding | Effect | Evidence |
|---|---|---|---|
| B1 | A miss is "window mean more than 4% over budget". In a 24-frame window one doubled frame is 4.2% | Periodic hitches ratchet quality to the floor (table below) | sim, direct feed |
| B2 | `7dc8ab4` removed the line adding `change` listeners to the settings along with the bot slider | Quality, fps, resolution, FOV, volume, sensitivity, invert and toggle aim all ignore changes in game | code, live |
| B3 | An external 30 Hz limit (energy saver, low power) reads as slow frames. `capWatch` detects it but doesn't tell the controller | Desktop: relief 8 within 26 s, then periodic resolution flicker, at 5 ms of work | sim |
| B4 | Deploy from the title calls `applySettings` and so `dynRes.reset()` | Whatever was learned is dropped: every join starts at full scale and relief 0 | code |
| B5 | The same call saves quality, fps and resolution on every join | Saved values can't be read as choices. A new Auto default needs new keys or no returning player gets it | code, live |
| B6 | The refresh estimate is a minimum over noisy p10 samples and only ratchets down | 7.6 ms measured on a 120 Hz display (8.33) | live |
| B7 | 40 fps on a 60 Hz display alternates 16.7 and 33.3 ms | Every frame differs from the one before: steady judder, on the desktop default | code, sim |
| B8 | Relief level 2 changes nothing on the Low preset | A 3 s wait for nothing on every phone | code |
| B9 | Named resolutions ignore the preset's scale | "1080p" isn't 1080p on Low or Medium | code |
| B10 | The pause menu is disabled on touch (`wantPause`) | A phone player can't override anything in game | code |

B1, ten simulated minutes, 7 ms of work outside the hitches:

| Cap | Hitch | fps | Resolution | Relief |
|---|---|---|---|---|
| 30, touch | 55 ms every 2 s | 29.7 | 57% | 6.4 |
| 30, touch | 80 ms every 5 s | 29.7 | 45% | 8.0 |
| 30, touch | 120 ms every 10 s | 29.8 | 81% | 5.4 |
| 40, desktop | 55 ms every 5 s | 39.6 | 61% | 6.8 |
| 40, desktop | 55 ms every 30 s | 39.9 | 64% | 0.1 |

The game produces such hitches itself:

- `updateStatic` rebuilds and uploads all 29,582 static boxes whenever something is destroyed: 9-12 ms on the M1 Pro,
  about every 4 s in a bot battle, with 19-22 ms worst frames in that stage. A phone will be several times slower.
- A resolution step reallocates the render targets: 4-8 ms, and a first frame 3-7 ms slower. The controller's own
  action can look like the next miss.

### Design limits

**The ceilings are fixed by device class.** The fps cap is a constant, and the fallback from 60 to 30 is touch-only,
needs 60 chosen by hand and never climbs back. Relief sits on top of the preset, so a strong phone stays on Low.

**A phone's 100% is soft.** Low multiplies the 720p budget by 0.85:

| Device | Low at 100% | Render px per CSS px | Share of native pixels |
|---|---|---|---|
| iPhone 12 | 1200x555 | 1.42 | 22% |
| iPhone 15 Pro Max | 1201x554 | 1.29 | 18% |
| iPad 11 | 1465x1023 | 1.23 | 38% |

**CPU and GPU can't be told apart reliably.** CPU-bound means `work > 0.75 x interval`. With vsync, 18 ms of work gives
a 33 ms interval, a ratio of 0.54, so the commonest CPU miss is treated as GPU: resolution drops, is restored, and an
effect goes, again and again. The simulated 20 ms phone loses four relief levels this way in 13 s.

**At a cap, headroom is invisible.** Frame time equals the cap whether the device is 5% or 80% busy, so nothing can
decide to go from 30 to 60.

**The ladder is poorly matched to cost** (live, one town view at 2048x1536, High, render to readback):

| Change | Frame ms | Saving |
|---|---|---|
| Baseline | 16.4 | |
| Relief 3 | 16.1 | ~2% |
| Relief 5 | 13.5 | 18% |
| Relief 8, every effect step | 12.4 | 24% |
| 70% resolution alone | 12.0 | 27% |
| 50% resolution alone | 9.0 | 45% |

The first three levels cost visible quality and save almost nothing here. Other views and tiled phone GPUs will
differ, so costs must be measured per dial and device.

**Detail is tied to the wrong things.** Animation rate depends on `isTouch`, mesh detail on the preset's name, shadow
and animation rates on frame counts, so going from 30 to 60 also doubles that work per second.

## The dials

### Frame rate

The fallback tiers are whole divisors of the measured refresh. Desktop Auto can also try 60 fps between divisors.
On these displays the draw intervals span different numbers of refreshes. The meter checks for drift over the
window, so the intended cadence does not trigger a quality reduction. The pacer fits timestamps to refresh grids
(`fitRefresh` in `pacer.js`) and only takes a faster refresh when three windows agree.

| Refresh | Desktop tiers |
|---|---|
| 60 | 60, 30 |
| 90 | 60, 45, 30 |
| 100 | 60, 50, 33⅓ |
| 120 | 60, 40, 30 |
| 144 | 60, 48, 36 |
| 165 | 60, 55, 41¼, 33 |
| Externally limited to 30 | 30 |

### CPU (new)

Measured per frame on the M1 Pro, ~4 ms in total on the desktop path and ~2.3 ms on the phone path:

| Stage | Desktop | Phone path | Dial | Visibility |
|---|---|---|---|---|
| Soldiers | 1.00 | 0.10 | Animation Hz by distance and visibility, number of full rigs | Low far away, high close |
| Render submit | 0.87 | 0.65 | Cull interval, foliage distance, shadow caster set and Hz | Low to medium |
| HUD and minimap | 0.33 | 0.26 | Minimap 30 / 15 / 10 Hz, DOM writes on change | Very low |
| Particles | 0.22 | 0.09 | Live budget, ambient spawn rate, O(1) removal in place of `splice` | Low |
| Wires, flags, doors, towers | 0.28 | 0.24 | Cache when still, update by distance | None to low |
| Static rebuild | 9-12 per event | not timed | Update only dirty cells, spread over frames | None |

The desktop and phone columns are different moments and views, but the soldier row shows what a CPU dial can buy.

CPU detail levels, each including the ones before (as built in Phase 2, `public/js/detail.js`; rates in Hz):

| Level | Change |
|---|---|
| C0 | Everything every frame (desktop default) |
| C1 | Out-of-view animation 15 Hz, minimap 30 Hz |
| C2 | Animation beyond 38 m 30 Hz, minimap 20 Hz, ambient particles 70% |
| C3 | Today's touch rates at their cheapest: full within 14 m, 15 Hz to 24 m, 7.5 Hz beyond and out of view; minimap 15 Hz; out-of-view shadow casters to 60 m (touch default) |
| C4 | Only the nearest six rigs at the full rate, ambient 50%, smoke and dust budget halved, mesh detail and wires a band nearer |
| C5 | Survival: 10 Hz near, 5 Hz beyond, casters to 40 m, minimap 10 Hz, no ambient particles, birds or leaves |

Foliage culling every other frame was dropped: measured at 0.3 ms with its shadow pass, it isn't worth stale culling
while turning.

Never a dial: simulation and prediction at 60 Hz, input, camera, the player's own weapon, networking, whether a soldier
or vehicle is drawn at all.

### GPU

Resolution and effects become one list per device class, ordered by what the player gains. The governor walks down it
when GPU-bound and up it with headroom, starting from any point.

Phone, worst to best (render px per CSS px, iPhone 12 figures):

| Step | Resolution | Effects | Frame rate drops before going below this? |
|---|---|---|---|
| P0 | 0.8 | Minimum | Only used at 30 |
| P1 | 1.0 | Minimum | Yes: the floor for 60 |
| P2 | 1.2 | Minimum | |
| P3 | 1.42 (today's 100%) | Minimum | |
| P4 | 1.42 | Readability: shadows 1024, clouds | |
| P5 | 1.67 | Readability | |
| P6 | 1.67 | Today's Low | |
| P7 | 2.0 (1688x780) | Today's Low | |
| P8 | 2.0 | Grass, full terrain shading, bloom | |
| P9 | 2.0 | Shafts, 2x MSAA | |

Tablets use the same order with effects one step earlier. Desktop alternates: resolution to 85%, cheap-to-lose
effects, resolution to 70%, the rest, and only then down to 50%. MSAA and shadow-map size change allocations, so they
get few steps and go up only at safe moments.

## The governor

```
frame timings --> Meter ----> Classifier ----> Governor ----> game's apply()
                  refresh      ok               fps tier
                  late share   cpu              CPU level
                  hitches      gpu              GPU step
                  cpu p70      external cap        ^
                  gpu hint     unknown             | pins, policy, saved profile
```

### Meter

- **Refresh:** a low percentile of rAF intervals snapped to known rates. It must be able to rise again.
- **Pressure:** the share of frames that miss their slot, over two windows: 0.5 s (over ~22%: act now) and 2-4 s
  (over ~6%: act). Never a mean.
- **Hitch:** an isolated long frame. Counted and reported, never a reason to lower quality.
- **CPU:** p70 of main-thread work, split into game logic and GL submit, plus socket handlers.
- **GPU hint, optional:** fence latency. Live it followed resolution (31, 21, 12, 8 ms at 100, 70, 50, 35%) but noisily
  (19 ms on the repeat at 100%). The timer query summed to 224 ms for a ~16 ms frame on Metal and is not dependable in
  Safari, so nothing may require either.

### Classifier

| State | Test | Response |
|---|---|---|
| ok | No pressure | Consider one upward trial |
| cpu | Work p70 over 85% of the budget | CPU level down. At the last level, fps tier down. Never touch resolution |
| gpu | Pressure with work under that | GPU step down. At the tier's floor, fps tier down |
| external cap | Steady slow intervals, work under half of them, and one short low-pixel probe changes nothing | Take that as the refresh, restore quality, notify once |
| unknown | Two steps on a track bought nothing | Undo them and test the other track |

The last row matters: a browser blocked on the GPU can look like CPU work. Timings are the first guess and the effect
of a change is the proof.

### Control rules

1. **Down fast, up carefully.** Severe pressure acts in 0.5 s and may skip steps.
2. **Every step up is a trial** with a deadline. A failed one reverts and doubles that step's wait (5 s to 3 min). A
   passed one clears it.
3. **One track at a time**, ignoring the window right after a change.
4. **Priority on phones:** hold 60 down to P1, then go to 30 and spend the room on resolution, then effects.
5. **Back to 60:** predict CPU work at the higher tier (per-frame part plus per-second part divided by fps). Under 80%
   of the budget, trial it at a middle GPU step.
6. **Hold** on the deploy map, big map, pause, hidden tab, map load and benchmark, and for 1 s after each.
7. **Safe moments:** reallocating upgrades wait for death, deploy or a round change. Downgrades never wait.
8. **Heat** is seen as rising cost at the same settings. After repeated failures at a tier, stay below it for minutes.
   Compute Pressure may add a hint on desktop Chromium; it is absent on iOS and Chrome Android.
9. **Memory:** save the settled state per GPU, screen class and build. Start the next session one step below it.

### First run

No benchmark screen. Start at 60 (or the refresh divisor nearest it), P3 / C2 on phones and the middle of the list on
desktop. Use the title screen's live battle for CPU and refresh only, settle in the first seconds of play, then climb.

## Player settings

| Setting | Values | Default |
|---|---|---|
| Graphics | Auto, Low, Medium, High | Auto |
| Frame rate | Auto, 30, 60, higher where offered | Auto |
| Resolution | Auto, percentages, named | Auto |
| Prefer (shown for Auto) | Balanced, Smooth, Sharp, Battery saver | Balanced |

- A pinned dial never moves. The others adapt around it. Pinned resolution today switches all adaptation off.
- Battery saver: 30 fps, quality capped in the middle of the list.
- New keys `gl.auto.gfx`, `gl.auto.fps`, `gl.auto.res`, written only when the player changes that control. The old
  keys are not migrated (B5).
- Show what Auto chose: "Auto: 60 fps, 1412x653, limited by CPU". `?perf` adds the state, tracks and last decisions.

## Fieldkit

```
fieldkit/quality/
  meter.js      timings -> windows; no DOM, the clock is passed in
  classify.js   window -> state
  governor.js   tracks, trials, backoff, pins, holds
  policy.js     default phone / tablet / desktop priorities
  pacer.js      refresh estimate and frame gate (now half in main.js, half in adaptive.js)
  profile.js    save and restore through a storage adapter
  trace.js      record and replay for tests and bug reports
fieldkit/gfx/
  targets.js    render targets at the maximum size, drawn through a viewport
```

```js
const quality = createQuality({
  device: deviceClass(),
  policy: { maxFps: 60, floors: { phone: 'P1' } },
  tracks: {
    cpu: { levels: CPU_LEVELS, apply: (level) => detail.set(level) },
    gpu: { levels: GPU_STEPS[cls], apply: (step) => renderer.setDetail(step) },
  },
  pins: () => settings.pins,
  storage: localStorage,
});

function frame(now) {
  requestAnimationFrame(frame);
  const f = quality.begin(now);        // refresh, pacing
  if (!f.draw) return;
  updateGame(f.dt);  quality.mark('logic');
  render();          quality.mark('submit');
  quality.end({ hold: deployOpen || mapOpen });
}
```

The engine knows tracks, steps, budgets and evidence. The game owns what a step means. A 2D game registers two steps
and gets the rest free: Arena is the proof, and must stay free of Gridline imports. `AdaptiveQuality` stays as it is
until both games have moved, then goes.

## Does it work? A prototype

A ~100-line governor was run against the same models. These CPU dials are assumed to save 8% a level (34% at C5),
which Phase 2 has to make true.

| Scenario | Today: fps / res / relief | Governor: fps / res / relief |
|---|---|---|
| Strong phone, defaults | 30 / 100% / 0 | 60 / 100% / 0 |
| 20 ms CPU phone | 30 / 100% / 0 | 60 with CPU dials, 30 without |
| 40 ms CPU fight | 20 / 100% / 0 | 30 with CPU dials, 20 without |
| 55 ms hitch every 2 s | 29.7 / 57% / 6.4 | 58.5 / 100% / 0 |
| Energy saver at 30 Hz | 30 / 100% / 8 | 30 / 100% / 0 |
| Desktop, 60 Hz | 40, juddering / 100% / 0 | 60 / 100% / 0 |
| Weak desktop GPU | 39.9, juddering / 63% / 0 | 57.1, 10% uneven / 67% / 7 |

400 random devices the prototype was not tuned on, 200 per class:

| | fps | Share at 55+ | Resolution | Changes a minute |
|---|---|---|---|---|
| Touch, today | 29.9 | 0% | 94% | 5.5 |
| Touch, today with the cap just set to 60 | 50.5 | 69% | 91% | 5.4 |
| Touch, governor without CPU dials | 50.2 | 69% | 96% | 3.7 |
| Touch, governor with CPU dials | 53.6 | 81% | 96% | 3.7 |
| Desktop, today | 38.3 | 0% | 86% | 6.9 |
| Desktop, today with the cap just set to 60 | 54.4 | 81% | 87% | 5.9 |
| Desktop, governor without CPU dials | 50.6 | 65% | 93% | 2.3 |
| Desktop, governor with CPU dials | 54.3 | 76% | 92% | 2.7 |

What this says, including against the proposal:

- **Most of the average fps gain is the default cap**, not a cleverer controller.
- **On phones the CPU dials take 60 from 69% to 81% of devices.** A governor without them adds no fps, and in one
  scenario (36 ms CPU) was worse than today: 20 against 30. So the dials come before the switch.
- **The governor buys stability:** sharper, about half the visible changes on desktop, no hitch ratchet, no collapse
  under power saving.
- **It is not tuned yet:** on desktop it reaches 55+ less often than today at a 60 cap (76% against 81%) and paces
  marginal GPUs unevenly. Phase 3 must close both.

## Phases

Each is shippable alone. `npm test` and both bench tools must not degrade.

### Phase 0: ground truth (small)

- A trace recorder behind `?perf`: intervals, logic, submit, decisions, downloadable.
- `tools/bench-quality.js`: the device model and scenarios from this investigation, replaying traces too.
- Ten-minute traces on an iPhone 12 (Safari, installed PWA, Low Power Mode), a 120 Hz iPhone, an Android, an iGPU
  laptop.

Done when: we know the iPhone 12's CPU ms by stage in a fight at 30 and at 60, and its real hitch rate.

### Phase 1: fixes to what exists (small)

- Restore the settings listeners (B2). Pause settings on touch (B10).
- Ignore the two worst frames of a window (B1). On a copy this emptied the hitch table and passed the engine's tests.
  It cost a GPU-bound phone 0.4 fps and 6% uneven frames, so pair it with a slow-window check.
- Feed the external cap to the controller (B3). Don't reset on Deploy (B4). Fix refresh, no-op level, named
  resolutions (B6, B8, B9).
- Desktop default to 60 with the fallback enabled there (B7). Phones stay at 30 until Phase 2 is proven.

Done when: every bug has a failing-then-passing test or a browser check.

### Phase 2: make the CPU adjustable (large, the most valuable for the iPhone 12)

- Incremental `updateStatic` per cell.
- One `detail` object replacing every `isTouch` and preset-name check for detail. C0-C5 on it.
- Rates in Hz, not frames. Particle pool without `splice`.

Done when: on the iPhone 12 C5 saves at least 30% against C0, C3 is no slower than today, and destruction never takes
over 4 ms in a frame.

### Phase 3: the governor in fieldkit (medium)

- `fieldkit/quality/` with synthetic and trace tests. Arena moves first.
- Gridline runs it in shadow (decides, logs, changes nothing) behind `?perf`, then behind `?quality=2`.

Done when, on the bench: isolated hitches change nothing, an external cap costs no quality after the probe, at most
3 changes a minute when settled, severe overload is relieved within 2 s, and 55+ fps is reached at least as often as
today at a 60 cap.

### Phase 4: continuous quality (medium)

- Absolute GPU steps per class in place of preset plus relief, reordered by measured cost per device.
- Fixed-size targets with a viewport, so a resolution step allocates nothing.
- The higher phone resolution ceiling.

Done when: a resolution step costs under 1 ms and no step is a no-op.

### Phase 5: Auto by default (small)

- New settings and keys, saved profile, phones start at 60, remove `AdaptiveQuality` and `capWatch`, update CLAUDE.md
  and the engine README, push the subtree when asked.

Done when: a fresh iPhone 12 settles within 10 s without input, holds its tier for ten minutes of battle, and every
pin survives a reload.

## Risks

| Risk | Answer |
|---|---|
| 60 fps heats a phone, which then throttles | Sticky tier drop, Battery saver, judge on ten-minute traces |
| Safari's 1 ms timer | Percentiles over windows, nothing decided on one sample |
| Probes are visible | One short probe per suspected cap, small trials, backoff |
| Lower detail becomes an advantage (thin grass and smoke hide less) | See decision 2 |
| The model is not a phone | Phase 0 traces become the test corpus |

## Decisions needed

1. **Above 60 fps?** CLAUDE.md says never. Recommended: keep 60 as Auto's maximum and consider 90-120 as a desktop
   opt-in later. iOS Safari defaults to ~60 anyway.
2. **May Auto remove cover?** Relief 5-7 thins smoke and removes grass blades, which lets that player see soldiers the
   server treats as concealed. Recommended: a gameplay floor for smoke opacity and for grass near other soldiers.
3. **Phone at 60 or 30 when 60 means soft?** Recommended: 60 down to 1.0 px per CSS px (P1), below that a sharp 30.

## Sources

- Safari's ~60 fps default: [WebKit 173434](https://bugs.webkit.org/show_bug.cgi?id=173434),
  [MacRumors](https://www.macrumors.com/how-to/enable-smoother-120hz-browsing-in-safari/). Low Power Mode's 30 Hz
  comes from this codebase's comments and is to be confirmed in Phase 0.
- Timer queries: [Khronos](https://registry.khronos.org/webgl/extensions/EXT_disjoint_timer_query_webgl2/),
  [Web3D Survey](https://web3dsurvey.com/webgl2/extensions/EXT_disjoint_timer_query_webgl2).
- Fences: [MDN clientWaitSync](https://developer.mozilla.org/en-US/docs/Web/API/WebGL2RenderingContext/clientWaitSync).
- Compute Pressure: [Can I use](https://caniuse.com/wf-compute-pressure).
- Timer resolution (second-hand for Safari):
  [Chromium intent to ship](https://groups.google.com/a/chromium.org/g/blink-dev/c/k6M3HJiqmkE).
