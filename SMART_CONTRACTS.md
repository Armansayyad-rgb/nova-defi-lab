# Smart Contracts

## `contracts/MultiHopSwap.sol`
Upgraded from the original v3.0 custody demo while preserving full backward compatibility (`owner()`, `getBalance()`, `withdraw()`, `receive()`, `Deposit`, `Withdrawal`). Now inherits OpenZeppelin `Ownable2Step`, `Pausable`, `ReentrancyGuard`, and includes `rescueERC20` using `SafeERC20`.

## `contracts/ArbitrageExecutor.sol`
Atomic 2-leg multi-DEX arbitrage executor implementing `IFlashLoanSimpleReceiver`:
- Constructor takes `(address addressesProvider_, uint256 maxTradeSize_)` and resolves `POOL = IAaveV3Pool(ADDRESSES_PROVIDER.getPool())`.
- Enforces `allowlistedRouters`, `allowlistedTokens`, `maxTradeSize`, `deadline`, and `minProfit`.
- Supports `DEX_V2` (`swapExactTokensForTokens`) and `DEX_V3` (`ISwapRouter02.exactInputSingle` without `deadline` field).
- Strictly authenticates `executeOperation`: `msg.sender == address(POOL)` and `initiator == address(this)`.
- Uses `forceApprove` and resets residual router allowances to `0`.
- Reverts atomically with `InsufficientProfit` if `finalBalance < amount + premium + minProfit`.
- Includes `pause()`/`unpause()`, `withdrawToken()`, and `withdrawETH()`.

## `contracts/mocks/`
Deterministic test fixtures for offline Hardhat testing: `MockERC20`, `MockUniswapV2Router`, `MockUniswapV3Router`, `MockAaveV3Pool`, and `MockAaveV3PoolAddressesProvider`.
