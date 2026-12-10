// [W1] Core balance constants (player, XP curve, caps). Other systems keep their numbers in their own data files.
export const BALANCE = {
  // ---- caps
  maxAliveEnemies: 450,
  maxPickups: 6144,
  maxFx: 2500,
  // ---- player base stats (character data may override hp/move)
  playerHp: 100,
  playerSpeed: 6.5,
  playerRadius: 0.4,
  playerArmor: 0,
  maxArmor: 0.5,
  maxShieldFraction: 0.25,   // shield capped at 25% of max HP
  acceleration: 60,          // m/s² while input is held
  deceleration: 40,          // m/s² when input is released
  // ---- dash
  dashDistance: 7,
  dashDuration: 0.18,
  dashInvuln: 0.25,          // i-frames from dash start
  dashCooldown: 3.5,         // seconds per charge (× (1 − mods.dashCooldown), reduction capped by dashCooldownCap)
  dashCooldownCap: 0.6,
  // ---- damage intake
  hitInvuln: 0.5,            // invulnerability after any damage taken
  // ---- pickups
  pickupRadius: 3,           // magnet radius (× (1 + mods.pickupRadius))
  pickupCollectRadius: 0.6,
  pickupSpeed: 25,           // max attraction speed (m/s)
  pickupAcceleration: 60,    // m/s²
  pickupHover: 0.3,          // y offset above the ground
  pickupMergeHard: 3500,     // merge immediately above this count
  pickupMergeSoft: 2000,     // merge every pickupMergeInterval above this count
  pickupMergeInterval: 0.5,
  pickupMergeDistance: 20,   // only gems farther than this from the player are merged
  pickupMergeCell: 4,        // coarse merge grid (m)
  pickupOldAge: 90,          // gems older than this…
  pickupOldDistance: 40,     // …and farther than this are folded together on a coarse grid
  pickupOldCell: 16,
  pickupBigValue: 10,        // a merged gem becomes XpBig at this value
  // ---- aim / animation drivers
  aimRange: 25,
  castPulseDuration: 0.25,
  // ---- ultimate (원소 폭주)
  ultimateDuration: 8,
  ultimateCastRate: 2,       // read by spells (W3)
  ultimateSizeMultiplier: 1.3,
  /** Charge scale reference (W2 deaths.ts adds per kill via addUltCharge): ≈0.004 normal kill (≈250 kills),
   *  ≈0.05 elite, ≈0.15 warden. Gains are × (1 + mods.ultCharge); no charge while the ultimate is active. */
  ultChargeNormalKill: 0.004,
  // ---- falling enemies (knocked into the Void)
  fallTime: 0.8,
  fallGravity: 20,
  knockFallSpeed: 3,         // |knockback| (m/s) needed to push a ground enemy over a Void edge
  knockDecay: 6,             // knockback velocity × e^(−knockDecay·dt)
  // ---- separation
  separationStiffness: 0.4,
  separationPushCap: 0.5,    // × radius per step
};

// XP curve: xpNext(L) = XP_BASE + XP_SCALE · (L − 1)^XP_EXPONENT
// Calibrated against W2's director (credits ≈ 1 → 12 /s, ≈2–5 XP per kill):
//   level 2 needs 10 XP (≈ 5 early kills, ~10 s), Σ(1..9) ≈ 800 XP (≈ level 10 at ~3:30),
//   Σ(1..39) ≈ 27 000 XP (≈ level 40 at 20:00). The lead re-tunes these three constants with the bot.
const XP_BASE = 15;
const XP_SCALE = 12;
const XP_EXPONENT = 1.85;

/** XP needed to go from `level` to `level + 1`. */
export function xpNext(level: number): number {
  return Math.round(XP_BASE + XP_SCALE * Math.pow(Math.max(0, level - 1), XP_EXPONENT));
}
