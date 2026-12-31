# Configuration Guide

Copy `.env.example` to `.env` before starting the backend. Never commit `.env` or paste private keys/seed phrases into the frontend.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3001` | Express API & WebSocket port |
| `HOST` | `127.0.0.1` | Bind host (keep loopback for local safety) |
| `DATA_DIR` | `./data` | Directory for `nova-state.json` persistence |
| `ALLOWED_ORIGINS` | `http://127.0.0.1:5173,...` | CORS origin allowlist |
| `HARDHAT_RPC_URL` | `http://127.0.0.1:8545` | Local Hardhat RPC |
| `SEPOLIA_RPC_URL` | *(empty)* | Required for backend Sepolia quote polling |
| `MAINNET_RPC_URL` | *(empty)* | Optional read-only Mainnet quote polling & forks |
| `DEFAULT_CHAIN_ID` | `31337` | Default chain ID |
| `API_AUTH_TOKEN` | *(empty)* | Optional Bearer/`X-API-Token` guard for mutating endpoints |
| `SCAN_INTERVAL_MS` | `15000` | Arbitrage monitoring interval (3000–3600000 ms) |
| `STALE_QUOTE_TTL_MS` | `30000` | Max age before a quote is marked stale |
| `RPC_TIMEOUT_MS` | `8000` | Per-RPC call timeout |
| `RPC_MAX_RETRIES` | `2` | Retry count for transient RPC errors |
| `ALLOW_MAINNET_EXECUTION` | `false` | Hard-locked `false` in backend code |
