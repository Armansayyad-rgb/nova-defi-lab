// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IAaveV3Pool, IAaveV3PoolAddressesProvider, IFlashLoanSimpleReceiver} from "../interfaces/IDexInterfaces.sol";

/// @title MockAaveV3Pool — Test-only Aave V3 flashLoanSimple simulator with exact 5 bps premium enforcement
contract MockAaveV3Pool is IAaveV3Pool {
    using SafeERC20 for IERC20;

    uint128 public constant override FLASHLOAN_PREMIUM_TOTAL = 5; // 0.05%

    error CallbackFailed();
    error InsufficientLiquidity();

    function flashLoanSimple(
        address receiverAddress,
        address asset,
        uint256 amount,
        bytes calldata params,
        uint16 /* referralCode */
    ) external override {
        uint256 available = IERC20(asset).balanceOf(address(this));
        if (available < amount) revert InsufficientLiquidity();

        uint256 premium = (amount * FLASHLOAN_PREMIUM_TOTAL) / 10000;
        IERC20(asset).safeTransfer(receiverAddress, amount);

        bool ok = IFlashLoanSimpleReceiver(receiverAddress).executeOperation(
            asset,
            amount,
            premium,
            msg.sender,
            params
        );
        if (!ok) revert CallbackFailed();

        IERC20(asset).safeTransferFrom(receiverAddress, address(this), amount + premium);
    }
}

/// @title MockAaveV3PoolAddressesProvider — Test-only provider returning the mock Pool address
contract MockAaveV3PoolAddressesProvider is IAaveV3PoolAddressesProvider {
    address private immutable _pool;

    constructor(address pool_) {
        _pool = pool_;
    }

    function getPool() external view override returns (address) {
        return _pool;
    }
}
