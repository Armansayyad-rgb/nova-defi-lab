# Aave V3 Flash-Loan Integration

## Verified Official Addresses
| Network | PoolAddressesProvider | Pool |
| --- | --- | --- |
| Ethereum Mainnet (1) | `0x2f39d218133AFaB8F2B819B1066c7E434Ad94E9e` | `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2` |
| Sepolia Testnet (11155111) | `0x012bAC54348C0E635dCAc9D5FB99f06F24136C9A` | `0x6Ae43d3271ff6888e7Fc43Fd7321a503ff738951` |

## Flow in `ArbitrageExecutor.sol`
1. Owner calls `executeFlashLoanArbitrage(asset, amount, params)`.
2. Contract validates allowlists, trade size, deadline, and path, then calls `POOL.flashLoanSimple(address(this), asset, amount, abi.encode(params), 0)`.
3. Aave V3 Pool transfers `amount` and invokes `executeOperation(asset, amount, premium, initiator, params)`.
4. Contract verifies `msg.sender == address(POOL)` and `initiator == address(this)`.
5. Contract executes Leg A then Leg B atomically.
6. Contract checks `finalBalance >= amount + premium + minProfit` (reverts otherwise).
7. Contract calls `IERC20(asset).forceApprove(address(POOL), amount + premium)` and returns `true`.
8. Pool pulls `amount + premium` atomically or reverts the entire transaction.

Default flash-loan premium modeled in `riskEngine.mjs` is `5` bps (`0.05%`), matching Aave V3's deployed `FLASHLOAN_PREMIUM_TOTAL`.
