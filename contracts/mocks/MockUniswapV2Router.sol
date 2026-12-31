// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @title MockUniswapV2Router — Deterministic constant-product AMM router for local Hardhat testing
contract MockUniswapV2Router {
    using SafeERC20 for IERC20;

    uint256 public immutable feeBps; // e.g., 30 = 0.30%
    mapping(address => mapping(address => uint256)) public reserves;

    error InsufficientLiquidity();
    error InsufficientOutputAmount(uint256 out, uint256 minOut);
    error InvalidPath();
    error Expired();

    constructor(uint256 feeBps_) {
        feeBps = feeBps_;
    }

    function setReserves(address tokenA, address tokenB, uint256 reserveA, uint256 reserveB) external {
        reserves[tokenA][tokenB] = reserveA;
        reserves[tokenB][tokenA] = reserveB;
    }

    function factory() external view returns (address) {
        return address(this);
    }

    function getPair(address tokenA, address tokenB) external view returns (address) {
        if (reserves[tokenA][tokenB] > 0 && reserves[tokenB][tokenA] > 0) return address(this);
        return address(0);
    }

    function getAmountsOut(uint256 amountIn, address[] calldata path) external view returns (uint256[] memory amounts) {
        if (path.length != 2) revert InvalidPath();
        amounts = new uint256[](2);
        amounts[0] = amountIn;
        amounts[1] = _quote(path[0], path[1], amountIn);
    }

    function swapExactTokensForTokens(
        uint256 amountIn,
        uint256 amountOutMin,
        address[] calldata path,
        address to,
        uint256 deadline
    ) external returns (uint256[] memory amounts) {
        if (block.timestamp > deadline) revert Expired();
        if (path.length != 2) revert InvalidPath();

        address tokenIn = path[0];
        address tokenOut = path[1];
        uint256 amountOut = _quote(tokenIn, tokenOut, amountIn);
        if (amountOut < amountOutMin) revert InsufficientOutputAmount(amountOut, amountOutMin);

        reserves[tokenIn][tokenOut] += amountIn;
        reserves[tokenOut][tokenIn] -= amountOut;

        IERC20(tokenIn).safeTransferFrom(msg.sender, address(this), amountIn);
        IERC20(tokenOut).safeTransfer(to, amountOut);

        amounts = new uint256[](2);
        amounts[0] = amountIn;
        amounts[1] = amountOut;
    }

    function _quote(address tokenIn, address tokenOut, uint256 amountIn) internal view returns (uint256) {
        uint256 reserveIn = reserves[tokenIn][tokenOut];
        uint256 reserveOut = reserves[tokenOut][tokenIn];
        if (reserveIn == 0 || reserveOut == 0 || amountIn == 0) revert InsufficientLiquidity();

        uint256 amountInWithFee = amountIn * (10000 - feeBps);
        uint256 numerator = amountInWithFee * reserveOut;
        uint256 denominator = (reserveIn * 10000) + amountInWithFee;
        return numerator / denominator;
    }
}
