export type Hash32 = Uint8Array;

export interface Recipient {
  /** Stellar address (G... for accounts, C... for contracts) */
  address: string;
  /** Token amount in base units / contract scale (bigint, string, or number) */
  amount: bigint | string | number;
}

export interface ClaimItem {
  index: number;
  recipient: string;
  amount: bigint | string | number;
}

export interface ClaimProof {
  index: number;
  recipient: string;
  amount: bigint;
  leaf: Uint8Array;
  leafHex: string;
  proof: Uint8Array[];
  proofHex: string[];
}

export interface TreeResult {
  root: Uint8Array;
  rootHex: string;
  leaves: Uint8Array[];
  proofs: ClaimProof[];
  totalAmount: bigint;
  numRecipients: number;
}

export enum DistributionStatus {
  Active = 0,
  Cancelled = 1,
  Completed = 2,
  Expired = 3,
}

export interface Distribution {
  id: number;
  creator: string;
  token: string;
  merkleRoot: string;
  totalAmount: bigint;
  claimedAmount: bigint;
  numRecipients: number;
  claimedCount: number;
  createdAt: bigint;
  endTime: bigint;
  status: DistributionStatus;
}

export interface YieldStreamClientConfig {
  /** Contract address on Stellar (starts with C...) */
  contractId: string;
  /** Stellar network passphrase (defaults to Testnet passphrase) */
  networkPassphrase?: string;
  /** Horizon / Soroban RPC URL */
  rpcUrl?: string;
}

export interface CreateCampaignParams {
  creator: string;
  token: string;
  merkleRoot: Uint8Array | string;
  totalAmount: bigint | string | number;
  numRecipients: number;
  endTime?: bigint | number;
}

export interface ClaimParams {
  distributionId: number;
  index: number;
  recipient: string;
  amount: bigint | string | number;
  proof: (Uint8Array | string)[];
}

export interface ClaimManyItem {
  distributionId: number;
  index: number;
  recipient: string;
  amount: bigint | string | number;
  proof: (Uint8Array | string)[];
}

export interface TxOptions {
  fee?: number | string;
  timeoutInSeconds?: number;
  sourceAccount?: any;
}

export interface ClaimVector {
  index: number;
  recipient: string;
  amount: number;
  leaf_hex: string;
  proof_hex: string[];
}

export interface TreeVector {
  name: string;
  distribution_id: number;
  total_amount: number;
  num_recipients: number;
  root_hex: string;
  claims: ClaimVector[];
}

export interface VectorFile {
  version: string;
  description: string;
  trees: TreeVector[];
}

// ---------------------------------------------------------------------------
// Vesting types (YieldStreamVesting contract)
// ---------------------------------------------------------------------------

/** Emitted events from the YieldStreamVesting contract. */
export enum VestingEventType {
  Created = "vesting_created",
  Claimed = "vesting_claimed",
  ClawedBack = "vesting_clawed_back",
}

export interface VestingCreatedEvent {
  vestingId: number;
  creator: string;
  beneficiary: string;
  token: string;
  totalAmount: bigint;
  startTime: bigint;
  cliffTime: bigint;
  endTime: bigint;
  clawbackEnabled: boolean;
}

export interface VestingClaimedEvent {
  vestingId: number;
  beneficiary: string;
  amount: bigint;
}

export interface VestingClawedBackEvent {
  vestingId: number;
  creator: string;
  clawableUnvested: bigint;
  revokedVested: bigint;
}

export type VestingEvent =
  | { type: "vesting_created"; event: VestingCreatedEvent }
  | { type: "vesting_claimed"; event: VestingClaimedEvent }
  | { type: "vesting_clawed_back"; event: VestingClawedBackEvent };

/** On-chain vesting schedule state as returned by `get_vesting`. */
export interface VestingSchedule {
  id: number;
  creator: string;
  beneficiary: string;
  token: string;
  totalAmount: bigint;
  startTime: bigint;
  cliffTime: bigint;
  endTime: bigint;
  clawbackEnabled: boolean;
  claimedAmount: bigint;
  revokedVested: bigint;
  createdAt: bigint;
}

/** Parameters for creating a vesting schedule via `create_vesting`. */
export interface CreateVestingParams {
  creator: string;
  beneficiary: string;
  token: string;
  totalAmount: bigint | string | number;
  startTime: bigint | number;
  cliffTime: bigint | number;
  endTime: bigint | number;
  clawbackEnabled: boolean;
}

/** Parameters for claiming from a vesting schedule. */
export interface VestingClaimParams {
  beneficiary: string;
  vestingId: number;
}

/** Parameters for clawing back a vesting schedule. */
export interface VestingClawbackParams {
  creator: string;
  vestingId: number;
}

/** Configuration for the YieldStreamVesting client. */
export interface YieldStreamVestingClientConfig {
  /** Contract address on Stellar (starts with C...) */
  contractId: string;
  /** Stellar network passphrase (defaults to Testnet passphrase) */
  networkPassphrase?: string;
  /** Horizon / Soroban RPC URL */
  rpcUrl?: string;
}
