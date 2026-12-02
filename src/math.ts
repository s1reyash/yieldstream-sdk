/**
 * Exact integer math for YieldStream vesting and distributions.
 *
 * All token amounts are handled as `bigint` stroops (base units). No
 * floating-point math is ever used for amounts, vesting fractions, or
 * basis-point splits. Basis points are integers in the range `0..10000`.
 */

/** Default stellar native asset decimals (1 XLM = 10^7 stroops). */
export const STELLAR_DECIMALS = 7;

/** Maximum basis-point value (10000 bps == 100%). */
export const MAX_BPS = 10000n;

/**
 * 10^decimals — the number of stroops in one whole token unit.
 */
export function stroopsPerUnit(decimals: number): bigint {
  if (decimals < 0 || decimals > 18) {
    throw new Error(`decimals must be between 0 and 18, got ${decimals}`);
  }
  let result = 1n;
  for (let i = 0; i < decimals; i++) {
    result *= 10n;
  }
  return result;
}

const DECIMAL_RE = /^[+-]?(\d+)(?:\.(\d*))?$/;

/**
 * Parse a decimal amount string into integer stroops (base units).
 *
 * Examples (decimals = 7):
 *   toStroops("10.5")      => 105000000n
 *   toStroops("10")        => 100000000n
 *   toStroops("0.0000001") => 1n
 *   toStroops("10.5000000")=> 105000000n
 *
 * A `bigint` input is treated as already being in stroops and returned as-is.
 *
 * Throws if the fractional part has more digits than `decimals` (sub-stroop
 * precision cannot be represented and must not be silently dropped).
 */
export function toStroops(amount: string | bigint, decimals: number = STELLAR_DECIMALS): bigint {
  if (typeof amount === "bigint") {
    return amount;
  }

  const s = amount.trim();
  if (s === "") {
    throw new Error("Amount string cannot be empty");
  }

  const match = DECIMAL_RE.exec(s);
  if (!match) {
    throw new Error(`Invalid decimal amount: "${amount}"`);
  }

  const negative = s[0] === "-";
  const intPart = match[1] ?? "0";
  const fracPart = match[2] ?? "";

  if (fracPart.length > decimals) {
    throw new Error(
      `Amount "${amount}" has ${fracPart.length} fractional digits but ` +
        `decimals is ${decimals}; sub-stroop precision is not supported`,
    );
  }

  const unit = stroopsPerUnit(decimals);
  const scaled = BigInt(intPart) * unit;

  let fracBig = 0n;
  if (fracPart.length > 0) {
    // Left-justify the fractional digits into `decimals` places.
    // e.g. decimals=7, frac="5" -> 5 * 10^6 = 5000000
    fracBig = BigInt(fracPart);
    for (let i = fracPart.length; i < decimals; i++) {
      fracBig *= 10n;
    }
  }

  let result = scaled + fracBig;
  if (negative) {
    result = -result;
  }
  return result;
}

/**
 * Format integer stroops into a fixed-decimal string.
 *
 * The output is reversible: `toStroops(fromStroops(x, d), d) === x`.
 *
 * Examples (decimals = 7):
 *   fromStroops(105000000n) => "10.5000000"
 *   fromStroops(1n)         => "0.0000001"
 *   fromStroops(100000000n) => "10.0000000"
 */
export function fromStroops(stroops: bigint, decimals: number = STELLAR_DECIMALS): string {
  if (decimals < 0 || decimals > 18) {
    throw new Error(`decimals must be between 0 and 18, got ${decimals}`);
  }

  const negative = stroops < 0n;
  const abs = negative ? -stroops : stroops;
  const unit = stroopsPerUnit(decimals);

  const whole = (abs / unit).toString();
  const rem = (abs % unit).toString().padStart(decimals, "0");

  return `${negative ? "-" : ""}${whole}.${rem}`;
}

/**
 * Vesting schedule parameters. All times are UNIX seconds (bigint).
 */
export interface VestingParams {
  /** Total escrowed amount in stroops. */
  totalAmount: bigint;
  /** Vesting start time (UNIX seconds). */
  startTime: bigint;
  /** Cliff time (UNIX seconds); nothing vests before this. */
  cliffTime: bigint;
  /** Vesting end time (UNIX seconds); fully vested at/after this. */
  endTime: bigint;
}

/**
 * Validate a vesting schedule.
 *
 * Requirements: `endTime > startTime` and `startTime <= cliffTime <= endTime`.
 */
export function validateVestingParams(params: VestingParams): void {
  const { totalAmount, startTime, cliffTime, endTime } = params;

  if (totalAmount < 0n) {
    throw new Error("totalAmount must be non-negative");
  }
  if (startTime < 0n || cliffTime < 0n || endTime < 0n) {
    throw new Error("Vesting times must be non-negative");
  }
  if (endTime <= startTime) {
    throw new Error("endTime must be greater than startTime");
  }
  if (cliffTime < startTime) {
    throw new Error("cliffTime must be >= startTime");
  }
  if (cliffTime > endTime) {
    throw new Error("cliffTime must be <= endTime");
  }
}

/**
 * Compute the vested amount at a given timestamp.
 *
 * Semantics:
 *   - now <= startTime        => 0
 *   - now >= endTime          => totalAmount
 *   - now < cliffTime         => 0  (cliff period)
 *   - cliffTime <= now < end  => totalAmount * (now - startTime) / (endTime - startTime)
 *
 * The cliff releases everything that would have vested from startTime up to
 * cliffTime in one step; after the cliff, vesting grows linearly. Integer
 * division truncates toward zero, so the result never over-claims due to
 * rounding.
 */
export function vestedAmount(params: VestingParams, now: bigint): bigint {
  validateVestingParams(params);

  const { totalAmount, startTime, cliffTime, endTime } = params;

  if (now <= startTime) {
    return 0n;
  }
  if (now >= endTime) {
    return totalAmount;
  }
  if (now < cliffTime) {
    return 0n;
  }

  const elapsed = now - startTime;
  const duration = endTime - startTime;
  return (totalAmount * elapsed) / duration;
}

/**
 * Compute the claimable amount: vested tokens minus already-claimed tokens,
 * floored at zero.
 */
export function claimableAmount(vestedNow: bigint, claimedTotal: bigint): bigint {
  if (vestedNow < 0n || claimedTotal < 0n) {
    throw new Error("vestedNow and claimedTotal must be non-negative");
  }
  const claimable = vestedNow - claimedTotal;
  return claimable > 0n ? claimable : 0n;
}

/**
 * Result of a clawback calculation.
 */
export interface ClawbackResult {
  /**
   * Earned vested tokens at the clawback timestamp. These remain claimable by
   * the beneficiary and are *not* returned to the creator.
   */
  revokedVested: bigint;
  /**
   * Unvested tokens still locked in escrow, returned to the creator.
   */
  clawableUnvested: bigint;
}

/**
 * Compute clawback amounts at a given timestamp.
 *
 * Only the unvested portion (`totalAmount - vested(now)`) is returned to the
 * creator. The vested portion (`revokedVested`) snapshots the beneficiary's
 * earned tokens so they remain claimable.
 */
export function clawbackAmount(
  params: VestingParams,
  now: bigint,
  claimedTotal: bigint,
): ClawbackResult {
  validateVestingParams(params);
  if (claimedTotal < 0n) {
    throw new Error("claimedTotal must be non-negative");
  }

  const { totalAmount } = params;
  const vestedNow = vestedAmount(params, now);

  // Earned vested tokens remain claimable by the beneficiary.
  const revokedVested = vestedNow;

  // Unvested tokens still locked in escrow go back to the creator.
  const unvested = totalAmount - vestedNow;
  const clawableUnvested = unvested > 0n ? unvested : 0n;

  return { revokedVested, clawableUnvested };
}

/**
 * Validate that a basis-point value is within `0..10000`.
 */
export function validateBps(bps: bigint | number): void {
  const b = BigInt(bps);
  if (b < 0n || b > MAX_BPS) {
    throw new Error(`bps must be between 0 and ${MAX_BPS}, got ${b}`);
  }
}

/**
 * Split `amount` by an integer basis-point share.
 *
 * Returns `amount * bps / 10000` using exact integer division (truncates
 * toward zero; the unallocated remainder is left to the caller).
 *
 * Examples:
 *   splitByBps(100000000n, 500)  => 5000000n   (5% of 100 XLM)
 *   splitByBps(100000000n, 10000)=> 100000000n (100%)
 */
export function splitByBps(amount: bigint, bps: bigint | number): bigint {
  const b = BigInt(bps);
  validateBps(b);
  if (amount < 0n) {
    throw new Error("amount must be non-negative");
  }
  return (amount * b) / MAX_BPS;
}

/**
 * Split `amount` by a basis-point share, returning both the allocated part
 * and the unallocated remainder.
 *
 * `allocated + remainder === amount`.
 */
export function splitByBpsRemainder(
  amount: bigint,
  bps: bigint | number,
): { allocated: bigint; remainder: bigint } {
  const b = BigInt(bps);
  validateBps(b);
  if (amount < 0n) {
    throw new Error("amount must be non-negative");
  }
  const allocated = (amount * b) / MAX_BPS;
  const remainder = amount - allocated;
  return { allocated, remainder };
}
