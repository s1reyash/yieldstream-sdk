import { describe, expect, it } from "vitest";
import {
  toStroops,
  fromStroops,
  stroopsPerUnit,
  vestedAmount,
  claimableAmount,
  clawbackAmount,
  validateVestingParams,
  splitByBps,
  splitByBpsRemainder,
  validateBps,
  MAX_BPS,
  type VestingParams,
} from "../src/math.js";
import type { VestingSchedule } from "../src/types.js";

const BIG_TOTAL = 100_000_000n; // 100 XLM in stroops (7 decimals)

function makeParams(overrides: Partial<VestingParams> = {}): VestingParams {
  return {
    totalAmount: BIG_TOTAL,
    startTime: 1000n,
    cliffTime: 2000n,
    endTime: 5000n,
    ...overrides,
  };
}

describe("decimal <-> stroop conversion (math.ts)", () => {
  it("toStroops parses decimal strings exactly (no floats)", () => {
    expect(toStroops("10.5", 7)).toBe(105_000_000n);
    expect(toStroops("10", 7)).toBe(100_000_000n);
    expect(toStroops("0.0000001", 7)).toBe(1n);
    expect(toStroops("10.5000000", 7)).toBe(105_000_000n);
    expect(toStroops("0", 7)).toBe(0n);
    expect(toStroops("-1.25", 7)).toBe(-12_500_000n);
  });

  it("toStroops passes bigint through as stroops", () => {
    expect(toStroops(42n, 7)).toBe(42n);
  });

  it("toStroops uses default 7 decimals", () => {
    expect(toStroops("10.5")).toBe(105_000_000n);
  });

  it("toStroops throws on sub-stroop (excess fractional) precision", () => {
    expect(() => toStroops("10.12345678", 7)).toThrow();
  });

  it("toStroops throws on invalid decimal strings", () => {
    expect(() => toStroops("abc", 7)).toThrow();
    expect(() => toStroops("", 7)).toThrow();
  });

  it("fromStroops formats exactly and is reversible", () => {
    expect(fromStroops(105_000_000n, 7)).toBe("10.5000000");
    expect(fromStroops(1n, 7)).toBe("0.0000001");
    expect(fromStroops(100_000_000n, 7)).toBe("10.0000000");
    expect(fromStroops(0n, 7)).toBe("0.0000000");
    expect(fromStroops(-125_000_000n, 7)).toBe("-12.5000000");
  });

  it("round-trip is exact for a range of values", () => {
    const values = [0n, 1n, 1234567n, 100_000_000n, 999_999_999n];
    for (const v of values) {
      expect(toStroops(fromStroops(v, 7), 7)).toBe(v);
    }
  });

  it("stroopsPerUnit returns 10^decimals", () => {
    expect(stroopsPerUnit(7)).toBe(10_000_000n);
    expect(stroopsPerUnit(0)).toBe(1n);
    expect(stroopsPerUnit(2)).toBe(100n);
  });
});

describe("vested amount: cliff / linear boundaries", () => {
  it("returns 0 before or at start time", () => {
    const p = makeParams();
    expect(vestedAmount(p, 0n)).toBe(0n);
    expect(vestedAmount(p, 999n)).toBe(0n);
    expect(vestedAmount(p, 1000n)).toBe(0n); // exactly start
  });

  it("returns 0 during the cliff period (start < now < cliff)", () => {
    const p = makeParams();
    expect(vestedAmount(p, 1500n)).toBe(0n);
    expect(vestedAmount(p, 1999n)).toBe(0n);
  });

  it("releases the cliff portion at cliff time", () => {
    const p = makeParams(); // total 100M, start 1000, cliff 2000, end 5000
    // 100M * (2000 - 1000) / (5000 - 1000) = 100M * 1000 / 4000 = 25M
    expect(vestedAmount(p, 2000n)).toBe(25_000_000n);
  });

  it("vests linearly between cliff and end", () => {
    const p = makeParams();
    // now = 3000: 100M * (3000-1000) / 4000 = 100M * 2000/4000 = 50M
    expect(vestedAmount(p, 3000n)).toBe(50_000_000n);
    // now = 4999: 100M * 3999 / 4000 = 99,975,000 (integer division truncates)
    expect(vestedAmount(p, 4999n)).toBe(99_975_000n);
  });

  it("returns total at or after end time", () => {
    const p = makeParams();
    expect(vestedAmount(p, 5000n)).toBe(BIG_TOTAL); // exactly end
    expect(vestedAmount(p, 5001n)).toBe(BIG_TOTAL);
    expect(vestedAmount(p, 10_000_000n)).toBe(BIG_TOTAL);
  });

  it("rejects invalid schedules", () => {
    expect(() => validateVestingParams(makeParams({ endTime: 1000n }))).toThrow(); // end == start
    expect(() => validateVestingParams(makeParams({ endTime: 500n }))).toThrow(); // end < start
    expect(() =>
      validateVestingParams(makeParams({ cliffTime: 500n })),
    ).toThrow(); // cliff < start
    expect(() =>
      validateVestingParams(makeParams({ cliffTime: 9000n })),
    ).toThrow(); // cliff > end
    expect(() =>
      validateVestingParams(makeParams({ totalAmount: -1n })),
    ).toThrow();
  });

  it("handles cliff equal to start (no cliff period)", () => {
    const p = makeParams({ cliffTime: 1000n });
    // now = 3000: 100M * 2000 / 4000 = 50M
    expect(vestedAmount(p, 3000n)).toBe(50_000_000n);
    expect(vestedAmount(p, 1000n)).toBe(0n);
  });

  it("handles cliff equal to end (only end boundary vests everything)", () => {
    const p = makeParams({ cliffTime: 5000n, endTime: 5000n });
    // cliff == end: the [cliff, end) linear window is empty; anything
    // at/after end vests in full.
    expect(vestedAmount(p, 4999n)).toBe(0n);
    expect(vestedAmount(p, 5000n)).toBe(BIG_TOTAL);
  });
});

describe("claimable amount", () => {
  it("returns vested minus claimed", () => {
    expect(claimableAmount(50_000_000n, 10_000_000n)).toBe(40_000_000n);
  });

  it("floors at zero when claimed exceeds vested", () => {
    expect(claimableAmount(10_000_000n, 50_000_000n)).toBe(0n);
    expect(claimableAmount(0n, 100n)).toBe(0n);
  });

  it("returns zero when nothing vested or claimed", () => {
    expect(claimableAmount(0n, 0n)).toBe(0n);
  });
});

describe("clawback: unvested returned, revoked_vested snapshot", () => {
  const p = makeParams(); // total 100M, start 1000, cliff 2000, end 5000

  it("before start: all unvested returns to creator, nothing revoked", () => {
    const r = clawbackAmount(p, 500n, 0n);
    expect(r.revokedVested).toBe(0n);
    expect(r.clawableUnvested).toBe(BIG_TOTAL);
  });

  it("mid-vesting: revokedVested is earned amount, clawable is unvested remainder", () => {
    // now = 3000 => vested = 50M
    const r = clawbackAmount(p, 3000n, 0n);
    expect(r.revokedVested).toBe(50_000_000n);
    expect(r.clawableUnvested).toBe(50_000_000n);
    expect(r.revokedVested + r.clawableUnvested).toBe(BIG_TOTAL);
  });

  it("claimed tokens do not reduce the unvested clawback", () => {
    // now = 3000 => vested 50M; claimed 10M already paid out
    const r = clawbackAmount(p, 3000n, 10_000_000n);
    expect(r.revokedVested).toBe(50_000_000n); // earned still claimable
    expect(r.clawableUnvested).toBe(50_000_000n); // unvested only
  });

  it("at/after end: nothing unvested, all revoked", () => {
    const r = clawbackAmount(p, 5000n, 0n);
    expect(r.revokedVested).toBe(BIG_TOTAL);
    expect(r.clawableUnvested).toBe(0n);
  });

  it("rejects negative claimedTotal", () => {
    expect(() => clawbackAmount(p, 3000n, -1n)).toThrow();
  });
});

describe("basis-point helpers (0..10000 bps)", () => {
  it("splits amounts by integer bps exactly", () => {
    expect(splitByBps(100_000_000n, 500n)).toBe(5_000_000n); // 5%
    expect(splitByBps(100_000_000n, 1_000n)).toBe(10_000_000n); // 10%
    expect(splitByBps(100_000_000n, 10_000n)).toBe(100_000_000n); // 100%
    expect(splitByBps(100_000_000n, 0n)).toBe(0n); // 0%
    expect(splitByBps(1_000_000_000n, 250n)).toBe(25_000_000n); // 2.5%
  });

  it("splitByBpsRemainder allocated + remainder === amount", () => {
    const amount = 100_000_000n;
    for (const bps of [0n, 1n, 500n, 3333n, 10_000n]) {
      const { allocated, remainder } = splitByBpsRemainder(amount, bps);
      expect(allocated + remainder).toBe(amount);
      expect(allocated).toBe(splitByBps(amount, bps));
    }
  });

  it("validateBps accepts 0..10000 and rejects outside", () => {
    validateBps(0n);
    validateBps(10000n);
    validateBps(5000);
    expect(() => validateBps(-1n)).toThrow();
    expect(() => validateBps(10_001n)).toThrow();
    expect(() => validateBps(100_000n)).toThrow();
  });

  it("MAX_BPS is 10000", () => {
    expect(MAX_BPS).toBe(10_000n);
  });
});

describe("VestingSchedule type shape", () => {
  it("typed state structure matches contract fields", () => {
    const schedule: VestingSchedule = {
      id: 1,
      creator: "GD...",
      beneficiary: "GB...",
      token: "USDC",
      totalAmount: BIG_TOTAL,
      startTime: 1000n,
      cliffTime: 2000n,
      endTime: 5000n,
      clawbackEnabled: true,
      claimedAmount: 0n,
      revokedVested: 0n,
      createdAt: 1000n,
    };
    expect(schedule.clawbackEnabled).toBe(true);
    expect(schedule.totalAmount).toBe(BIG_TOTAL);
  });
});
