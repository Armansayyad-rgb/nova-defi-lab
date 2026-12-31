# Security Review & Policy

> This is an **internal engineering review**, NOT an independent third-party smart contract security audit. Do not deploy with real funds without an independent audit.

## Controls Implemented
- **OpenZeppelin 5.x**: `Ownable2Step`, `Pausable`, `ReentrancyGuard`, `SafeERC20` (`forceApprove` with reset).
- **Flash-Loan Callback Auth**: Checks both `msg.sender == address(POOL)` and `initiator == address(this)`.
- **Allowlists & Limits**: Router allowlist, token allowlist, `maxTradeSize`, `deadline`, `minAmountOut`, `minProfit`.
- **Mainnet Safety Lock**: Hard-disabled automated Mainnet execution in backend (`ALLOW_MAINNET_EXECUTION=false`), UI write guards restricted to `31337` and `11155111`.
- **Backend Hardening**: Security headers (`nosniff`, `DENY`, `no-referrer`), CORS origin allowlist, in-memory rate limiting, optional `API_AUTH_TOKEN`, path traversal check in compiler and file API, secret redaction in `logger.mjs`.
- **Secrets**: Zero hardcoded private keys, seed phrases, or API keys.

## Remaining Risks
- `ArbitrageExecutor.sol` has not been independently audited or run through Slither/Mythril in this VM.
- Mainnet MEV / front-running / sandwich attacks are not mitigated by private relay integration.
- `jsonStore` writes to disk without OS-level encryption; do not store secrets in workspace state.
