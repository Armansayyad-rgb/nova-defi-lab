export const WRITE_ALLOWED_CHAINS = new Set([31337, 11155111]);
export const READ_ALLOWED_CHAINS = new Set([1, 31337, 11155111]);

export const CHAIN_METADATA: Record<number, { name: string; rpcUrl?: string; currency: string; explorer?: string }> = {
  31337: { name: 'Hardhat Localhost', rpcUrl: 'http://127.0.0.1:8545', currency: 'ETH' },
  11155111: { name: 'Sepolia Testnet', currency: 'ETH', explorer: 'https://sepolia.etherscan.io' },
  1: { name: 'Ethereum Mainnet · read only', currency: 'ETH', explorer: 'https://etherscan.io' }
};

export const VERIFIED_QUOTER_V2_ABI = [
  'function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,uint24 fee,uint160 sqrtPriceLimitX96) params) returns (uint256 amountOut,uint160 sqrtPriceX96After,uint32 initializedTicksCrossed,uint256 gasEstimate)'
];

export const VERIFIED_V2_ROUTER_ABI = [
  'function getAmountsOut(uint256 amountIn, address[] calldata path) view returns (uint256[] memory amounts)',
  'function factory() view returns (address)'
];

export function shortAddress(s: string) {
  return s && s.length > 10 ? `${s.slice(0, 6)}…${s.slice(-4)}` : s || 'Not connected';
}

export function networkLabel(chainId: number | null) {
  if (chainId === null) return 'Not connected';
  return CHAIN_METADATA[chainId]?.name || `Unsupported (${chainId})`;
}

export async function requestSwitchNetwork(ethereum: any, targetChainId: number) {
  const hexId = `0x${targetChainId.toString(16)}`;
  try {
    await ethereum.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: hexId }]
    });
  } catch (err: any) {
    if (err?.code === 4902 && targetChainId === 31337) {
      await ethereum.request({
        method: 'wallet_addEthereumChain',
        params: [
          {
            chainId: hexId,
            chainName: 'Hardhat Localhost',
            nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
            rpcUrls: ['http://127.0.0.1:8545']
          }
        ]
      });
    } else {
      throw err;
    }
  }
}
