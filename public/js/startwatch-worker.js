// A clock beside the page while it starts (early.js, phones and tablets): the page stands still in a WebGL call that waits for the
// graphics, and can't tell then whether the phone was put away or the wait hung. A worker's timers go on through the second and stop
// with the first. Asked, it gives the stretches it wasn't run for: [ms from its start, ms], and ends.
const start = Date.now(), gaps = [];
let last = start;
setInterval(() => { const now = Date.now(); if (now - last > 1000 && gaps.length < 20) gaps.push([last - start, now - last]); last = now; }, 200);
onmessage = () => { const now = Date.now(); if (now - last > 1000) gaps.push([last - start, now - last]); postMessage({ start, ran: now - start, gaps }); close(); };
