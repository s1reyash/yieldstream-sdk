# YieldStream SDK Examples

These examples assume no prior Soroban experience:

1. **[`csv-to-merkle.ts`](./csv-to-merkle.ts)** — Reads a CSV of recipient addresses and amounts, builds a Merkle tree, and prints the Merkle root and per-recipient proofs.
2. **[`minimal-claim.ts`](./minimal-claim.ts)** — Connects a `YieldStreamClient` to Soroban Testnet and submits a minimal `claim` call using a recipient's proof.
