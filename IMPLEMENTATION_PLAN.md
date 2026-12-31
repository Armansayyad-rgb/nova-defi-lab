# Implementation Plan — NOVA DeFi Lab V3.1

1. **Smart Contracts (`contracts/`)**
   - Upgrade `MultiHopSwap.sol` with OpenZeppelin `Ownable2Step`, `Pausable`, `ReentrancyGuard`, `SafeERC20` while keeping backward compatibility.
   - Add `contracts/interfaces/IDexInterfaces.sol` with verified Uniswap V2, Uniswap V3 (`QuoterV2` 5-field struct, `SwapRouter02`), and Aave V3 (`IPoolAddressesProvider`, `IPool`, `IFlashLoanSimpleReceiver`) interfaces.
   - Implement `contracts/ArbitrageExecutor.sol` with router/token allowlists, atomic 2-leg V2/V3 swaps, Aave V3 `flashLoanSimple` callback authentication, exact debt+premium repayment, slippage/deadline/minProfit enforcement, pause, and owner rescue.
   - Add deterministic local mocks (`MockERC20`, `MockUniswapV2Router`, `MockUniswapV3Router`, `MockAaveV3Pool`) for offline Hardhat testing.

2. **Backend Service (`server/`)**
   - `config/env.mjs` & `config/networks.mjs` (verified official addresses for Mainnet, Sepolia, Hardhat Localhost).
   - `services/logger.mjs` (structured ring-buffer logger with secret redaction).
   - `services/store.mjs` (atomic JSON persistence surviving restarts).
   - `services/compiler.mjs` (multi-file Solidity compilation + OpenZeppelin import resolution + compiler diagnostics).
   - `services/dexEngine.mjs` (real on-chain V2/V3/SushiSwap quoting, reserves, price impact, slippage, fees).
   - `services/riskEngine.mjs` (profitability, gas cap, slippage, liquidity, allowlists, max trade size, deadline, stale TTL, emergency stop).
   - `services/arbitrageEngine.mjs` (start/pause/stop/scan-once lifecycle, cost model, stale/error tracking).
   - `server/index.mjs` (Express REST API, WebSocket `/ws`, rate limiting, security headers, graceful shutdown).

3. **Frontend (`src/`)**
   - `types.ts`, `utils/networks.ts`, `utils/arbitrage.ts`.
   - Multi-file IDE Explorer + Monaco Editor + autosave + compiler version metadata + diagnostics.
   - Enhanced wallet integration (connect, disconnect, account/chain change, explicit switch-network helper, chain guards).
   - `components/ContractInteractor.tsx` (generic ABI-driven read/write contract interface).
   - `components/DexMonitorTab.tsx` (fixed 5-field `QuoterV2` ABI + V2/SushiSwap quoting, fee/gas/flash-loan breakdown).
   - `components/DashboardTab.tsx` (health, scanner controls, emergency stop, risk config, opportunities, executions, logs, persistent history).

4. **Tests & Verification**
   - Fix Hardhat Node 18 compatibility if needed (or pin compatible version) so Solidity unit & integration tests actually execute and pass.
   - Add `test/MultiHopSwap.ts`, `test/ArbitrageExecutor.ts`, and `test/backend.test.mjs`.
   - Verify `npm run compile`, `npm test`, `npm run test:backend`, `npm run build`, and smoke-test live server endpoints.

5. **Documentation & Packaging**
   - Produce `README.md`, `INSTALLATION.md`, `CONFIGURATION.md`, `ARCHITECTURE.md`, `SMART_CONTRACTS.md`, `DEX_INTEGRATION.md`, `FLASH_LOANS.md`, `SECURITY.md`, `TESTING.md`, `FEATURE_STATUS.md`, `KNOWN_LIMITATIONS.md`, `.env.example`.
   - Package clean ZIP archive (excluding `node_modules/` and `dist/` or as appropriate).
