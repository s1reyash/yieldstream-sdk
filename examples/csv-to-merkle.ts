/**
 * Example A: Build a Merkle root and proofs from a recipients CSV.
 * Run with: npx tsx examples/csv-to-merkle.ts
 */
import { buildMerkleTree } from "../src/index.js";

const csv = `address,amount
GCFIRY65OQE7DFP5KLNS2PF2LVZMUZYJX4OZIEQ36N2IQANUB5XVYOJR,10000000
GDQP2KPQGKIHYJGXNUIYOMHARUARCA7DJT5FO2FFOOKY3B2WSQHG4W37,25000000`;

const recipients = csv
  .trim()
  .split("\n")
  .slice(1)
  .map((line, index) => {
    const [address, amount] = line.split(",");
    return { index, address, amount: BigInt(amount) };
  });

const tree = buildMerkleTree(recipients);
console.log("Merkle root:", tree.root);
console.log("Proof for recipient 0:", tree.getProof(0));
