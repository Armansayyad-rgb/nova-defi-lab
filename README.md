# NOVA DeFi Lab V3.1

A completed, testable, local-first DeFi development IDE, multi-DEX quote/arbitrage monitoring engine, and Aave V3 flash-loan receiver platform built on the existing V3 repository.

> **Safety notice:** Ethereum Mainnet is **read-only by default** (`ALLOW_MAINNET_EXECUTION=false`). Automated Mainnet trading is hard-disabled. Smart contracts have **not** undergone an independent third-party security audit.

## What's included
- **Multi-file Solidity IDE**: Monaco editor, Solidity syntax highlighting, create/delete/switch files, autosave to browser `localStorage` and backend JSON store, optimizer runs setting, multi-file compilation (`solc 0.8.24` + OpenZeppelin import resolution), compiler diagnostics, ABI/bytecode output, and dynamic ABI-driven contract interaction UI.
- **Wallet & Network Integration**: MetaMask / EIP-1193 connect, disconnect, account switching, explicit network switching (`Hardhat Localhost 31337`, `Sepolia 11155111`, `Ethereum Mainnet 1 read-only`), chain ID guards.
- **Smart Contracts (`contracts/`)**:
  - `MultiHopSwap.sol` — Upgraded educational custody vault with OpenZeppelin `Ownable2Step`, `Pausable`, `ReentrancyGuard`, and `SafeERC20` rescue.
  - `ArbitrageExecutor.sol` — Atomic 2-leg multi-DEX arbitrage executor (`DEX_V2` & `DEX_V3` `SwapRouter02`) with Aave V3 `flashLoanSimple` callback authentication, allowlists, deadline/slippage/minProfit enforcement, pause, and emergency withdrawal.
  - `interfaces/IDexInterfaces.sol` — Official verified Uniswap V2, Uniswap V3 (`QuoterV2` 5-field struct), `SwapRouter02`, and Aave V3 interfaces.
  - `mocks/` — Deterministic local Hardhat fixtures (`MockERC20`, `MockUniswapV2Router`, `MockUniswapV3Router`, `MockAaveV3Pool`, `MockAaveV3PoolAddressesProvider`).
- **Backend Service (`server/`)**: Express REST API + WebSocket (`/ws`), multi-file compiler, real on-chain DEX quote engine, risk engine, arbitrage monitoring scanner, structured logger with secret redaction, atomic JSON persistence (`data/nova-state.json`), rate limiting, security headers, optional `API_AUTH_TOKEN`, and graceful shutdown.
- **Operations Dashboard**: Live wallet/network/scanner status, start/pause/stop/scan-once/emergency-stop controls, risk policy editor, detected opportunities, simulation/execution history, deployments, and logs.

## Quick Start
```bash
npm install
npm run compile
npm run test:backend
npm run build
npm run dev
```
Open `http://127.0.0.1:5173`. API runs at `http://127.0.0.1:3001`.

For smart contract unit/flash-loan tests (requires Node.js 20/22 LTS for Hardhat 2.26.3 native `@nomicfoundation/edr`):
```bash
npm test
```

## Documentation Index
- [AUDIT.md](AUDIT.md) — Initial audit of original V3 repository
- [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) — Engineering plan
- [FEATURE_STATUS.md](FEATURE_STATUS.md) — Final feature classification
- [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md) — Honest limitations & unverified items
- [INSTALLATION.md](INSTALLATION.md) | [CONFIGURATION.md](CONFIGURATION.md) | [ARCHITECTURE.md](ARCHITECTURE.md)
- [SMART_CONTRACTS.md](SMART_CONTRACTS.md) | [DEX_INTEGRATION.md](DEX_INTEGRATION.md) | [FLASH_LOANS.md](FLASH_LOANS.md)
- [SECURITY.md](SECURITY.md) | [TESTING.md](TESTING.md)
