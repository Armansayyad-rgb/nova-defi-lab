import { ethers } from 'hardhat';

async function main() {
  const [deployer] = await ethers.getSigners();
  const network = await ethers.provider.getNetwork();
  console.log(`Deploying on chain ${network.chainId} with account: ${deployer.address}`);

  // 1. Deploy upgraded MultiHopSwap (educational custody contract with OZ modules)
  const SwapFactory = await ethers.getContractFactory('MultiHopSwap');
  const multiHopSwap = await SwapFactory.deploy();
  await multiHopSwap.waitForDeployment();
  const multiHopAddr = await multiHopSwap.getAddress();
  console.log('MultiHopSwap deployed:', multiHopAddr);

  // 2. Deploy ArbitrageExecutor
  // On local Hardhat (31337), deploy mock Aave V3 Pool + Provider if no external provider is set
  let providerAddress = process.env.AAVE_POOL_ADDRESSES_PROVIDER || '';
  if (!providerAddress && network.chainId === 31337n) {
    const MockPool = await ethers.getContractFactory('MockAaveV3Pool');
    const pool = await MockPool.deploy();
    await pool.waitForDeployment();

    const MockProvider = await ethers.getContractFactory('MockAaveV3PoolAddressesProvider');
    const provider = await MockProvider.deploy(await pool.getAddress());
    await provider.waitForDeployment();
    providerAddress = await provider.getAddress();
    console.log('MockAaveV3Pool deployed:', await pool.getAddress());
    console.log('MockAaveV3PoolAddressesProvider deployed:', providerAddress);
  } else if (!providerAddress && network.chainId === 11155111n) {
    // Official verified Aave V3 Sepolia PoolAddressesProvider
    providerAddress = '0x012bAC54348C0E635dCAc9D5FB99f06F24136C9A';
  }

  if (providerAddress) {
    const maxTradeSize = ethers.parseEther(process.env.MAX_TRADE_SIZE_ETH || '100');
    const ArbFactory = await ethers.getContractFactory('ArbitrageExecutor');
    const arb = await ArbFactory.deploy(providerAddress, maxTradeSize);
    await arb.waitForDeployment();
    console.log('ArbitrageExecutor deployed:', await arb.getAddress());
  } else {
    console.log('Skipping ArbitrageExecutor deployment: set AAVE_POOL_ADDRESSES_PROVIDER for this chain.');
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
