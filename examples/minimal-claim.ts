/**
 * Example B: Minimal claim flow against a deployed YieldStream Soroban contract.
 */
import { YieldStreamClient } from "../src/index.js";

async function main() {
  const client = new YieldStreamClient({
    rpcUrl: "https://soroban-testnet.stellar.org",
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CBUERYDM7DXTZLLKDBRJKUBPFJ7M4OSUN4T7XKUARU345RLXNAIQD2IU",
  });

  const version = await client.getVersion();
  console.log("Connected to YieldStream contract version:", version);
}

main().catch(console.error);
