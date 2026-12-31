# Architecture Overview

```text
Frontend (React 18 + TypeScript + Vite + Monaco + ethers v6)
  ├── IDE Tab: Multi-file Explorer, Monaco Editor, Compiler Controls, ContractInteractor
  ├── DEX Monitor Tab: Verified 5-field QuoterV2 + V2/SushiSwap Route Comparator
  └── Dashboard Tab: Scanner Controls, Risk Policy, Opportunities, History, Logs
           │  HTTP REST (/api/*) + WebSocket (/ws)
Backend (Node.js ESM + Express + ws)
  ├── config/env.mjs          Validated env loader
  ├── config/networks.mjs     Verified Mainnet / Sepolia / Hardhat registry
  ├── services/compiler.mjs   Multi-file solc 0.8.24 + OZ import resolver
  ├── services/dexEngine.mjs  Real on-chain V2/V3/SushiSwap quoting + retry
  ├── services/riskEngine.mjs Fees, slippage, gas cap, allowlists, stale TTL
  ├── services/arbitrageEngine.mjs  Monitoring loop + net profit model
  ├── services/store.mjs      Atomic JSON persistence (data/nova-state.json)
  └── services/logger.mjs     Structured ring-buffer logger + secret redaction
           │  JSON-RPC (read-only on Mainnet)
Smart Contracts (Solidity 0.8.24 + OpenZeppelin 5.x)
  ├── MultiHopSwap.sol        Ownable2Step + Pausable + ReentrancyGuard + SafeERC20 vault
  ├── ArbitrageExecutor.sol   Atomic 2-leg V2/V3 swapper + Aave V3 flashLoanSimple receiver
  └── interfaces/IDexInterfaces.sol  Official verified interfaces
```
