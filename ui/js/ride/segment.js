// Averages over the current attempt at a segment, from the ride's 1 Hz samples (display only). Leaf module.

/**
 * The newest unbroken run of samples in segment `idx`: restarting or rewinding the segment starts a new run.
 * Each average is null without readings. `pairTurbo` / `pairMeter` cover only the seconds where both power
 * sources read, so the difference between them compares like with like. `balance` (left %) is weighted by the
 * meter's power, so easy pedalling counts for less than hard pedalling.
 */
export function segmentAverages(samples, idx) {
  const sum = () => ({ v: 0, n: 0 });
  const turbo = sum(), meter = sum(), pairT = sum(), pairM = sum(), bal = sum();
  const add = (a, v, w = 1) => { a.v += v * w; a.n += w; };
  let later = Infinity;
  for (let i = samples.length - 1; i >= 0; i--) {
    const s = samples[i];
    if (s.seg !== idx || s.t >= later) break;
    later = s.t;
    if (s.p != null) add(turbo, s.p);
    if (s.p2 != null) add(meter, s.p2);
    if (s.p != null && s.p2 != null) { add(pairT, s.p); add(pairM, s.p2); }
    if (s.b2 != null && s.p2 > 0) add(bal, s.b2, s.p2);
  }
  const avg = (a) => (a.n ? a.v / a.n : null);
  return { turbo: avg(turbo), meter: avg(meter), pairTurbo: avg(pairT), pairMeter: avg(pairM), balance: avg(bal) };
}
