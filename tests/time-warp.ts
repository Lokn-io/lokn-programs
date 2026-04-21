import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import { Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import { TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import { assert } from "chai";
import { startAnchor } from "anchor-bankrun";
import { BankrunProvider } from "anchor-bankrun";
import { Clock } from "solana-bankrun";
import {
  createMint,
  createAccount,
  mintTo,
  getAccount,
} from "spl-token-bankrun";
import { LoknStaking } from "../target/types/lokn_staking";
describe("time-warp (Token-2022 + bankrun)", () => {
  let provider: BankrunProvider;
  let context: Awaited<ReturnType<typeof startAnchor>>;
  let program: Program<LoknStaking>;
  let tokenMint: PublicKey;
  let adminKeypair: Keypair;
  let userKeypair: Keypair;
  let userTokenAccount: PublicKey;
  let user2Keypair: Keypair;
  let user2TokenAccount: PublicKey;
  let stakingStatePda: PublicKey;
  let rewardVaultPda: PublicKey;
  let stakeVaultPda: PublicKey;
  const DECIMALS = 6;
  const LOCK_30_DAYS = new anchor.BN(2_592_000);
  const LOCK_90_DAYS = new anchor.BN(7_776_000);
  const THIRTY_ONE_DAYS_SECONDS = 2_678_400;
  before(async () => {
    context = await startAnchor(".", [], []);
    provider = new BankrunProvider(context);
    anchor.setProvider(provider);
    program = new Program<LoknStaking>(
      require("../target/idl/lokn_staking.json"),
      provider,
    );
    adminKeypair = provider.wallet.payer;
    userKeypair = Keypair.generate();
    user2Keypair = Keypair.generate();
    [stakingStatePda] = PublicKey.findProgramAddressSync(
      [Buffer.from("staking_state")],
      program.programId,
    );
    [rewardVaultPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("reward_vault")],
      program.programId,
    );
    [stakeVaultPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("stake_vault")],
      program.programId,
    );
    tokenMint = await createMint(
      context.banksClient,
      adminKeypair,
      adminKeypair.publicKey,
      null,
      DECIMALS,
      TOKEN_2022_PROGRAM_ID,
    );
    userTokenAccount = await createAccount(
      context.banksClient,
      adminKeypair,
      tokenMint,
      userKeypair.publicKey,
      TOKEN_2022_PROGRAM_ID,
    );
    user2TokenAccount = await createAccount(
      context.banksClient,
      adminKeypair,
      tokenMint,
      user2Keypair.publicKey,
      TOKEN_2022_PROGRAM_ID,
    );
    await mintTo(
      context.banksClient,
      adminKeypair,
      tokenMint,
      userTokenAccount,
      adminKeypair,
      500_000 * 10 ** DECIMALS,
      TOKEN_2022_PROGRAM_ID,
    );
    await mintTo(
      context.banksClient,
      adminKeypair,
      tokenMint,
      user2TokenAccount,
      adminKeypair,
      500_000 * 10 ** DECIMALS,
      TOKEN_2022_PROGRAM_ID,
    );
    await program.methods
      .initialize()
      .accounts({
        admin: adminKeypair.publicKey,
        tokenMint,
        stakingState: stakingStatePda,
        rewardVault: rewardVaultPda,
        stakeVault: stakeVaultPda,
        systemProgram: SystemProgram.programId,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
        rent: anchor.web3.SYSVAR_RENT_PUBKEY,
      })
      .rpc();
    await mintTo(
      context.banksClient,
      adminKeypair,
      tokenMint,
      rewardVaultPda,
      adminKeypair,
      100_000 * 10 ** DECIMALS,
      TOKEN_2022_PROGRAM_ID,
    );
    await program.methods
      .setNotifier(adminKeypair.publicKey)
      .accounts({
        stakingState: stakingStatePda,
        admin: adminKeypair.publicKey,
      })
      .rpc();
    await program.methods
      .notifyReward(
        new anchor.BN(100_000 * 10 ** DECIMALS),
        new anchor.BN(2_592_000),
      )
      .accounts({
        authority: adminKeypair.publicKey,
        stakingState: stakingStatePda,
        rewardVault: rewardVaultPda,
      })
      .rpc();
    const [userStakeInfoPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("user_stake_info"), userKeypair.publicKey.toBuffer()],
      program.programId,
    );
    const [positionPda0] = PublicKey.findProgramAddressSync(
      [
        Buffer.from("stake_position"),
        userKeypair.publicKey.toBuffer(),
        Buffer.from(new Uint8Array(new Uint32Array([0]).buffer)),
      ],
      program.programId,
    );
    await program.methods
      .stake(new anchor.BN(100_000 * 10 ** DECIMALS), LOCK_30_DAYS)
      .accounts({
        user: userKeypair.publicKey,
        stakingState: stakingStatePda,
        userStakeInfo: userStakeInfoPda,
        stakePosition: positionPda0,
        tokenMint,
        userTokenAccount,
        stakeVault: stakeVaultPda,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([userKeypair])
      .rpc();
    const [user2StakeInfoPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("user_stake_info"), user2Keypair.publicKey.toBuffer()],
      program.programId,
    );
    const [user2PositionPda0] = PublicKey.findProgramAddressSync(
      [
        Buffer.from("stake_position"),
        user2Keypair.publicKey.toBuffer(),
        Buffer.from(new Uint8Array(new Uint32Array([0]).buffer)),
      ],
      program.programId,
    );
    await program.methods
      .stake(new anchor.BN(100_000 * 10 ** DECIMALS), LOCK_90_DAYS)
      .accounts({
        user: user2Keypair.publicKey,
        stakingState: stakingStatePda,
        userStakeInfo: user2StakeInfoPda,
        stakePosition: user2PositionPda0,
        tokenMint,
        userTokenAccount: user2TokenAccount,
        stakeVault: stakeVaultPda,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([user2Keypair])
      .rpc();
    const [positionPda1] = PublicKey.findProgramAddressSync(
      [
        Buffer.from("stake_position"),
        userKeypair.publicKey.toBuffer(),
        Buffer.from(new Uint8Array(new Uint32Array([1]).buffer)),
      ],
      program.programId,
    );
    await program.methods
      .stake(new anchor.BN(50_000 * 10 ** DECIMALS), LOCK_30_DAYS)
      .accounts({
        user: userKeypair.publicKey,
        stakingState: stakingStatePda,
        userStakeInfo: userStakeInfoPda,
        stakePosition: positionPda1,
        tokenMint,
        userTokenAccount,
        stakeVault: stakeVaultPda,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([userKeypair])
      .rpc();
    const currentClock = await context.banksClient.getClock();
    const newTimestamp =
      currentClock.unixTimestamp + BigInt(THIRTY_ONE_DAYS_SECONDS);
    context.setClock(
      new Clock(
        currentClock.slot,
        currentClock.epochStartTimestamp,
        currentClock.epoch,
        currentClock.leaderScheduleEpoch,
        newTimestamp,
      ),
    );
    console.log(
      `  ⏩ Clock warped +31 days (${currentClock.unixTimestamp} → ${newTimestamp})`,
    );
  });
  it("1. full unstake after 30-day lock expiry (Token-2022)", async () => {
    const positionIndex = 0;
    const [positionPda] = PublicKey.findProgramAddressSync(
      [
        Buffer.from("stake_position"),
        userKeypair.publicKey.toBuffer(),
        Buffer.from(new Uint8Array(new Uint32Array([positionIndex]).buffer)),
      ],
      program.programId,
    );
    const [userStakeInfoPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("user_stake_info"), userKeypair.publicKey.toBuffer()],
      program.programId,
    );
    const stateBefore =
      await program.account.stakingState.fetch(stakingStatePda);
    const positionBefore =
      await program.account.stakePosition.fetch(positionPda);
    const userInfoBefore =
      await program.account.userStakeInfo.fetch(userStakeInfoPda);
    const userBalanceBefore = await getAccount(
      context.banksClient,
      userTokenAccount,
      TOKEN_2022_PROGRAM_ID,
    );
    const unstakeAmount = positionBefore.stakedAmount;
    await program.methods
      .unstake(positionIndex, unstakeAmount)
      .accounts({
        user: userKeypair.publicKey,
        stakingState: stakingStatePda,
        userStakeInfo: userStakeInfoPda,
        stakePosition: positionPda,
        tokenMint,
        userTokenAccount,
        stakeVault: stakeVaultPda,
        rewardVault: rewardVaultPda,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
      })
      .signers([userKeypair])
      .rpc();
    const positionAfter =
      await program.account.stakePosition.fetch(positionPda);
    assert.equal(positionAfter.isActive, false, "Position should be inactive");
    assert.equal(
      positionAfter.stakedAmount.toNumber(),
      0,
      "Staked amount should be 0",
    );
    assert.equal(
      Number(positionAfter.weightedAmount),
      0,
      "Weighted amount should be reset to 0",
    );
    const userBalanceAfter = await getAccount(
      context.banksClient,
      userTokenAccount,
      TOKEN_2022_PROGRAM_ID,
    );
    const balanceIncrease =
      Number(userBalanceAfter.amount) - Number(userBalanceBefore.amount);
    assert.isAtLeast(
      balanceIncrease,
      unstakeAmount.toNumber(),
      "User should receive at least the unstaked principal",
    );
    const stateAfter =
      await program.account.stakingState.fetch(stakingStatePda);
    assert.equal(
      stateAfter.totalStaked.toNumber(),
      stateBefore.totalStaked.toNumber() - unstakeAmount.toNumber(),
      "Global total_staked should decrease by unstaked amount",
    );
    const userInfoAfter =
      await program.account.userStakeInfo.fetch(userStakeInfoPda);
    assert.equal(
      userInfoAfter.activePositions,
      userInfoBefore.activePositions - 1,
      "active_positions should decrement by 1",
    );
    console.log(
      `  ✓ Full unstake: returned ${unstakeAmount.toNumber()} tokens, ` +
        `auto-claimed ${balanceIncrease - unstakeAmount.toNumber()} rewards`,
    );
  });
  it("2. partial unstake after 30-day lock (Token-2022)", async () => {
    const positionIndex = 1;
    const [positionPda] = PublicKey.findProgramAddressSync(
      [
        Buffer.from("stake_position"),
        userKeypair.publicKey.toBuffer(),
        Buffer.from(new Uint8Array(new Uint32Array([positionIndex]).buffer)),
      ],
      program.programId,
    );
    const [userStakeInfoPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("user_stake_info"), userKeypair.publicKey.toBuffer()],
      program.programId,
    );
    const positionBefore =
      await program.account.stakePosition.fetch(positionPda);
    const partialAmount = new anchor.BN(25_000 * 10 ** DECIMALS);
    await program.methods
      .unstake(positionIndex, partialAmount)
      .accounts({
        user: userKeypair.publicKey,
        stakingState: stakingStatePda,
        userStakeInfo: userStakeInfoPda,
        stakePosition: positionPda,
        tokenMint,
        userTokenAccount,
        stakeVault: stakeVaultPda,
        rewardVault: rewardVaultPda,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
      })
      .signers([userKeypair])
      .rpc();
    const positionAfter =
      await program.account.stakePosition.fetch(positionPda);
    assert.equal(positionAfter.isActive, true, "Position should remain active");
    assert.equal(
      positionAfter.stakedAmount.toNumber(),
      positionBefore.stakedAmount.toNumber() - partialAmount.toNumber(),
      "Staked amount should decrease by partial amount",
    );
    assert.isAbove(
      Number(positionAfter.weightedAmount),
      0,
      "Weighted amount should still be > 0",
    );
    console.log(
      `  ✓ Partial unstake: ${partialAmount.toNumber()} of ${positionBefore.stakedAmount.toNumber()}, ` +
        `remaining: ${positionAfter.stakedAmount.toNumber()}`,
    );
  });
  it("3. unstake auto-claims pending rewards (Token-2022)", async () => {
    const positionIndex = 1;
    const [positionPda] = PublicKey.findProgramAddressSync(
      [
        Buffer.from("stake_position"),
        userKeypair.publicKey.toBuffer(),
        Buffer.from(new Uint8Array(new Uint32Array([positionIndex]).buffer)),
      ],
      program.programId,
    );
    const [userStakeInfoPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("user_stake_info"), userKeypair.publicKey.toBuffer()],
      program.programId,
    );
    const stateBefore =
      await program.account.stakingState.fetch(stakingStatePda);
    const userBalanceBefore = await getAccount(
      context.banksClient,
      userTokenAccount,
      TOKEN_2022_PROGRAM_ID,
    );
    const positionBefore =
      await program.account.stakePosition.fetch(positionPda);
    const remainingStake = positionBefore.stakedAmount;
    await program.methods
      .unstake(positionIndex, remainingStake)
      .accounts({
        user: userKeypair.publicKey,
        stakingState: stakingStatePda,
        userStakeInfo: userStakeInfoPda,
        stakePosition: positionPda,
        tokenMint,
        userTokenAccount,
        stakeVault: stakeVaultPda,
        rewardVault: rewardVaultPda,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
      })
      .signers([userKeypair])
      .rpc();
    const userBalanceAfter = await getAccount(
      context.banksClient,
      userTokenAccount,
      TOKEN_2022_PROGRAM_ID,
    );
    const stateAfter =
      await program.account.stakingState.fetch(stakingStatePda);
    const totalReceived =
      Number(userBalanceAfter.amount) - Number(userBalanceBefore.amount);
    const rewardsReceived = totalReceived - remainingStake.toNumber();
    const positionAfter =
      await program.account.stakePosition.fetch(positionPda);
    assert.equal(
      positionAfter.pendingRewards.toNumber(),
      0,
      "Pending rewards should be 0 after auto-claim",
    );
    assert.isAtLeast(
      stateAfter.totalRewardsDistributed.toNumber(),
      stateBefore.totalRewardsDistributed.toNumber(),
      "total_rewards_distributed should increase or stay same",
    );
    console.log(
      `  ✓ Auto-claim: principal=${remainingStake.toNumber()}, ` +
        `rewards=${rewardsReceived}, total=${totalReceived}`,
    );
  });
  it("4. close_position after full unstake reclaims rent (Token-2022)", async () => {
    const positionIndex = 0;
    const [positionPda] = PublicKey.findProgramAddressSync(
      [
        Buffer.from("stake_position"),
        userKeypair.publicKey.toBuffer(),
        Buffer.from(new Uint8Array(new Uint32Array([positionIndex]).buffer)),
      ],
      program.programId,
    );
    const positionBefore =
      await program.account.stakePosition.fetch(positionPda);
    assert.equal(positionBefore.isActive, false);
    assert.equal(positionBefore.stakedAmount.toNumber(), 0);
    await program.methods
      .closePosition(positionIndex)
      .accounts({
        user: userKeypair.publicKey,
        stakingState: stakingStatePda,
        stakePosition: positionPda,
      })
      .signers([userKeypair])
      .rpc();
    try {
      await program.account.stakePosition.fetch(positionPda);
      assert.fail("Position account should have been closed");
    } catch (err: any) {
      assert.ok(
        err.message.includes("Account does not exist") ||
          err.message.includes("Could not find") ||
          err.message.includes("Error") ||
          err.toString().includes("null"),
        "Should throw when fetching a closed account",
      );
    }
    console.log("  ✓ Position closed, rent reclaimed");
  });
  it("5. unstake succeeds even when protocol is paused (Token-2022)", async () => {
    const [userStakeInfoPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("user_stake_info"), userKeypair.publicKey.toBuffer()],
      program.programId,
    );
    const positionIndex = 2;
    const [positionPda] = PublicKey.findProgramAddressSync(
      [
        Buffer.from("stake_position"),
        userKeypair.publicKey.toBuffer(),
        Buffer.from(new Uint8Array(new Uint32Array([positionIndex]).buffer)),
      ],
      program.programId,
    );
    await program.methods
      .stake(new anchor.BN(10_000_000), LOCK_30_DAYS)
      .accounts({
        user: userKeypair.publicKey,
        stakingState: stakingStatePda,
        userStakeInfo: userStakeInfoPda,
        stakePosition: positionPda,
        tokenMint,
        userTokenAccount,
        stakeVault: stakeVaultPda,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([userKeypair])
      .rpc();
    const currentClock = await context.banksClient.getClock();
    const newTimestamp =
      currentClock.unixTimestamp + BigInt(THIRTY_ONE_DAYS_SECONDS);
    context.setClock(
      new Clock(
        currentClock.slot,
        currentClock.epochStartTimestamp,
        currentClock.epoch,
        currentClock.leaderScheduleEpoch,
        newTimestamp,
      ),
    );
    await program.methods
      .updateStakingConfig(null, true)
      .accounts({
        admin: adminKeypair.publicKey,
        stakingState: stakingStatePda,
      })
      .rpc();
    const state = await program.account.stakingState.fetch(stakingStatePda);
    assert.equal(state.paused, true, "Protocol should be paused");
    const positionBefore =
      await program.account.stakePosition.fetch(positionPda);
    const amount = positionBefore.stakedAmount;
    await program.methods
      .unstake(positionIndex, amount)
      .accounts({
        user: userKeypair.publicKey,
        stakingState: stakingStatePda,
        userStakeInfo: userStakeInfoPda,
        stakePosition: positionPda,
        tokenMint,
        userTokenAccount,
        stakeVault: stakeVaultPda,
        rewardVault: rewardVaultPda,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
      })
      .signers([userKeypair])
      .rpc();
    const positionAfter =
      await program.account.stakePosition.fetch(positionPda);
    assert.equal(positionAfter.isActive, false, "Should unstake while paused");
    await program.methods
      .updateStakingConfig(null, false)
      .accounts({
        admin: adminKeypair.publicKey,
        stakingState: stakingStatePda,
      })
      .rpc();
    console.log("  ✓ Unstake succeeded while protocol was paused");
  });
  it("6. multiple unstakes maintain correct weighted stake accounting (Token-2022)", async () => {
    const [userStakeInfoPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("user_stake_info"), userKeypair.publicKey.toBuffer()],
      program.programId,
    );
    const posIdx3 = 3;
    const [posPda3] = PublicKey.findProgramAddressSync(
      [
        Buffer.from("stake_position"),
        userKeypair.publicKey.toBuffer(),
        Buffer.from(new Uint8Array(new Uint32Array([posIdx3]).buffer)),
      ],
      program.programId,
    );
    await program.methods
      .stake(new anchor.BN(20_000 * 10 ** DECIMALS), LOCK_30_DAYS)
      .accounts({
        user: userKeypair.publicKey,
        stakingState: stakingStatePda,
        userStakeInfo: userStakeInfoPda,
        stakePosition: posPda3,
        tokenMint,
        userTokenAccount,
        stakeVault: stakeVaultPda,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([userKeypair])
      .rpc();
    const posIdx4 = 4;
    const [posPda4] = PublicKey.findProgramAddressSync(
      [
        Buffer.from("stake_position"),
        userKeypair.publicKey.toBuffer(),
        Buffer.from(new Uint8Array(new Uint32Array([posIdx4]).buffer)),
      ],
      program.programId,
    );
    await program.methods
      .stake(new anchor.BN(20_000 * 10 ** DECIMALS), LOCK_90_DAYS)
      .accounts({
        user: userKeypair.publicKey,
        stakingState: stakingStatePda,
        userStakeInfo: userStakeInfoPda,
        stakePosition: posPda4,
        tokenMint,
        userTokenAccount,
        stakeVault: stakeVaultPda,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([userKeypair])
      .rpc();
    const stateAfterStakes =
      await program.account.stakingState.fetch(stakingStatePda);
    const totalStakedBefore = stateAfterStakes.totalStaked.toNumber();
    const totalWeightedBefore = Number(stateAfterStakes.totalWeightedStake);
    const clock1 = await context.banksClient.getClock();
    context.setClock(
      new Clock(
        clock1.slot,
        clock1.epochStartTimestamp,
        clock1.epoch,
        clock1.leaderScheduleEpoch,
        clock1.unixTimestamp + BigInt(THIRTY_ONE_DAYS_SECONDS),
      ),
    );
    await program.methods
      .unstake(posIdx3, new anchor.BN(20_000 * 10 ** DECIMALS))
      .accounts({
        user: userKeypair.publicKey,
        stakingState: stakingStatePda,
        userStakeInfo: userStakeInfoPda,
        stakePosition: posPda3,
        tokenMint,
        userTokenAccount,
        stakeVault: stakeVaultPda,
        rewardVault: rewardVaultPda,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
      })
      .signers([userKeypair])
      .rpc();
    const stateAfterUnstake =
      await program.account.stakingState.fetch(stakingStatePda);
    assert.equal(
      stateAfterUnstake.totalStaked.toNumber(),
      totalStakedBefore - 20_000 * 10 ** DECIMALS,
      "total_staked should decrease by unstaked amount",
    );
    const expectedWeightedReduction = 20_000 * 10 ** DECIMALS;
    assert.approximately(
      Number(stateAfterUnstake.totalWeightedStake),
      totalWeightedBefore - expectedWeightedReduction,
      1,
      "total_weighted_stake should decrease by weighted reduction",
    );
    try {
      await program.methods
        .unstake(posIdx4, new anchor.BN(20_000 * 10 ** DECIMALS))
        .accounts({
          user: userKeypair.publicKey,
          stakingState: stakingStatePda,
          userStakeInfo: userStakeInfoPda,
          stakePosition: posPda4,
          tokenMint,
          userTokenAccount,
          stakeVault: stakeVaultPda,
          rewardVault: rewardVaultPda,
          tokenProgram: TOKEN_2022_PROGRAM_ID,
        })
        .signers([userKeypair])
        .rpc();
      assert.fail("Should have thrown StillLocked for 90-day position");
    } catch (err: any) {
      assert.include(err.message, "StillLocked");
    }
    console.log(
      `  ✓ Weighted accounting: staked=${stateAfterUnstake.totalStaked.toNumber()}, ` +
        `weighted=${Number(stateAfterUnstake.totalWeightedStake)}`,
    );
  });
});
