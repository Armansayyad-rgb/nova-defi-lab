// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {
    IUniswapV2Router02,
    ISwapRouter02,
    IAaveV3PoolAddressesProvider,
    IAaveV3Pool,
    IFlashLoanSimpleReceiver
} from "./interfaces/IDexInterfaces.sol";

/// @title ArbitrageExecutor
/// @notice Atomic two-leg multi-DEX arbitrage executor with optional Aave V3 flash-loan funding.
/// @dev Strictly enforces owner-only initiation, callback authentication, router/token allowlists,
///      deadline checks, slippage guards, true delta-profit validation (never counts pre-existing
///      contract balance as trade profit), emergency pause, and owner rescue.
///      NOT independently audited for production Mainnet real-money use.
contract ArbitrageExecutor is Ownable2Step, Pausable, ReentrancyGuard, IFlashLoanSimpleReceiver {
    using SafeERC20 for IERC20;

    uint8 public constant DEX_V2 = 1;
    uint8 public constant DEX_V3 = 2;

    IAaveV3PoolAddressesProvider public immutable override ADDRESSES_PROVIDER;
    IAaveV3Pool public immutable override POOL;

    mapping(address => bool) public allowlistedRouters;
    mapping(address => bool) public allowlistedTokens;

    uint256 public maxTradeSize;

    struct SwapLeg {
        uint8 dexType;
        address router;
        address tokenIn;
        address tokenOut;
        uint24 v3Fee;
        uint256 minAmountOut;
    }

    struct ArbitrageParams {
        SwapLeg firstLeg;
        SwapLeg secondLeg;
        uint256 minProfit;
        uint256 deadline;
    }

    event RouterUpdated(address indexed router, bool allowed);
    event TokenUpdated(address indexed token, bool allowed);
    event MaxTradeSizeUpdated(uint256 newMaxTradeSize);
    event ArbitrageExecuted(
        address indexed token,
        uint256 amountIn,
        uint256 amountOut,
        uint256 profit,
        address firstRouter,
        address secondRouter
    );
    event FlashLoanArbitrageExecuted(
        address indexed asset,
        uint256 borrowedAmount,
        uint256 premium,
        uint256 netProfit,
        address firstRouter,
        address secondRouter
    );
    event EmergencyWithdrawal(address indexed token, address indexed recipient, uint256 amount);

    error InvalidAddress();
    error InvalidAmount();
    error InvalidDexType(uint8 dexType);
    error InvalidPath();
    error RouterNotAllowlisted(address router);
    error TokenNotAllowlisted(address token);
    error TradeSizeExceeded(uint256 amount, uint256 maxAllowed);
    error DeadlineExpired(uint256 deadline, uint256 timestamp);
    error UnauthorizedCallback();
    error UnauthorizedInitiator();
    error InsufficientProfit(uint256 actualOutput, uint256 requiredOutput);
    error TransferFailed();

    constructor(address addressesProvider_, uint256 maxTradeSize_) Ownable(msg.sender) {
        if (addressesProvider_ == address(0)) revert InvalidAddress();
        ADDRESSES_PROVIDER = IAaveV3PoolAddressesProvider(addressesProvider_);
        address poolAddr = ADDRESSES_PROVIDER.getPool();
        if (poolAddr == address(0)) revert InvalidAddress();
        POOL = IAaveV3Pool(poolAddr);
        maxTradeSize = maxTradeSize_;
    }

    receive() external payable {}

    function setRouterAllowlist(address router, bool allowed) external onlyOwner {
        if (router == address(0)) revert InvalidAddress();
        allowlistedRouters[router] = allowed;
        emit RouterUpdated(router, allowed);
    }

    function setTokenAllowlist(address token, bool allowed) external onlyOwner {
        if (token == address(0)) revert InvalidAddress();
        allowlistedTokens[token] = allowed;
        emit TokenUpdated(token, allowed);
    }

    function setMaxTradeSize(uint256 newMaxTradeSize) external onlyOwner {
        maxTradeSize = newMaxTradeSize;
        emit MaxTradeSizeUpdated(newMaxTradeSize);
    }

    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    /// @notice Execute an atomic 2-leg arbitrage using tokens supplied by this contract or owner.
    function executeArbitrage(uint256 amountIn, ArbitrageParams calldata params)
        external
        onlyOwner
        whenNotPaused
        nonReentrant
        returns (uint256 profit)
    {
        _validateParams(amountIn, params);
        address baseToken = params.firstLeg.tokenIn;

        uint256 balanceBefore = IERC20(baseToken).balanceOf(address(this));
        if (balanceBefore < amountIn) {
            uint256 shortfall = amountIn - balanceBefore;
            IERC20(baseToken).safeTransferFrom(msg.sender, address(this), shortfall);
            balanceBefore = IERC20(baseToken).balanceOf(address(this));
        }

        uint256 intermediateOut = _executeLeg(params.firstLeg, amountIn, params.deadline);
        _executeLeg(params.secondLeg, intermediateOut, params.deadline);

        uint256 balanceAfter = IERC20(baseToken).balanceOf(address(this));
        uint256 requiredBalance = balanceBefore + params.minProfit;
        if (balanceAfter < requiredBalance) revert InsufficientProfit(balanceAfter, requiredBalance);

        profit = balanceAfter - balanceBefore;
        uint256 effectiveOut = amountIn + profit;
        emit ArbitrageExecuted(
            baseToken,
            amountIn,
            effectiveOut,
            profit,
            params.firstLeg.router,
            params.secondLeg.router
        );
    }

    /// @notice Request an Aave V3 flashLoanSimple to fund an atomic 2-leg arbitrage.
    function executeFlashLoanArbitrage(address asset, uint256 amount, ArbitrageParams calldata params)
        external
        onlyOwner
        whenNotPaused
        nonReentrant
    {
        if (asset != params.firstLeg.tokenIn) revert InvalidPath();
        _validateParams(amount, params);

        bytes memory encoded = abi.encode(params);
        POOL.flashLoanSimple(address(this), asset, amount, encoded, 0);
    }

    /// @notice Aave V3 flashLoanSimple callback.
    /// @dev Enforces true delta profit: pre-existing token balance cannot subsidize an unprofitable loan.
    function executeOperation(
        address asset,
        uint256 amount,
        uint256 premium,
        address initiator,
        bytes calldata params
    ) external override whenNotPaused returns (bool) {
        if (msg.sender != address(POOL)) revert UnauthorizedCallback();
        if (initiator != address(this)) revert UnauthorizedInitiator();
        if (amount == 0) revert InvalidAmount();

        ArbitrageParams memory arb = abi.decode(params, (ArbitrageParams));
        if (asset != arb.firstLeg.tokenIn) revert InvalidPath();
        if (block.timestamp > arb.deadline) revert DeadlineExpired(arb.deadline, block.timestamp);

        // Snapshot pre-loan balance (Pool already transferred `amount` prior to callback)
        uint256 preExistingBalance = IERC20(asset).balanceOf(address(this));
        preExistingBalance = preExistingBalance >= amount ? preExistingBalance - amount : 0;

        _executeLeg(arb.secondLeg, _executeLeg(arb.firstLeg, amount, arb.deadline), arb.deadline);

        uint256 totalDebt = amount + premium;
        uint256 finalBalance = IERC20(asset).balanceOf(address(this));
        if (finalBalance < preExistingBalance + totalDebt + arb.minProfit) {
            revert InsufficientProfit(finalBalance, preExistingBalance + totalDebt + arb.minProfit);
        }

        // Approve Aave V3 Pool to pull totalDebt (forceApprove handles USDT-style zero-first tokens)
        IERC20(asset).forceApprove(address(POOL), totalDebt);

        uint256 netProfit = finalBalance - preExistingBalance - totalDebt;
        emit FlashLoanArbitrageExecuted(
            asset,
            amount,
            premium,
            netProfit,
            arb.firstLeg.router,
            arb.secondLeg.router
        );
        return true;
    }

    function withdrawToken(address token, address recipient, uint256 amount) external onlyOwner nonReentrant {
        if (token == address(0) || recipient == address(0)) revert InvalidAddress();
        if (amount == 0) revert InvalidAmount();
        IERC20(token).safeTransfer(recipient, amount);
        emit EmergencyWithdrawal(token, recipient, amount);
    }

    function withdrawETH(address recipient) external onlyOwner nonReentrant {
        if (recipient == address(0)) revert InvalidAddress();
        uint256 bal = address(this).balance;
        if (bal == 0) revert InvalidAmount();
        (bool ok, ) = payable(recipient).call{value: bal}("");
        if (!ok) revert TransferFailed();
        emit EmergencyWithdrawal(address(0), recipient, bal);
    }

    function _validateParams(uint256 amount, ArbitrageParams calldata params) internal view {
        if (amount == 0) revert InvalidAmount();
        if (maxTradeSize > 0 && amount > maxTradeSize) revert TradeSizeExceeded(amount, maxTradeSize);
        if (block.timestamp > params.deadline) revert DeadlineExpired(params.deadline, block.timestamp);

        if (!allowlistedRouters[params.firstLeg.router]) revert RouterNotAllowlisted(params.firstLeg.router);
        if (!allowlistedRouters[params.secondLeg.router]) revert RouterNotAllowlisted(params.secondLeg.router);

        if (!allowlistedTokens[params.firstLeg.tokenIn]) revert TokenNotAllowlisted(params.firstLeg.tokenIn);
        if (!allowlistedTokens[params.firstLeg.tokenOut]) revert TokenNotAllowlisted(params.firstLeg.tokenOut);
        if (!allowlistedTokens[params.secondLeg.tokenIn]) revert TokenNotAllowlisted(params.secondLeg.tokenIn);
        if (!allowlistedTokens[params.secondLeg.tokenOut]) revert TokenNotAllowlisted(params.secondLeg.tokenOut);

        if (params.firstLeg.tokenOut != params.secondLeg.tokenIn) revert InvalidPath();
        if (params.firstLeg.tokenIn != params.secondLeg.tokenOut) revert InvalidPath();
    }

    function _executeLeg(SwapLeg memory leg, uint256 amountIn, uint256 deadline) internal returns (uint256 amountOut) {
        if (amountIn == 0) revert InvalidAmount();
        IERC20(leg.tokenIn).forceApprove(leg.router, amountIn);

        if (leg.dexType == DEX_V2) {
            address[] memory path = new address[](2);
            path[0] = leg.tokenIn;
            path[1] = leg.tokenOut;
            uint256[] memory amounts = IUniswapV2Router02(leg.router).swapExactTokensForTokens(
                amountIn,
                leg.minAmountOut,
                path,
                address(this),
                deadline
            );
            amountOut = amounts[amounts.length - 1];
        } else if (leg.dexType == DEX_V3) {
            amountOut = ISwapRouter02(leg.router).exactInputSingle(
                ISwapRouter02.ExactInputSingleParams({
                    tokenIn: leg.tokenIn,
                    tokenOut: leg.tokenOut,
                    fee: leg.v3Fee,
                    recipient: address(this),
                    amountIn: amountIn,
                    amountOutMinimum: leg.minAmountOut,
                    sqrtPriceLimitX96: 0
                })
            );
        } else {
            revert InvalidDexType(leg.dexType);
        }

        // Reset residual approval
        IERC20(leg.tokenIn).forceApprove(leg.router, 0);
    }
}
