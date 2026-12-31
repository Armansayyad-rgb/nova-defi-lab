# Known Limitations (External / Environment Only)

1. **Node.js 18 vs. Hardhat 2.26.3 (`@nomicfoundation/edr@0.26.0`)**: In this VM (Node v18.20.4), `npx hardhat compile` and `npx tsc -p tsconfig.hardhat.json --noEmit` succeed, while `npx hardhat test` requires **Node 22 LTS** to load `edr.wasi.cjs`.
2. **External RPC Credentials Required**: Live Sepolia/Mainnet quotes and Mainnet-fork tests require user-supplied `SEPOLIA_RPC_URL` / `MAINNET_RPC_URL` in `.env`.
3. **Single Bundled `solc` Binary**: The compiler version selector queries `/api/compiler/versions` and validates requests against installed local compilers; only `0.8.24` is bundled by default.
4. **No Automated Mainnet Trading**: Hard-disabled (`ALLOW_MAINNET_EXECUTION=false`). Execution buttons are locked to Hardhat (`31337`) and Sepolia (`11155111`) only.
5. **No External Library Linking or MEV Private Relays**: Linked Solidity libraries are rejected cleanly; no Flashbots/private RPC relay integration is bundled.
6. **No Independent Security Audit / Slither**: Third-party audit and static analysis (`slither`/`mythril`) have not been performed.
