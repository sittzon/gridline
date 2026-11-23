// Default GPU step lists per device class: what the governor walks down when the GPU holds frames back, best first.
// A step is [render scale, effect level] (the game's own ladder of effects on top of its preset). `keep`: the worst
// step allowed before the frame rate drops a tier; `trial`: the step a new, higher frame rate is tried at, and the
// step a drop to a lower one starts from (spending the room on the picture); `start`: where a first run begins.
//
// Phones and tablets: effects go before pixels - on a small screen a soft picture shows most, and effects are
// enjoyed least. Desktops: a little resolution, the cheap-to-lose effects, more resolution, the rest, then half.

const range = (n) => Array.from({ length: n }, (_, i) => i);

export const POLICY = {
  phone: { steps: [...range(9).map((f) => [1, f]), [0.93, 8], [0.86, 8], [0.79, 8], [0.72, 8], [0.64, 8], [0.56, 8], [0.5, 8]], keep: 12, trial: 8, start: 3 },
  tablet: { steps: [[1, 0], [1, 1], [1, 2], [0.93, 2], [1, 3], [1, 4], [0.93, 4], [1, 5], [0.93, 5], [0.93, 6], [0.86, 6], [0.86, 7], [0.79, 7], [0.79, 8], [0.72, 8], [0.64, 8], [0.56, 8], [0.5, 8]], keep: 14, trial: 8, start: 4 },
  desktop: { steps: [[1, 0], [0.93, 0], [0.86, 0], [0.86, 1], [0.86, 2], [0.86, 3], [0.8, 3], [0.74, 3], [0.74, 4], [0.74, 5], [0.67, 5], [0.67, 6], [0.67, 7], [0.6, 7], [0.6, 8], [0.5, 8]], keep: 14, trial: 9, start: 4 },
};

export function policyFor(cls) { return POLICY[cls] || POLICY.desktop; }
