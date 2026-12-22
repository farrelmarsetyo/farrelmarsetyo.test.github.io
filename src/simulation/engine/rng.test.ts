import { describe, expect, it } from 'vitest';
import { Rng } from './rng';

/** Standard normal CDF via the complementary error function (Abramowitz-Stegun 7.1.26, |error| < 1.5e-7). */
function normalCdf(z: number): number {
  const t = 1 / (1 + (0.3275911 * Math.abs(z)) / Math.SQRT2);
  const poly = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  const erfc = poly * Math.exp(-(z * z) / 2);
  return z >= 0 ? 1 - 0.5 * erfc : 0.5 * erfc;
}

describe('Rng', () => {
  it('is deterministic for a given seed and different for different seeds', () => {
    const a = new Rng(42);
    const b = new Rng(42);
    const c = new Rng(43);
    let same = 0;
    for (let i = 0; i < 1000; i++) {
      const va = a.nextInt32();
      expect(b.nextInt32()).toBe(va);
      if (c.nextInt32() === va) same++;
    }
    expect(same).toBeLessThan(3);
    a.seed(42);
    b.seed(42);
    for (let i = 0; i < 1000; i++) expect(a.gaussian()).toBe(b.gaussian());
  });

  it('matches the xoshiro128** reference sequence', () => {
    // Reference: xoshiro128starstar.c by Blackman & Vigna, state {1, 2, 3, 4}.
    // First outputs computed by hand from the algorithm definition:
    //   result = rotl(s1 * 5, 7) * 9
    const rng = new Rng(0) as unknown as { s0: number; s1: number; s2: number; s3: number; nextInt32(): number };
    rng.s0 = 1;
    rng.s1 = 2;
    rng.s2 = 3;
    rng.s3 = 4;
    const rotl = (x: number, k: number) => ((x << k) | (x >>> (32 - k))) >>> 0;
    const s = [1, 2, 3, 4];
    for (let i = 0; i < 50; i++) {
      const expected = Math.imul(rotl(Math.imul(s[1], 5) >>> 0, 7), 9) >>> 0;
      const t = (s[1] << 9) >>> 0;
      s[2] = (s[2] ^ s[0]) >>> 0;
      s[3] = (s[3] ^ s[1]) >>> 0;
      s[1] = (s[1] ^ s[2]) >>> 0;
      s[0] = (s[0] ^ s[3]) >>> 0;
      s[2] = (s[2] ^ t) >>> 0;
      s[3] = rotl(s[3], 11);
      expect(rng.nextInt32() >>> 0).toBe(expected);
    }
    // Known first output for state {1,2,3,4}: rotl(10, 7) * 9 = 1280 * 9 = 11520.
    const fresh = new Rng(0) as unknown as { s0: number; s1: number; s2: number; s3: number; nextInt32(): number };
    fresh.s0 = 1;
    fresh.s1 = 2;
    fresh.s2 = 3;
    fresh.s3 = 4;
    expect(fresh.nextInt32()).toBe(11520);
  });

  it('uniform floats lie in [0, 1) with the right mean and variance', () => {
    const rng = new Rng(7);
    const N = 2_000_000;
    let s = 0;
    let s2 = 0;
    let outOfRange = 0;
    for (let i = 0; i < N; i++) {
      const u = rng.nextFloat();
      if (!(u >= 0 && u < 1)) outOfRange++;
      s += u;
      s2 += u * u;
    }
    expect(outOfRange).toBe(0);
    const mean = s / N;
    const variance = s2 / N - mean * mean;
    // Standard errors: mean 2.0e-4, variance 5.3e-5; allow 5 sigma.
    expect(Math.abs(mean - 0.5)).toBeLessThan(1.0e-3);
    expect(Math.abs(variance - 1 / 12)).toBeLessThan(2.7e-4);
  });

  it('gaussian() has the moments, tails and histogram of a standard normal', () => {
    const N = 4_000_000;
    for (const seed of [1, 2024]) {
      const rng = new Rng(seed);
      let m1 = 0;
      let m2 = 0;
      let m3 = 0;
      let m4 = 0;
      let lag = 0;
      let prev = 0;
      const tails = [0, 0, 0, 0, 0]; // |z| > 1, 2, 3, 3.5, 4
      const edges = [1, 2, 3, 3.5, 4];
      const nBins = 80; // histogram over [-4, 4), bin width 0.1
      const hist = new Float64Array(nBins);
      for (let i = 0; i < N; i++) {
        const z = rng.gaussian();
        m1 += z;
        m2 += z * z;
        m3 += z * z * z;
        m4 += z * z * z * z;
        lag += z * prev;
        prev = z;
        const a = Math.abs(z);
        for (let e = 0; e < edges.length; e++) if (a > edges[e]) tails[e]++;
        const bin = Math.floor((z + 4) / 0.1);
        if (bin >= 0 && bin < nBins) hist[bin]++;
      }
      // 5-sigma tolerances from the exact sampling variances of each estimator.
      expect(Math.abs(m1 / N)).toBeLessThan(5 / Math.sqrt(N));
      expect(Math.abs(m2 / N - 1)).toBeLessThan(5 * Math.sqrt(2 / N));
      expect(Math.abs(m3 / N)).toBeLessThan(5 * Math.sqrt(15 / N));
      expect(Math.abs(m4 / N - 3)).toBeLessThan(5 * Math.sqrt(96 / N));
      expect(Math.abs(lag / N)).toBeLessThan(5 / Math.sqrt(N));
      for (let e = 0; e < edges.length; e++) {
        const p = 2 * (1 - normalCdf(edges[e]));
        const sigma = Math.sqrt(N * p * (1 - p));
        expect(Math.abs(tails[e] - N * p)).toBeLessThan(5 * sigma + 1e-6 * N);
      }
      // Pearson chi-square against the exact bin probabilities (79 degrees of
      // freedom; mean 79, standard deviation 12.6; 150 is far in the tail).
      let chi2 = 0;
      for (let b = 0; b < nBins; b++) {
        const p = normalCdf(-4 + 0.1 * (b + 1)) - normalCdf(-4 + 0.1 * b);
        chi2 += (hist[b] - N * p) ** 2 / (N * p);
      }
      expect(chi2).toBeLessThan(150);
      expect(chi2).toBeGreaterThan(30);
    }
  });

  it('fillGaussian scales by sigma', () => {
    const rng = new Rng(3);
    const out = new Float64Array(200_000);
    rng.fillGaussian(out, out.length, 2.5);
    let s2 = 0;
    for (const v of out) s2 += v * v;
    expect(Math.sqrt(s2 / out.length)).toBeGreaterThan(2.47);
    expect(Math.sqrt(s2 / out.length)).toBeLessThan(2.53);
  });
});
