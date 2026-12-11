// One cadence policy for display, recording and workout logic. Zero is a valid reading.
export const cadenceSource = (value) => ['auto', 'trainer', 'meter'].includes(value) ? value : 'auto';

export function selectCadence(source, trainer, meter) {
  const valid = v => Number.isFinite(v) && v >= 0 && v <= 220 ? v : null;
  trainer = valid(trainer); meter = valid(meter);
  switch (cadenceSource(source)) {
    case 'trainer': return trainer ?? null;
    case 'meter': return meter ?? null;
    default: return meter ?? trainer ?? null;
  }
}
