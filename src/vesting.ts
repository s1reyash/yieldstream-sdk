import {
  Account,
  Address,
  Contract,
  Networks,
  Operation,
  Transaction,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import type {
  CreateVestingParams,
  VestingClawbackParams,
  VestingClaimParams,
  VestingSchedule,
  VestingEvent,
  VestingEventType,
  YieldStreamVestingClientConfig,
} from "./types.js";
import {
  claimableAmount,
  clawbackAmount,
  vestedAmount,
  validateVestingParams,
  type VestingParams,
} from "./math.js";

const TESTNET_NETWORK_PASSPHRASE = Networks.TESTNET;
const TESTNET_RPC_URL = "https://soroban-testnet.stellar.org";

/**
 * High-level typed client for the YieldStreamVesting Soroban contract.
 *
 * Wraps contract address binding, transaction build for
 * `create_vesting` / `claim` / `clawback`, and read-only RPC simulations
 * for `get_vesting`, `get_vesting_count`, `vested_amount`, and
 * `claimable_amount`.
 *
 * Exact-actor semantics:
 *   - create_vesting is signed by `creator` and escrows total_amount
 *   - claim is signed by `beneficiary` and transfers vested(now) - claimed
 *   - clawback is signed by `creator` and returns only unvested tokens,
 *     snapshotting revoked_vested so earned vested tokens remain claimable
 */
export class YieldStreamVestingClient {
  readonly contractId: string;
  readonly contract: Contract;
  readonly networkPassphrase: string;
  readonly rpcUrl: string;
  private _server?: rpc.Server;

  constructor(config: YieldStreamVestingClientConfig) {
    if (!config.contractId) {
      throw new Error("YieldStreamVestingClient requires a contractId");
    }
    this.contractId = config.contractId;
    this.contract = new Contract(config.contractId);
    this.networkPassphrase = config.networkPassphrase ?? TESTNET_NETWORK_PASSPHRASE;
    this.rpcUrl = config.rpcUrl ?? TESTNET_RPC_URL;
  }

  get server(): rpc.Server {
    if (!this._server) {
      this._server = new rpc.Server(this.rpcUrl);
    }
    return this._server;
  }

  // ------------------------------------------------------------------
  // Transaction builders (write operations)
  // ------------------------------------------------------------------

  /**
   * Builds an Operation for `create_vesting(creator, beneficiary, token,
   * total_amount, start_time, cliff_time, end_time, clawback_enabled)`.
   */
  buildCreateVestingOp(params: CreateVestingParams): xdr.Operation {
    const creatorVal = Address.fromString(params.creator).toScVal();
    const beneficiaryVal = Address.fromString(params.beneficiary).toScVal();
    const tokenVal = Address.fromString(params.token).toScVal();
    const amountVal = nativeToScVal(BigInt(params.totalAmount), { type: "i128" });
    const startVal = nativeToScVal(BigInt(params.startTime), { type: "u64" });
    const cliffVal = nativeToScVal(BigInt(params.cliffTime), { type: "u64" });
    const endVal = nativeToScVal(BigInt(params.endTime), { type: "u64" });
    const clawbackVal = xdr.ScVal.scvBool(params.clawbackEnabled);

    return this.contract.call(
      "create_vesting",
      creatorVal,
      beneficiaryVal,
      tokenVal,
      amountVal,
      startVal,
      cliffVal,
      endVal,
      clawbackVal,
    );
  }

  /**
   * Builds a full `create_vesting` transaction (signed by `creator`).
   */
  async buildCreateVestingTx(
    params: CreateVestingParams,
    options?: { fee?: number | string; timeoutInSeconds?: number; sourceAccount?: Account },
  ): Promise<Transaction> {
    const sourceAccount =
      options?.sourceAccount ?? (await this.server.getAccount(params.creator));

    const op = this.buildCreateVestingOp(params);

    return new TransactionBuilder(sourceAccount, {
      fee: options?.fee?.toString() ?? "100000",
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(op)
      .setTimeout(options?.timeoutInSeconds ?? 30)
      .build();
  }

  /** Alias matching the contract entrypoint name. */
  createVesting = this.buildCreateVestingTx.bind(this);

  /**
   * Builds an Operation for `claim(beneficiary, vesting_id)`.
   */
  buildClaimOp(params: VestingClaimParams): xdr.Operation {
    const beneficiaryVal = Address.fromString(params.beneficiary).toScVal();
    const idVal = xdr.ScVal.scvU32(params.vestingId);

    return this.contract.call("claim", beneficiaryVal, idVal);
  }

  /**
   * Builds a full `claim` transaction (signed by `beneficiary`).
   */
  async buildClaimTx(
    params: VestingClaimParams,
    options?: { fee?: number | string; timeoutInSeconds?: number; sourceAccount?: Account },
  ): Promise<Transaction> {
    const sourceAccount =
      options?.sourceAccount ?? (await this.server.getAccount(params.beneficiary));

    const op = this.buildClaimOp(params);

    return new TransactionBuilder(sourceAccount, {
      fee: options?.fee?.toString() ?? "100000",
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(op)
      .setTimeout(options?.timeoutInSeconds ?? 30)
      .build();
  }

  /** Alias matching the contract entrypoint name. */
  claim = this.buildClaimTx.bind(this);

  /**
   * Builds an Operation for `clawback(creator, vesting_id)`.
   */
  buildClawbackOp(params: VestingClawbackParams): xdr.Operation {
    const creatorVal = Address.fromString(params.creator).toScVal();
    const idVal = xdr.ScVal.scvU32(params.vestingId);

    return this.contract.call("clawback", creatorVal, idVal);
  }

  /**
   * Builds a full `clawback` transaction (signed by `creator`).
   */
  async buildClawbackTx(
    params: VestingClawbackParams,
    options?: { fee?: number | string; timeoutInSeconds?: number; sourceAccount?: Account },
  ): Promise<Transaction> {
    const sourceAccount =
      options?.sourceAccount ?? (await this.server.getAccount(params.creator));

    const op = this.buildClawbackOp(params);

    return new TransactionBuilder(sourceAccount, {
      fee: options?.fee?.toString() ?? "100000",
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(op)
      .setTimeout(options?.timeoutInSeconds ?? 30)
      .build();
  }

  /** Alias matching the contract entrypoint name. */
  clawback = this.buildClawbackTx.bind(this);

  // ------------------------------------------------------------------
  // Read-only RPC queries (simulation)
  // ------------------------------------------------------------------

  private async simulateCall(method: string, ...args: xdr.ScVal[]): Promise<any> {
    const dummySource = new Address(
      "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
    );
    const account = new Account(dummySource.toString(), "0");

    const tx = new TransactionBuilder(account, {
      fee: "100",
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(this.contract.call(method, ...args))
      .setTimeout(30)
      .build();

    const sim = await this.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) {
      throw new Error(`Simulation failed for ${method}: ${sim.error}`);
    }

    if (rpc.Api.isSimulationSuccess(sim) && sim.result) {
      return scValToNative(sim.result.retval);
    }

    throw new Error(`No return value from simulation of ${method}`);
  }

  /**
   * Retrieves the full vesting schedule state by ID.
   *
   * Maps the contract's `get_vesting` return value onto `VestingSchedule`.
   * Field names mirror the distributor contract's snake_case convention and
   * must match the YieldStreamVesting contract's returned struct.
   */
  async getVesting(vestingId: number): Promise<VestingSchedule> {
    const raw = await this.simulateCall("get_vesting", xdr.ScVal.scvU32(vestingId));

    return {
      id: Number(raw.id),
      creator: raw.creator.toString(),
      beneficiary: raw.beneficiary.toString(),
      token: raw.token.toString(),
      totalAmount: BigInt(raw.total_amount),
      startTime: BigInt(raw.start_time),
      cliffTime: BigInt(raw.cliff_time),
      endTime: BigInt(raw.end_time),
      clawbackEnabled: Boolean(raw.clawback_enabled),
      claimedAmount: BigInt(raw.claimed_amount),
      revokedVested: BigInt(raw.revoked_vested),
      createdAt: BigInt(raw.created_at),
    };
  }

  /**
   * Gets the total number of vesting schedules created so far.
   */
  async getVestingCount(): Promise<number> {
    const res = await this.simulateCall("get_vesting_count");
    return Number(res);
  }

  /**
   * Gets the vested amount for a vesting schedule at a given timestamp.
   */
  async vestedAmount(vestingId: number, timestamp: bigint | number): Promise<bigint> {
    const res = await this.simulateCall(
      "vested_amount",
      xdr.ScVal.scvU32(vestingId),
      nativeToScVal(BigInt(timestamp), { type: "u64" }),
    );
    return BigInt(res);
  }

  /**
   * Gets the claimable amount for a vesting schedule at a given timestamp.
   */
  async claimableAmount(vestingId: number, timestamp: bigint | number): Promise<bigint> {
    const res = await this.simulateCall(
      "claimable_amount",
      xdr.ScVal.scvU32(vestingId),
      nativeToScVal(BigInt(timestamp), { type: "u64" }),
    );
    return BigInt(res);
  }

  // ------------------------------------------------------------------
  // Local (off-chain) math helpers
  // ------------------------------------------------------------------

  /**
   * Computes the vested amount locally using exact bigint math. Useful for
   * UIs and for validating on-chain values without an RPC round-trip.
   */
  localVestedAmount(params: VestingParams, now: bigint): bigint {
    return vestedAmount(params, now);
  }

  /**
   * Computes the claimable amount locally: vested(now) - claimedTotal.
   */
  localClaimableAmount(vestedNow: bigint, claimedTotal: bigint): bigint {
    return claimableAmount(vestedNow, claimedTotal);
  }

  /**
   * Computes clawback amounts locally.
   */
  localClawbackAmount(params: VestingParams, now: bigint, claimedTotal: bigint) {
    return clawbackAmount(params, now, claimedTotal);
  }
}
