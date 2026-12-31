# NOVA DeFi Lab V3 — Initial Audit Report

**Audit Date:** 2026-12-30  
**Repository:** `defi-ide-simulator` (`nova-defi-lab@3.0.0`)

## 1. Repository Inventory (Original 13 Files)
- `package.json`, `hardhat.config.ts`, `tsconfig.json`, `vite.config.ts`, `index.html`, `README.md`
- `contracts/MultiHopSwap.sol` (44 lines) — ETH custody demo only (no swaps, no DEX, no flash loans, no OpenZeppelin).
- `scripts/deploy.ts` (11 lines) — deploys `MultiHopSwap`.
- `test/MultiHopSwap.ts` (33 lines) — 3 basic ETH deposit/withdraw tests.
- `server/index.mjs` (56 lines) — Express API with only `/api/health` and `/api/compile`.
- `src/App.tsx` (289 lines) — Single-file Monaco IDE, wallet connect, deploy, basic ETH custody controls, basic QuoterV2 read-only scanner.
- `src/main.tsx` (6 lines), `src/style.css` (6 lines minified).

## 2. Critical Bugs & Gaps Found
1. **Broken Uniswap V3 `QuoterV2` ABI (`src/App.tsx:60`)** — `QuoteExactInputSingleParams` is defined with **4 fields** and is missing `uint160 sqrtPriceLimitX96`. Calls against real Uniswap V3 `QuoterV2` contracts revert/fail.
2. **Mainnet read-only inspection blocked (`src/App.tsx:188`)** — `refreshContract()` calls `requireSigner()`, which throws on Ethereum Mainnet even though Mainnet is declared read-only.
3. **Literal `\\n` escape bug (`server/index.mjs:55`)** — Startup stdout prints literal `\n`.
4. **Misleading contract name (`contracts/MultiHopSwap.sol`)** — Contract is named `MultiHopSwap` but performs zero token swaps, lacks `Ownable2Step`, `Pausable`, `SafeERC20`, and flash-loan support.
5. **No multi-file IDE workspace** — Single hardcoded file (`MultiHopSwap.sol`); no create/rename/delete/switch files or backend persistence.
6. **No wallet disconnect or network switching helper** — Missing explicit EIP-3085/3326 switch helper and disconnect state.
7. **No generic ABI-driven contract interaction UI** — Only hardcoded `owner()`, `getBalance()`, `withdraw()`, and `0.001 ETH` deposit.
8. **No actual DEX V2 / SushiSwap / pool liquidity integration** — No reserve checks, no price impact, no slippage math, no gas or fee deductions.
9. **No arbitrage detection engine, risk engine, or Aave V3 flash-loan receiver** — Only a single manual gross-spread check.
10. **No persistence, WebSocket, structured logging, rate limiting, or graceful shutdown** in `server/index.mjs`.
11. **Node.js runtime compatibility issue** — `@nomicfoundation/edr@0.26.0` (pulled by `hardhat@^2.26.3`) requires Node >= 22. Running `npx hardhat test` on Node 18.20.4 fails with `Cannot find module './edr.wasi.cjs'`, whereas `npm run build` and `npx hardhat compile` succeed.

## 3. Security Findings
- Existing `MultiHopSwap.sol` uses custom `nonReentrant` and `onlyOwner` modifiers rather than audited OpenZeppelin `ReentrancyGuard`/`Ownable2Step`.
- `withdraw()` sends ETH via `.call{value: amount}("")` without `Pausable` emergency stop or ERC-20 rescue.
- No rate limiting or security headers on Express API.
- `solc` import resolver in `server/index.mjs` properly checks `candidate.startsWith(nodeModules + path.sep)` (good).
- No private keys, seed phrases, or API secrets were found hardcoded in the repository (good).

## 4. Baseline Verification Results
- `npm run build`: **PASS** (`vite v6.4.6`, 3.29s)
- `npx hardhat compile`: **PASS** (`solc 0.8.24`, 1 contract)
- `npx hardhat test`: **FAIL** on Node 18.20.4 due to `@nomicfoundation/edr@0.26.0` native binary requiring Node >= 22.
