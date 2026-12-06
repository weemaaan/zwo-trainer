// One cadence policy for display, recording and workout logic. Zero is a valid reading.
export const cadenceSource = (value) => ['auto', 'trainer', 'meter'].includes(value) ? value : 'auto';

export function selectCadence(source, trainer, meter) {
  switch (cadenceSource(source)) {
    case 'trainer': return trainer ?? null;
    case 'meter': return meter ?? null;
    default: return meter ?? trainer ?? null;
  }
}
