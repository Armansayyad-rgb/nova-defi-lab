import '@nomicfoundation/hardhat-toolbox';
import { expect } from 'chai';
import { ethers } from 'hardhat';
import type {
  ArbitrageExecutor,
  MockAaveV3Pool,
  MockAaveV3PoolAddressesProvider,
  MockERC20,
  MockUniswapV2Router,
  MockUniswapV3Router
} from '../typechain-types';

describe('ArbitrageExecutor (Multi-DEX + Aave V3 Flash Loan)', function () {
  async function deployFixture() {
    const [owner, attacker] = await ethers.getSigners();

    const ERC20 = await ethers.getContractFactory('MockERC20');
    const weth = (await ERC20.deploy('Wrapped Ether', 'WETH', 18)) as unknown as MockERC20;
    const usdc = (await ERC20.deploy('USD Coin', 'USDC', 6)) as unknown as MockERC20;

    const V2Router = await ethers.getContractFactory('MockUniswapV2Router');
    const v2A = (await V2Router.deploy(30)) as unknown as MockUniswapV2Router;
    const v2B = (await V2Router.deploy(30)) as unknown as MockUniswapV2Router;

    const V3Router = await ethers.getContractFactory('MockUniswapV3Router');
    const v3 = (await V3Router.deploy()) as unknown as MockUniswapV3Router;

    const Pool = await ethers.getContractFactory('MockAaveV3Pool');
    const pool = (await Pool.deploy()) as unknown as MockAaveV3Pool;

    const Provider = await ethers.getContractFactory('MockAaveV3PoolAddressesProvider');
    const provider = (await Provider.deploy(await pool.getAddress())) as unknown as MockAaveV3PoolAddressesProvider;

    const Arb = await ethers.getContractFactory('ArbitrageExecutor');
    const arb = (await Arb.deploy(await provider.getAddress(), ethers.parseEther('50'))) as unknown as ArbitrageExecutor;

    const wethAddr = await weth.getAddress();
    const usdcAddr = await usdc.getAddress();

    // Fund DEX liquidity
    await weth.mint(await v2A.getAddress(), ethers.parseEther('1000'));
    await usdc.mint(await v2A.getAddress(), ethers.parseUnits('3000000', 6));
    await v2A.setReserves(wethAddr, usdcAddr, ethers.parseEther('1000'), ethers.parseUnits('3000000', 6));

    // Price discrepancy on v2B (WETH cheaper in USDC terms -> buying WETH back yields profit)
    await weth.mint(await v2B.getAddress(), ethers.parseEther('1000'));
    await usdc.mint(await v2B.getAddress(), ethers.parseUnits('2500000', 6));
    await v2B.setReserves(wethAddr, usdcAddr, ethers.parseEther('1000'), ethers.parseUnits('2500000', 6));

    // Fund V3 router & Aave pool
    await weth.mint(await v3.getAddress(), ethers.parseEther('500'));
    await usdc.mint(await v3.getAddress(), ethers.parseUnits('1500000', 6));
    await weth.mint(await pool.getAddress(), ethers.parseEther('500'));

    // Allowlist routers & tokens
    await arb.setRouterAllowlist(await v2A.getAddress(), true);
    await arb.setRouterAllowlist(await v2B.getAddress(), true);
    await arb.setRouterAllowlist(await v3.getAddress(), true);
    await arb.setTokenAllowlist(wethAddr, true);
    await arb.setTokenAllowlist(usdcAddr, true);

    const deadline = Math.floor(Date.now() / 1000) + 600;
    return { owner, attacker, weth, usdc, v2A, v2B, v3, pool, arb, wethAddr, usdcAddr, deadline };
  }

  it('executes profitable Aave V3 flash-loan arbitrage atomically and repays premium', async function () {
    const { weth, v2A, v2B, arb, wethAddr, usdcAddr, deadline } = await deployFixture();
    const borrowAmount = ethers.parseEther('1');

    const params = {
      firstLeg: { dexType: 1, router: await v2A.getAddress(), tokenIn: wethAddr, tokenOut: usdcAddr, v3Fee: 0, minAmountOut: 1n },
      secondLeg: { dexType: 1, router: await v2B.getAddress(), tokenIn: usdcAddr, tokenOut: wethAddr, v3Fee: 0, minAmountOut: 1n },
      minProfit: ethers.parseEther('0.01'),
      deadline
    };

    await expect(arb.executeFlashLoanArbitrage(wethAddr, borrowAmount, params)).to.emit(arb, 'FlashLoanArbitrageExecuted');
    expect(await weth.balanceOf(await arb.getAddress())).to.be.gt(ethers.parseEther('0.01'));
  });

  it('reverts atomically on unprofitable trade (InsufficientProfit)', async function () {
    const { v2A, arb, wethAddr, usdcAddr, deadline } = await deployFixture();
    const borrowAmount = ethers.parseEther('1');
    const params = {
      firstLeg: { dexType: 1, router: await v2A.getAddress(), tokenIn: wethAddr, tokenOut: usdcAddr, v3Fee: 0, minAmountOut: 1n },
      secondLeg: { dexType: 1, router: await v2A.getAddress(), tokenIn: usdcAddr, tokenOut: wethAddr, v3Fee: 0, minAmountOut: 1n },
      minProfit: 1n,
      deadline
    };

    await expect(arb.executeFlashLoanArbitrage(wethAddr, borrowAmount, params)).to.be.revertedWithCustomError(arb, 'InsufficientProfit');
  });

  it('blocks unauthorized flash-loan callback and unauthorized caller', async function () {
    const { attacker, v2A, v2B, arb, wethAddr, usdcAddr, deadline } = await deployFixture();
    const params = {
      firstLeg: { dexType: 1, router: await v2A.getAddress(), tokenIn: wethAddr, tokenOut: usdcAddr, v3Fee: 0, minAmountOut: 1n },
      secondLeg: { dexType: 1, router: await v2B.getAddress(), tokenIn: usdcAddr, tokenOut: wethAddr, v3Fee: 0, minAmountOut: 1n },
      minProfit: 0n,
      deadline
    };

    await expect(arb.connect(attacker).executeOperation(wethAddr, 1000n, 1n, await arb.getAddress(), '0x')).to.be.revertedWithCustomError(
      arb,
      'UnauthorizedCallback'
    );
    await expect(arb.connect(attacker).executeFlashLoanArbitrage(wethAddr, ethers.parseEther('1'), params)).to.be.revertedWithCustomError(
      arb,
      'OwnableUnauthorizedAccount'
    );
  });

  it('rejects un-allowlisted routers, expired deadlines, and paused state', async function () {
    const { owner, attacker, v2A, v2B, arb, wethAddr, usdcAddr, deadline } = await deployFixture();
    const badRouterParams = {
      firstLeg: { dexType: 1, router: attacker.address, tokenIn: wethAddr, tokenOut: usdcAddr, v3Fee: 0, minAmountOut: 1n },
      secondLeg: { dexType: 1, router: await v2B.getAddress(), tokenIn: usdcAddr, tokenOut: wethAddr, v3Fee: 0, minAmountOut: 1n },
      minProfit: 0n,
      deadline
    };
    await expect(arb.executeFlashLoanArbitrage(wethAddr, ethers.parseEther('1'), badRouterParams)).to.be.revertedWithCustomError(
      arb,
      'RouterNotAllowlisted'
    );

    const expiredParams = {
      firstLeg: { dexType: 1, router: await v2A.getAddress(), tokenIn: wethAddr, tokenOut: usdcAddr, v3Fee: 0, minAmountOut: 1n },
      secondLeg: { dexType: 1, router: await v2B.getAddress(), tokenIn: usdcAddr, tokenOut: wethAddr, v3Fee: 0, minAmountOut: 1n },
      minProfit: 0n,
      deadline: 1
    };
    await expect(arb.executeFlashLoanArbitrage(wethAddr, ethers.parseEther('1'), expiredParams)).to.be.revertedWithCustomError(
      arb,
      'DeadlineExpired'
    );

    await arb.connect(owner).pause();
    await expect(arb.executeFlashLoanArbitrage(wethAddr, ethers.parseEther('1'), { ...expiredParams, deadline })).to.be.revertedWithCustomError(
      arb,
      'EnforcedPause'
    );
  });

  it('prevents pre-existing token balance from subsidizing an unprofitable flash loan', async function () {
    const { weth, v2A, arb, wethAddr, usdcAddr, deadline } = await deployFixture();
    // Seed contract with pre-existing profit
    await weth.mint(await arb.getAddress(), ethers.parseEther('1'));
    const unprofitableParams = {
      firstLeg: { dexType: 1, router: await v2A.getAddress(), tokenIn: wethAddr, tokenOut: usdcAddr, v3Fee: 0, minAmountOut: 1n },
      secondLeg: { dexType: 1, router: await v2A.getAddress(), tokenIn: usdcAddr, tokenOut: wethAddr, v3Fee: 0, minAmountOut: 1n },
      minProfit: 1n,
      deadline
    };
    await expect(
      arb.executeFlashLoanArbitrage(wethAddr, ethers.parseEther('1'), unprofitableParams)
    ).to.be.revertedWithCustomError(arb, 'InsufficientProfit');
    expect(await weth.balanceOf(await arb.getAddress())).to.equal(ethers.parseEther('1'));
  });
});
