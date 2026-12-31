import { Contract, JsonRpcProvider, formatUnits, isAddress, parseUnits } from 'ethers';
import { NETWORKS, SUPPORTED_V3_FEES } from '../config/networks.mjs';

export const V2_ROUTER_ABI = [
  'function factory() view returns (address)',
  'function getAmountsOut(uint256 amountIn, address[] calldata path) view returns (uint256[] memory amounts)'
];
export const V2_FACTORY_ABI = [
  'function getPair(address tokenA, address tokenB) view returns (address pair)'
];
export const V2_PAIR_ABI = [
  'function token0() view returns (address)',
  'function token1() view returns (address)',
  'function getReserves() view returns (uint112 reserve0, uint112 reserve1, uint32 blockTimestampLast)'
];
export const V3_FACTORY_ABI = [
  'function getPool(address tokenA, address tokenB, uint24 fee) view returns (address pool)'
];
export const V3_POOL_ABI = [
  'function liquidity() view returns (uint128)',
  'function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked)'
];
// Official 5-field QuoterV2 struct (includes sqrtPriceLimitX96)
export const V3_QUOTER_V2_ABI = [
  'function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,uint24 fee,uint160 sqrtPriceLimitX96) params) returns (uint256 amountOut,uint160 sqrtPriceX96After,uint32 initializedTicksCrossed,uint256 gasEstimate)'
];
export const ERC20_META_ABI = [
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)'
];

export async function withRetry(fn, { timeoutMs = 8000, maxRetries = 2 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const timer = new Promise((_, reject) => setTimeout(() => reject(new Error(`RPC timeout after ${timeoutMs}ms`)), timeoutMs));
      return await Promise.race([fn(), timer]);
    } catch (err) {
      lastErr = err;
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
      }
    }
  }
  throw lastErr;
}

export class DexEngine {
  constructor(env, logger) {
    this.env = env;
    this.logger = logger;
    this.providers = new Map();
  }

  getProvider(chainId, rpcUrlOverride) {
    const url = rpcUrlOverride || this.env.rpcUrls[Number(chainId)];
    if (!url) {
      throw new Error(`No RPC URL configured for chain ${chainId}. Set it in .env (e.g. SEPOLIA_RPC_URL or MAINNET_RPC_URL).`);
    }
    const key = `${chainId}:${url}`;
    if (!this.providers.has(key)) {
      this.providers.set(key, new JsonRpcProvider(url, Number(chainId)));
    }
    return this.providers.get(key);
  }

  async getGasPriceWei(chainId, rpcUrlOverride, gasPriceGweiOverride) {
    if (gasPriceGweiOverride && Number(gasPriceGweiOverride) > 0) {
      return parseUnits(String(gasPriceGweiOverride), 'gwei');
    }
    try {
      const provider = this.getProvider(chainId, rpcUrlOverride);
      const feeData = await withRetry(() => provider.getFeeData(), {
        timeoutMs: this.env.rpcTimeoutMs,
        maxRetries: 1
      });
      return feeData.gasPrice ?? parseUnits('10', 'gwei');
    } catch {
      return parseUnits('10', 'gwei');
    }
  }

  async quoteSingleLeg({
    chainId,
    rpcUrl,
    dexType,
    routerOrQuoter,
    v3Factory,
    tokenIn,
    tokenOut,
    amountInRaw,
    feeTier = 3000,
    feeBps = 30
  }) {
    if (!isAddress(routerOrQuoter) || !isAddress(tokenIn) || !isAddress(tokenOut)) {
      throw new Error('Invalid router/quoter or token address.');
    }
    const provider = this.getProvider(chainId, rpcUrl);

    if (dexType === 'v2' || dexType === 'sushi_v2') {
      const router = new Contract(routerOrQuoter, V2_ROUTER_ABI, provider);
      const amounts = await withRetry(() => router.getAmountsOut(amountInRaw, [tokenIn, tokenOut]), {
        timeoutMs: this.env.rpcTimeoutMs,
        maxRetries: this.env.rpcMaxRetries
      });
      const amountOutRaw = BigInt(amounts[amounts.length - 1]);

      let liquidityRaw = 0n;
      let priceImpactBps = Number(feeBps);
      let poolAddress = null;
      try {
        const factoryAddr = await withRetry(() => router.factory(), { timeoutMs: this.env.rpcTimeoutMs, maxRetries: 1 });
        if (isAddress(factoryAddr) && factoryAddr !== '0x0000000000000000000000000000000000000000') {
          const factory = new Contract(factoryAddr, V2_FACTORY_ABI, provider);
          const pairAddr = await factory.getPair(tokenIn, tokenOut);
          if (isAddress(pairAddr) && pairAddr !== '0x0000000000000000000000000000000000000000') {
            poolAddress = pairAddr;
            const pair = new Contract(pairAddr, V2_PAIR_ABI, provider);
            const [t0, res] = await Promise.all([pair.token0(), pair.getReserves()]);
            const reserveIn = t0.toLowerCase() === tokenIn.toLowerCase() ? BigInt(res[0]) : BigInt(res[1]);
            liquidityRaw = reserveIn;
            if (reserveIn > 0n) {
              const impact = Number((amountInRaw * 10000n) / (reserveIn + amountInRaw));
              priceImpactBps = Math.max(Number(feeBps), impact);
            }
          }
        }
      } catch {
        // Optional reserve check
      }

      return {
        dexType,
        routerOrQuoter,
        poolAddress,
        amountOutRaw,
        gasEstimate: 150000,
        liquidityRaw,
        priceImpactBps,
        feeBps: Number(feeBps)
      };
    }

    if (dexType === 'v3') {
      if (!SUPPORTED_V3_FEES.includes(Number(feeTier))) {
        throw new Error(`Unsupported Uniswap V3 fee tier: ${feeTier}.`);
      }
      const quoter = new Contract(routerOrQuoter, V3_QUOTER_V2_ABI, provider);
      const res = await withRetry(
        () =>
          quoter.quoteExactInputSingle.staticCall({
            tokenIn,
            tokenOut,
            amountIn: amountInRaw,
            fee: Number(feeTier),
            sqrtPriceLimitX96: 0n
          }),
        { timeoutMs: this.env.rpcTimeoutMs, maxRetries: this.env.rpcMaxRetries }
      );
      const amountOutRaw = BigInt(res.amountOut ?? res[0]);
      const sqrtPriceAfter = BigInt(res.sqrtPriceX96After ?? res[1] ?? 0n);
      const gasEstimate = Number(res.gasEstimate ?? res[3] ?? 180000);

      // On-chain V3 pool liquidity & slot0 price impact inspection
      let liquidityRaw = 0n;
      let poolAddress = null;
      let priceImpactBps = Math.round(Number(feeTier) / 100);
      const factoryAddr = v3Factory || NETWORKS[Number(chainId)]?.protocols?.uniswapV3?.factory || null;
      if (factoryAddr && isAddress(factoryAddr)) {
        try {
          const factory = new Contract(factoryAddr, V3_FACTORY_ABI, provider);
          const addr = await withRetry(() => factory.getPool(tokenIn, tokenOut, Number(feeTier)), {
            timeoutMs: this.env.rpcTimeoutMs,
            maxRetries: 1
          });
          if (isAddress(addr) && addr !== '0x0000000000000000000000000000000000000000') {
            poolAddress = addr;
            const pool = new Contract(addr, V3_POOL_ABI, provider);
            const [liq, slot0] = await Promise.all([pool.liquidity(), pool.slot0()]);
            liquidityRaw = BigInt(liq);
            const sqrtBefore = BigInt(slot0.sqrtPriceX96 ?? slot0[0] ?? 0n);
            if (sqrtBefore > 0n && sqrtPriceAfter > 0n) {
              // Price ratio ≈ (sqrtAfter / sqrtBefore)^2
              const diffBps = Number(
                ((sqrtAfter > sqrtBefore ? sqrtAfter - sqrtBefore : sqrtBefore - sqrtAfter) * 20000n) / sqrtBefore
              );
              priceImpactBps = Math.max(Math.round(Number(feeTier) / 100), diffBps);
            }
          }
        } catch {
          // Optional pool inspection
        }
      }

      return {
        dexType,
        routerOrQuoter,
        poolAddress,
        amountOutRaw,
        gasEstimate,
        liquidityRaw,
        priceImpactBps,
        feeBps: Math.round(Number(feeTier) / 100)
      };
    }

    throw new Error(`Unsupported DEX type: ${dexType}`);
  }

  async quoteRoundTrip(params) {
    const {
      chainId,
      rpcUrl,
      tokenIn,
      tokenOut,
      tokenInDecimals = 18,
      tokenOutDecimals = 18,
      amountIn,
      legA,
      legB
    } = params;

    const amountInRaw = parseUnits(String(amountIn), Number(tokenInDecimals));
    if (amountInRaw <= 0n) throw new Error('Input amount must be greater than zero.');

    const first = await this.quoteSingleLeg({
      chainId,
      rpcUrl,
      dexType: legA.dexType,
      routerOrQuoter: legA.address,
      v3Factory: legA.factory,
      tokenIn,
      tokenOut,
      amountInRaw,
      feeTier: legA.feeTier,
      feeBps: legA.feeBps ?? 30
    });

    const second = await this.quoteSingleLeg({
      chainId,
      rpcUrl,
      dexType: legB.dexType,
      routerOrQuoter: legB.address,
      v3Factory: legB.factory,
      tokenIn: tokenOut,
      tokenOut: tokenIn,
      amountInRaw: first.amountOutRaw,
      feeTier: legB.feeTier,
      feeBps: legB.feeBps ?? 30
    });

    const grossDeltaRaw = second.amountOutRaw - amountInRaw;
    const grossSpreadBps = Number((grossDeltaRaw * 10000n) / amountInRaw);

    return {
      source: 'on-chain',
      chainId: Number(chainId),
      quotedAt: Date.now(),
      tokenIn,
      tokenOut,
      tokenInDecimals: Number(tokenInDecimals),
      tokenOutDecimals: Number(tokenOutDecimals),
      amountIn: String(amountIn),
      amountInRaw: amountInRaw.toString(),
      intermediateAmountOut: formatUnits(first.amountOutRaw, Number(tokenOutDecimals)),
      intermediateAmountOutRaw: first.amountOutRaw.toString(),
      finalAmountOut: formatUnits(second.amountOutRaw, Number(tokenInDecimals)),
      finalAmountOutRaw: second.amountOutRaw.toString(),
      grossDelta: formatUnits(grossDeltaRaw, Number(tokenInDecimals)),
      grossDeltaRaw: grossDeltaRaw.toString(),
      grossSpreadBps,
      estimatedGasUnits: first.gasEstimate + second.gasEstimate + 80000,
      liquidityRaw: (first.liquidityRaw < second.liquidityRaw || second.liquidityRaw === 0n ? first.liquidityRaw : second.liquidityRaw).toString(),
      priceImpactBps: Math.max(first.priceImpactBps, second.priceImpactBps),
      poolA: first.poolAddress,
      poolB: second.poolAddress,
      legA: { ...legA, feeBps: first.feeBps, poolAddress: first.poolAddress },
      legB: { ...legB, feeBps: second.feeBps, poolAddress: second.poolAddress }
    };
  }

  /**
   * Quotes an arbitrary N-leg route (e.g., 3-leg triangular arbitrage A -> B -> C -> A).
   */
  async quoteMultiHop({ chainId, rpcUrl, amountIn, startDecimals = 18, legs = [] }) {
    if (!Array.isArray(legs) || legs.length < 2 || legs.length > 5) {
      throw new Error('Multi-hop route requires between 2 and 5 legs.');
    }
    const startRaw = parseUnits(String(amountIn), Number(startDecimals));
    if (startRaw <= 0n) throw new Error('Input amount must be greater than zero.');

    let currentAmount = startRaw;
    let totalGas = 80000;
    let maxImpact = 0;
    let minLiquidity = null;
    const hopResults = [];

    for (let i = 0; i < legs.length; i++) {
      const leg = legs[i];
      const q = await this.quoteSingleLeg({
        chainId,
        rpcUrl,
        dexType: leg.dexType,
        routerOrQuoter: leg.address,
        v3Factory: leg.factory,
        tokenIn: leg.tokenIn,
        tokenOut: leg.tokenOut,
        amountInRaw: currentAmount,
        feeTier: leg.feeTier ?? 3000,
        feeBps: leg.feeBps ?? 30
      });
      currentAmount = q.amountOutRaw;
      totalGas += q.gasEstimate;
      maxImpact = Math.max(maxImpact, q.priceImpactBps);
      if (q.liquidityRaw > 0n) {
        minLiquidity = minLiquidity === null || q.liquidityRaw < minLiquidity ? q.liquidityRaw : minLiquidity;
      }
      hopResults.push({
        hop: i + 1,
        dexType: q.dexType,
        tokenIn: leg.tokenIn,
        tokenOut: leg.tokenOut,
        amountOutRaw: q.amountOutRaw.toString(),
        poolAddress: q.poolAddress,
        priceImpactBps: q.priceImpactBps,
        liquidityRaw: q.liquidityRaw.toString()
      });
    }

    const isCycle = legs[0].tokenIn.toLowerCase() === legs[legs.length - 1].tokenOut.toLowerCase();
    const grossDeltaRaw = isCycle ? currentAmount - startRaw : 0n;
    const grossSpreadBps = isCycle ? Number((grossDeltaRaw * 10000n) / startRaw) : 0;

    return {
      source: 'on-chain',
      chainId: Number(chainId),
      quotedAt: Date.now(),
      isCycle,
      amountIn: String(amountIn),
      amountInRaw: startRaw.toString(),
      finalAmountOutRaw: currentAmount.toString(),
      finalAmountOut: isCycle ? formatUnits(currentAmount, Number(startDecimals)) : null,
      grossDeltaRaw: grossDeltaRaw.toString(),
      grossDelta: isCycle ? formatUnits(grossDeltaRaw, Number(startDecimals)) : null,
      grossSpreadBps,
      estimatedGasUnits: totalGas,
      priceImpactBps: maxImpact,
      liquidityRaw: (minLiquidity ?? 0n).toString(),
      hops: hopResults
    };
  }
}
