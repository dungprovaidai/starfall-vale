// The five charge stages shared by every spell.
export const STAGES = ['Instant', 'Charged', 'Powerful', 'Ultimate', 'Cataclysmic'];
export const THRESHOLDS = [0, 0.45, 1.15, 2.1, 3.4]; // seconds held
export const POWER = [1, 1.35, 1.8, 2.4, 3.2];
export const RADIUS = [1, 1.2, 1.45, 1.75, 2.15];

export function stageAt(seconds) {
  let s = 0;
  for (let i = 1; i < THRESHOLDS.length; i++) if (seconds >= THRESHOLDS[i] - 1e-6) s = i;
  return s;
}

// 0..1 for the HUD arc: every stage takes up an equal quarter
export function progressAt(seconds) {
  const s = stageAt(seconds);
  if (s >= 4) return 1;
  return (s + (seconds - THRESHOLDS[s]) / (THRESHOLDS[s + 1] - THRESHOLDS[s])) / 4;
}
