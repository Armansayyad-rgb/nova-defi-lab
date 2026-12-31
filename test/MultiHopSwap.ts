import '@nomicfoundation/hardhat-toolbox';
import { expect } from 'chai';
import { ethers } from 'hardhat';
import type { MockERC20, MultiHopSwap } from '../typechain-types';

describe('MultiHopSwap (upgraded OZ custody contract)', function () {
  async function deploy() {
    const [owner, user] = await ethers.getSigners();
    const Factory = await ethers.getContractFactory('MultiHopSwap');
    const contract = (await Factory.deploy()) as unknown as MultiHopSwap;
    await contract.waitForDeployment();
    return { contract, owner, user };
  }

  it('records deposits and exposes balance', async function () {
    const { contract, user } = await deploy();
    await expect(user.sendTransaction({ to: await contract.getAddress(), value: ethers.parseEther('0.25') }))
      .to.emit(contract, 'Deposit')
      .withArgs(user.address, ethers.parseEther('0.25'));
    expect(await contract.getBalance()).to.equal(ethers.parseEther('0.25'));
  });

  it('allows only owner to withdraw and blocks when paused', async function () {
    const { contract, owner, user } = await deploy();
    await user.sendTransaction({ to: await contract.getAddress(), value: ethers.parseEther('0.1') });

    await expect(contract.connect(user).withdraw()).to.be.revertedWithCustomError(contract, 'OwnableUnauthorizedAccount');

    await contract.connect(owner).pause();
    await expect(contract.connect(owner).withdraw()).to.be.revertedWithCustomError(contract, 'EnforcedPause');

    await contract.connect(owner).unpause();
    await expect(contract.connect(owner).withdraw())
      .to.emit(contract, 'Withdrawal')
      .withArgs(owner.address, ethers.parseEther('0.1'));
    expect(await contract.getBalance()).to.equal(0n);
  });

  it('rejects withdrawal when empty', async function () {
    const { contract } = await deploy();
    await expect(contract.withdraw()).to.be.revertedWithCustomError(contract, 'NoBalance');
  });

  it('supports ERC20 rescue by owner only', async function () {
    const { contract, owner, user } = await deploy();
    const ERC20 = await ethers.getContractFactory('MockERC20');
    const token = (await ERC20.deploy('Mock Token', 'MTK', 18)) as unknown as MockERC20;
    await token.mint(await contract.getAddress(), ethers.parseEther('5'));

    await expect(
      contract.connect(user).rescueERC20(await token.getAddress(), user.address, ethers.parseEther('1'))
    ).to.be.revertedWithCustomError(contract, 'OwnableUnauthorizedAccount');

    await contract.connect(owner).rescueERC20(await token.getAddress(), owner.address, ethers.parseEther('5'));
    expect(await token.balanceOf(owner.address)).to.equal(ethers.parseEther('5'));
  });
});
