export function hashString(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Deterministic LCG noise source in [-1, 1). Never uses Math.random. */
export function createNoise(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state / 0xffffffff) * 2 - 1;
  };
}

export type NoiseColor = 'white' | 'pink' | 'brown';

export function createNoiseData(
  seed: number,
  length: number,
  color: NoiseColor = 'white',
): Float32Array {
  const random = createNoise(seed);
  const data = new Float32Array(Math.max(1, length));
  if (color === 'white') {
    for (let i = 0; i < data.length; i += 1) {
      data[i] = random();
    }
    return data;
  }
  if (color === 'pink') {
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < data.length; i += 1) {
      const white = random();
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.1848) * 0.22));
    }
    return data;
  }
  let last = 0;
  for (let i = 0; i < data.length; i += 1) {
    last = (last + 0.02 * random()) / 1.02;
    data[i] = Math.max(-1, Math.min(1, last * 3.5));
  }
  return data;
}
