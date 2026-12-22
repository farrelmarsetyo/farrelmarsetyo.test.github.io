/**
 * Seeded pseudo-random numbers for the simulation.
 * Farrel: you do not need to open this folder.
 *
 * Generator: xoshiro128** (Blackman & Vigna), 128 bits of state, seeded
 * through splitmix32 so that any 32-bit seed (including 0) gives a good state.
 * Gaussians: Marsaglia-Tsang ziggurat with 128 layers; the layer index comes
 * from a separate draw (Doornik's correction), and the tail is sampled exactly.
 * Everything is deterministic for a given seed, in the browser and in Node.
 */

const ZIG_N = 128;
const ZIG_R = 3.442619855899;
const ZIG_V = 9.91256303526217e-3;
const TWO31 = 2147483648;
const INV_2_32 = 1 / 4294967296;

const zigK = new Float64Array(ZIG_N);
const zigW = new Float64Array(ZIG_N);
const zigF = new Float64Array(ZIG_N);

(function buildZigguratTables(): void {
  let dn = ZIG_R;
  let tn = ZIG_R;
  const q = ZIG_V / Math.exp(-0.5 * dn * dn);
  zigK[0] = Math.floor((dn / q) * TWO31);
  zigK[1] = 0;
  zigW[0] = q / TWO31;
  zigW[ZIG_N - 1] = dn / TWO31;
  zigF[0] = 1;
  zigF[ZIG_N - 1] = Math.exp(-0.5 * dn * dn);
  for (let i = ZIG_N - 2; i >= 1; i--) {
    dn = Math.sqrt(-2 * Math.log(ZIG_V / dn + Math.exp(-0.5 * dn * dn)));
    zigK[i + 1] = Math.floor((dn / tn) * TWO31);
    tn = dn;
    zigF[i] = Math.exp(-0.5 * dn * dn);
    zigW[i] = dn / TWO31;
  }
})();

export class Rng {
  private s0 = 0;
  private s1 = 0;
  private s2 = 0;
  private s3 = 0;

  constructor(seed = 1) {
    this.seed(seed);
  }

  /** Reset the stream. Any number is accepted; it is reduced to 32 bits. */
  seed(seed: number): void {
    let z = (Number.isFinite(seed) ? Math.floor(seed) : 0) | 0;
    const next = (): number => {
      z = (z + 0x9e3779b9) | 0;
      let t = z ^ (z >>> 16);
      t = Math.imul(t, 0x21f0aaad);
      t ^= t >>> 15;
      t = Math.imul(t, 0x735a2d97);
      t ^= t >>> 15;
      return t | 0;
    };
    this.s0 = next();
    this.s1 = next();
    this.s2 = next();
    this.s3 = next();
    if ((this.s0 | this.s1 | this.s2 | this.s3) === 0) this.s0 = 1;
  }

  /** Uniform signed 32-bit integer. */
  nextInt32(): number {
    const s1 = this.s1;
    const m = Math.imul(s1, 5);
    const r = Math.imul((m << 7) | (m >>> 25), 9);
    const t = s1 << 9;
    let s2 = this.s2 ^ this.s0;
    let s3 = this.s3 ^ s1;
    this.s1 = s1 ^ s2;
    this.s0 ^= s3;
    s2 ^= t;
    s3 = (s3 << 11) | (s3 >>> 21);
    this.s2 = s2;
    this.s3 = s3;
    return r;
  }

  /** Uniform in [0, 1), 32 bits of resolution. */
  nextFloat(): number {
    return (this.nextInt32() >>> 0) * INV_2_32;
  }

  /** Uniform in (0, 1), never exactly 0 or 1. */
  private nextOpen(): number {
    return ((this.nextInt32() >>> 0) + 0.5) * INV_2_32;
  }

  /** Uniform in [lo, hi). */
  uniform(lo: number, hi: number): number {
    return lo + (hi - lo) * this.nextFloat();
  }

  /** Standard normal deviate (mean 0, variance 1). */
  gaussian(): number {
    const hz = this.nextInt32();
    const iz = this.nextInt32() & (ZIG_N - 1);
    const a = hz < 0 ? -hz : hz;
    if (a < zigK[iz]) return hz * zigW[iz];
    return this.gaussianSlow(hz, iz);
  }

  private gaussianSlow(hz0: number, iz0: number): number {
    let hz = hz0;
    let iz = iz0;
    for (;;) {
      if (iz === 0) {
        // Exact tail beyond ZIG_R (Marsaglia's method).
        let x: number;
        let y: number;
        do {
          x = -Math.log(this.nextOpen()) / ZIG_R;
          y = -Math.log(this.nextOpen());
        } while (y + y < x * x);
        return hz > 0 ? ZIG_R + x : -ZIG_R - x;
      }
      const x = hz * zigW[iz];
      if (zigF[iz] + this.nextFloat() * (zigF[iz - 1] - zigF[iz]) < Math.exp(-0.5 * x * x)) {
        return x;
      }
      hz = this.nextInt32();
      iz = this.nextInt32() & (ZIG_N - 1);
      const a = hz < 0 ? -hz : hz;
      if (a < zigK[iz]) return hz * zigW[iz];
    }
  }

  /** Fill out[0..count) with independent N(0, sigma²) deviates. */
  fillGaussian(out: Float64Array, count: number, sigma: number): void {
    for (let i = 0; i < count; i++) out[i] = sigma * this.gaussian();
  }
}
