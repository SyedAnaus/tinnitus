// In-place radix-2 fast Fourier transform. re and im are Float64Arrays whose length is a power of two.
// inverse = true computes the inverse transform (including the 1/n scaling).

export function fft(re, im, inverse = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const angle = ((inverse ? 2 : -2) * Math.PI) / len;
    const cos = new Float64Array(half);
    const sin = new Float64Array(half);
    for (let k = 0; k < half; k++) {
      cos[k] = Math.cos(angle * k);
      sin[k] = Math.sin(angle * k);
    }
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < half; k++) {
        const a = i + k;
        const b = a + half;
        const vr = re[b] * cos[k] - im[b] * sin[k];
        const vi = re[b] * sin[k] + im[b] * cos[k];
        re[b] = re[a] - vr;
        im[b] = im[a] - vi;
        re[a] += vr;
        im[a] += vi;
      }
    }
  }
  if (inverse) {
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
  }
}

// Gain for removing a band around centerHz that is `octaves` wide, with a soft edge.
export function notchGain(f, centerHz, octaves = 1, edge = 1 / 12) {
  const d = Math.abs(Math.log2(f / centerHz)) - octaves / 2;
  if (d <= 0) return 0;
  if (d >= edge) return 1;
  return 0.5 - 0.5 * Math.cos((Math.PI * d) / edge);
}
