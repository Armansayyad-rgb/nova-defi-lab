// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IQuoterV2, ISwapRouter02} from "../interfaces/IDexInterfaces.sol";

/// @title MockUniswapV3Router — Test-only QuoterV2 + SwapRouter02 fixture using fixed-rate BPS pricing
contract MockUniswapV3Router is IQuoterV2, ISwapRouter02 {
    using SafeERC20 for IERC20;

    // tokenIn => tokenOut => fee => rateScaled (1e18 = 1:1)
    mapping(address => mapping(address => mapping(uint24 => uint256))) public rateX18;
    mapping(address => mapping(address => mapping(uint24 => uint8))) public decInMap;
    mapping(address => mapping(address => mapping(uint24 => uint8))) public decOutMap;

    error PoolNotConfigured();
    error InsufficientOutputAmount(uint256 out, uint256 minOut);

    function setPoolRate(
        address tokenIn,
        address tokenOut,
        uint24 fee,
        uint256 rateScaled18,
        uint8 decIn,
        uint8 decOut
    ) external {
        rateX18[tokenIn][tokenOut][fee] = rateScaled18;
        decInMap[tokenIn][tokenOut][fee] = decIn;
        decOutMap[tokenIn][tokenOut][fee] = decOut;
    }

    function quoteExactInputSingle(QuoteExactInputSingleParams memory params)
        external
        view
        override
        returns (
            uint256 amountOut,
            uint160 sqrtPriceX96After,
            uint32 initializedTicksCrossed,
            uint256 gasEstimate
        )
    {
        amountOut = _computeOut(params.tokenIn, params.tokenOut, params.fee, params.amountIn);
        return (amountOut, 0, 1, 130000);
    }

    function exactInputSingle(ExactInputSingleParams calldata params)
        external
        payable
        override
        returns (uint256 amountOut)
    {
        amountOut = _computeOut(params.tokenIn, params.tokenOut, params.fee, params.amountIn);
        if (amountOut < params.amountOutMinimum) revert InsufficientOutputAmount(amountOut, params.amountOutMinimum);

        IERC20(params.tokenIn).safeTransferFrom(msg.sender, address(this), params.amountIn);
        IERC20(params.tokenOut).safeTransfer(params.recipient, amountOut);
    }

    function _computeOut(address tokenIn, address tokenOut, uint24 fee, uint256 amountIn)
        internal
        view
        returns (uint256)
    {
        uint256 r = rateX18[tokenIn][tokenOut][fee];
        if (r == 0) revert PoolNotConfigured();

        uint8 decIn = decInMap[tokenIn][tokenOut][fee];
        uint8 decOut = decOutMap[tokenIn][tokenOut][fee];

        uint256 netIn = (amountIn * (1_000_000 - uint256(fee))) / 1_000_000;
        uint256 raw = (netIn * r) / 1e18;
        if (decOut > decIn) return raw * (10 ** (decOut - decIn));
        if (decIn > decOut) return raw / (10 ** (decIn - decOut));
        return raw;
    }
}
