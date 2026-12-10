// VFX budget manager. Every layer request carries a priority:
//   0 = critical  (gameplay readability: telegraphs, hit-volume outlines, the effect core)     never thinned
//   1 = primary   (main body of an effect: shells, main bolts, explosion core sparks)          thinned last, at most 50 %
//   2 = secondary (trails, embers, smoke, secondary ribbons)                                    thinned from moderate stress
//   3 = cosmetic  (dust, motes, afterglow arcs, extra lights, distortion extras)                 first to go
// Stress = max(particle pool pressure, ribbon pool pressure, live meshes / mesh budget, frame-time pressure). Each priority has a stress window over
// which its multiplier falls linearly; counts are multiplied (stochastic rounding), slot-based layers (ribbons,
// distortion, extra meshes) are refused when `allow(priority)` is false. Frame-time pressure uses an EMA of dt
// against the target frame time so a single hitch does not cause flicker.

export class Budget {
  /** target frame time (s); stress starts rising above this */
  targetFrame = 1 / 60;
  particleStress = 0; ribbonStress = 0; meshStress = 0; frameStress = 0;
  private dtEma = 1 / 60;
  private stress = 0;
  // [stress where thinning starts, stress where it reaches its floor, floor]
  private static readonly WIN: ReadonlyArray<readonly [number, number, number]> = [
    [2, 3, 1], [0.85, 1.0, 0.5], [0.6, 0.95, 0.15], [0.4, 0.8, 0],
  ];

  private external = false;
  /** Report the real rendered frame time (s). If never called, update()'s dt is used instead. */
  reportFrame(dt: number): void { this.external = true; this.dtEma += (Math.min(dt, 0.1) - this.dtEma) * 0.05; }

  update(dt: number, particleStress: number, ribbonStress: number, meshStress = 0): void {
    if (!this.external) this.dtEma += (dt - this.dtEma) * 0.05;
    this.particleStress = particleStress; this.ribbonStress = ribbonStress; this.meshStress = meshStress;
    // 1.0 frame stress = 25 % over budget
    this.frameStress = Math.max(0, (this.dtEma - this.targetFrame) / (this.targetFrame * 0.25));
    const target = Math.max(particleStress, ribbonStress, meshStress, Math.min(1.2, this.frameStress));
    // fast attack, slow release
    this.stress += (target - this.stress) * (target > this.stress ? 0.3 : 0.02);
  }
  get level(): number { return this.stress; }

  private scale(priority: number): number {
    const w = Budget.WIN[priority] ?? Budget.WIN[3];
    if (this.stress <= w[0]) return 1;
    if (this.stress >= w[1]) return w[2];
    return 1 - ((this.stress - w[0]) / (w[1] - w[0])) * (1 - w[2]);
  }
  /** multiplier for particle counts of this priority */
  particleScale(priority: number): number { return this.scale(priority); }
  /** whether a slot-based layer (ribbon, distortion, optional mesh, light) of this priority may be created now */
  allow(priority: number): boolean { return this.scale(priority) > 0.5; }
  reset(): void { this.stress = 0; this.dtEma = this.targetFrame; }
}
