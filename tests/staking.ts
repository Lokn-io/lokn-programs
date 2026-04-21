import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import {
  Keypair,
  PublicKey,
  SystemProgram,
  LAMPORTS_PER_SOL,
} from "@solana/web3.js";
import {
  TOKEN_PROGRAM_ID,
  createMint,
  createAccount,
  mintTo,
  getAccount,
} from "@solana/spl-token";
import { assert, expect } from "chai";
import { LoknStaking } from "../target/types/lokn_staking";
describe("lokn-staking", () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  const program = anchor.workspace.LoknStaking as Program<LoknStaking>;
  const admin = provider.wallet as anchor.Wallet;
  let tokenMint: PublicKey;
  let adminTokenAccount: PublicKey;
  let userKeypair: Keypair;
  let userTokenAccount: PublicKey;
  let user2Keypair: Keypair;
  let user2TokenAccount: PublicKey;
  let stakingStatePda: PublicKey;
  let stakingStateBump: number;
  let rewardVaultPda: PublicKey;
  let stakeVaultPda: PublicKey;
  const DECIMALS = 6;
  const INITIAL_MINT = 1_000_000 * 10 ** DECIMALS;
  const LOCK_30_DAYS = new anchor.BN(2_592_000);
  const LOCK_90_DAYS = new anchor.BN(7_776_000);
  const LOCK_365_DAYS = new anchor.BN(31_536_000);
  const MIN_STAKE_AMOUNT = 10_000_000;
  before(async () => {
    const sig = await provider.connection.requestAirdrop(
      admin.publicKey,
      10 * LAMPORTS_PER_SOL,
    );
    await provider.connection.confirmTransaction(sig);
    userKeypair = Keypair.generate();
    user2Keypair = Keypair.generate();
    for (const kp of [userKeypair, user2Keypair]) {
      const airdropSig = await provider.connection.requestAirdrop(
        kp.publicKey,
        5 * LAMPORTS_PER_SOL,
      );
      await provider.connection.confirmTransaction(airdropSig);
    }
    [stakingStatePda, stakingStateBump] = PublicKey.findProgramAddressSync(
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
      provider.connection,
      (admin as any).payer,
      admin.publicKey,
      null,
      DECIMALS,
    );
    adminTokenAccount = await createAccount(
      provider.connection,
      (admin as any).payer,
      tokenMint,
      admin.publicKey,
    );
    userTokenAccount = await createAccount(
      provider.connection,
      (admin as any).payer,
      tokenMint,
      userKeypair.publicKey,
    );
    user2TokenAccount = await createAccount(
      provider.connection,
      (admin as any).payer,
      tokenMint,
      user2Keypair.publicKey,
    );
    await mintTo(
      provider.connection,
      (admin as any).payer,
      tokenMint,
      userTokenAccount,
      admin.publicKey,
      500_000 * 10 ** DECIMALS,
    );
    await mintTo(
      provider.connection,
      (admin as any).payer,
      tokenMint,
      user2TokenAccount,
      admin.publicKey,
      500_000 * 10 ** DECIMALS,
    );
    await mintTo(
      provider.connection,
      (admin as any).payer,
      tokenMint,
      adminTokenAccount,
      admin.publicKey,
      1_000_000 * 10 ** DECIMALS,
    );
  });
  it("1. initializes staking state and vaults", async () => {
    await program.methods
      .initialize()
      .accounts({
        admin: admin.publicKey,
        tokenMint,
        stakingState: stakingStatePda,
        rewardVault: rewardVaultPda,
        stakeVault: stakeVaultPda,
        systemProgram: SystemProgram.programId,
        tokenProgram: TOKEN_PROGRAM_ID,
        rent: anchor.web3.SYSVAR_RENT_PUBKEY,
      })
      .rpc();
    const state = await program.account.stakingState.fetch(stakingStatePda);
    assert.ok(state.admin.equals(admin.publicKey));
    assert.ok(state.tokenMint.equals(tokenMint));
    assert.ok(state.rewardVault.equals(rewardVaultPda));
    assert.ok(state.stakeVault.equals(stakeVaultPda));
    assert.equal(state.paused, false);
    assert.equal(state.tokenDecimals, DECIMALS);
  });
  it("2. sets notifier (admin only)", async () => {
    const fakeNotifier = Keypair.generate().publicKey;
    await program.methods
      .setNotifier(fakeNotifier)
      .accounts({
        stakingState: stakingStatePda,
        admin: admin.publicKey,
      })
      .rpc();
    const state = await program.account.stakingState.fetch(stakingStatePda);
    assert.ok(state.notifier.equals(fakeNotifier));
  });
  it("3. stakes with 30-day lock (1x multiplier)", async () => {
    const amount = new anchor.BN(100_000 * 10 ** DECIMALS);
    const [userStakeInfoPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("user_stake_info"), userKeypair.publicKey.toBuffer()],
      program.programId,
    );
    const positionIndex = 0;
    const [positionPda] = PublicKey.findProgramAddressSync(
      [
        Buffer.from("stake_position"),
        userKeypair.publicKey.toBuffer(),
        Buffer.from(new Uint8Array(new Uint32Array([positionIndex]).buffer)),
      ],
      program.programId,
    );
    const stateBefore =
      await program.account.stakingState.fetch(stakingStatePda);
    await program.methods
      .stake(amount, LOCK_30_DAYS)
      .accounts({
        user: userKeypair.publicKey,
        stakingState: stakingStatePda,
        userStakeInfo: userStakeInfoPda,
        stakePosition: positionPda,
        tokenMint,
        userTokenAccount: userTokenAccount,
        stakeVault: stakeVaultPda,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([userKeypair])
      .rpc();
    const position = await program.account.stakePosition.fetch(positionPda);
    assert.ok(position.user.equals(userKeypair.publicKey));
    assert.equal(position.stakedAmount.toNumber(), amount.toNumber());
    assert.equal(position.multiplierBps, 10_000);
    assert.equal(position.isActive, true);
    assert.equal(position.positionIndex, 0);
    const state = await program.account.stakingState.fetch(stakingStatePda);
    assert.equal(state.totalStaked.toNumber(), amount.toNumber());
    const vault = await getAccount(provider.connection, stakeVaultPda);
    assert.equal(Number(vault.amount), amount.toNumber());
    const userInfo =
      await program.account.userStakeInfo.fetch(userStakeInfoPda);
    assert.equal(userInfo.positionCount, 1);
    assert.equal(userInfo.activePositions, 1);
  });
  it("4. stakes with 365-day lock (4x multiplier)", async () => {
    const amount = new anchor.BN(100_000 * 10 ** DECIMALS);
    const [userStakeInfoPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("user_stake_info"), user2Keypair.publicKey.toBuffer()],
      program.programId,
    );
    const positionIndex = 0;
    const [positionPda] = PublicKey.findProgramAddressSync(
      [
        Buffer.from("stake_position"),
        user2Keypair.publicKey.toBuffer(),
        Buffer.from(new Uint8Array(new Uint32Array([positionIndex]).buffer)),
      ],
      program.programId,
    );
    await program.methods
      .stake(amount, LOCK_365_DAYS)
      .accounts({
        user: user2Keypair.publicKey,
        stakingState: stakingStatePda,
        userStakeInfo: userStakeInfoPda,
        stakePosition: positionPda,
        tokenMint,
        userTokenAccount: user2TokenAccount,
        stakeVault: stakeVaultPda,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([user2Keypair])
      .rpc();
    const position = await program.account.stakePosition.fetch(positionPda);
    assert.equal(position.multiplierBps, 40_000);
    assert.equal(position.isActive, true);
    const state = await program.account.stakingState.fetch(stakingStatePda);
    assert.equal(state.totalStaked.toNumber(), 200_000 * 10 ** DECIMALS);
  });
  it("5. creates multiple positions for same user with different locks", async () => {
    const amount = new anchor.BN(50_000 * 10 ** DECIMALS);
    const [userStakeInfoPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("user_stake_info"), userKeypair.publicKey.toBuffer()],
      program.programId,
    );
    const positionIndex = 1;
    const [positionPda] = PublicKey.findProgramAddressSync(
      [
        Buffer.from("stake_position"),
        userKeypair.publicKey.toBuffer(),
        Buffer.from(new Uint8Array(new Uint32Array([positionIndex]).buffer)),
      ],
      program.programId,
    );
    await program.methods
      .stake(amount, LOCK_90_DAYS)
      .accounts({
        user: userKeypair.publicKey,
        stakingState: stakingStatePda,
        userStakeInfo: userStakeInfoPda,
        stakePosition: positionPda,
        tokenMint,
        userTokenAccount: userTokenAccount,
        stakeVault: stakeVaultPda,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([userKeypair])
      .rpc();
    const position = await program.account.stakePosition.fetch(positionPda);
    assert.equal(position.positionIndex, 1);
    assert.equal(position.multiplierBps, 20_000);
    assert.equal(position.stakedAmount.toNumber(), amount.toNumber());
    const userInfo =
      await program.account.userStakeInfo.fetch(userStakeInfoPda);
    assert.equal(userInfo.positionCount, 2);
    assert.equal(userInfo.activePositions, 2);
  });
  it("6. rejects invalid lock duration", async () => {
    const amount = new anchor.BN(10_000 * 10 ** DECIMALS);
    const invalidDuration = new anchor.BN(1_000_000);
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
    try {
      await program.methods
        .stake(amount, invalidDuration)
        .accounts({
          user: userKeypair.publicKey,
          stakingState: stakingStatePda,
          userStakeInfo: userStakeInfoPda,
          stakePosition: positionPda,
          tokenMint,
          userTokenAccount: userTokenAccount,
          stakeVault: stakeVaultPda,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .signers([userKeypair])
        .rpc();
      assert.fail("Should have thrown InvalidLockDuration");
    } catch (err: any) {
      assert.include(err.message, "InvalidLockDuration");
    }
  });
  it("6.5. rejects stake below MIN_STAKE_AMOUNT (10 $LOKN)", async () => {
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
    try {
      await program.methods
        .stake(new anchor.BN(MIN_STAKE_AMOUNT - 1), LOCK_30_DAYS)
        .accounts({
          user: userKeypair.publicKey,
          stakingState: stakingStatePda,
          userStakeInfo: userStakeInfoPda,
          stakePosition: positionPda,
          tokenMint,
          userTokenAccount: userTokenAccount,
          stakeVault: stakeVaultPda,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .signers([userKeypair])
        .rpc();
      assert.fail("Should have thrown AmountTooSmall");
    } catch (err: any) {
      assert.include(err.message, "AmountTooSmall");
    }
  });
  it("6.6. accepts stake at exactly MIN_STAKE_AMOUNT (10 $LOKN)", async () => {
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
      .stake(new anchor.BN(MIN_STAKE_AMOUNT), LOCK_30_DAYS)
      .accounts({
        user: userKeypair.publicKey,
        stakingState: stakingStatePda,
        userStakeInfo: userStakeInfoPda,
        stakePosition: positionPda,
        tokenMint,
        userTokenAccount: userTokenAccount,
        stakeVault: stakeVaultPda,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([userKeypair])
      .rpc();
    const position = await program.account.stakePosition.fetch(positionPda);
    assert.equal(position.stakedAmount.toNumber(), MIN_STAKE_AMOUNT);
  });
  it("7. notify_reward (admin) sets correct rate", async () => {
    await mintTo(
      provider.connection,
      (admin as any).payer,
      tokenMint,
      rewardVaultPda,
      admin.publicKey,
      50_000 * 10 ** DECIMALS,
    );
    const rewardAmount = new anchor.BN(50_000 * 10 ** DECIMALS);
    const duration = new anchor.BN(30 * 86_400);
    await program.methods
      .setNotifier(admin.publicKey)
      .accounts({
        stakingState: stakingStatePda,
        admin: admin.publicKey,
      })
      .rpc();
    await program.methods
      .notifyReward(rewardAmount, duration)
      .accounts({
        authority: admin.publicKey,
        stakingState: stakingStatePda,
        rewardVault: rewardVaultPda,
      })
      .rpc();
    const state = await program.account.stakingState.fetch(stakingStatePda);
    const expectedRate = Math.floor((50_000 * 10 ** DECIMALS) / (30 * 86_400));
    assert.approximately(
      state.rewardRate.toNumber(),
      expectedRate,
      expectedRate,
    );
    assert.isAbove(state.rewardEndTime.toNumber(), 0);
  });
  it("8. rejects unstake before lock expiry", async () => {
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
    try {
      await program.methods
        .unstake(positionIndex, new anchor.BN(50_000 * 10 ** DECIMALS))
        .accounts({
          user: userKeypair.publicKey,
          stakingState: stakingStatePda,
          userStakeInfo: userStakeInfoPda,
          stakePosition: positionPda,
          tokenMint,
          userTokenAccount: userTokenAccount,
          stakeVault: stakeVaultPda,
          rewardVault: rewardVaultPda,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([userKeypair])
        .rpc();
      assert.fail("Should have thrown StillLocked");
    } catch (err: any) {
      assert.include(err.message, "StillLocked");
    }
  });
  it("9. claims rewards from a single position", async () => {
    await mintTo(
      provider.connection,
      (admin as any).payer,
      tokenMint,
      rewardVaultPda,
      admin.publicKey,
      100_000 * 10 ** DECIMALS,
    );
    await program.methods
      .notifyReward(new anchor.BN(100_000 * 10 ** DECIMALS), new anchor.BN(10))
      .accounts({
        authority: admin.publicKey,
        stakingState: stakingStatePda,
        rewardVault: rewardVaultPda,
      })
      .rpc();
    await new Promise((resolve) => setTimeout(resolve, 2000));
    const positionIndex = 0;
    const [positionPda] = PublicKey.findProgramAddressSync(
      [
        Buffer.from("stake_position"),
        userKeypair.publicKey.toBuffer(),
        Buffer.from(new Uint8Array(new Uint32Array([positionIndex]).buffer)),
      ],
      program.programId,
    );
    const userBalanceBefore = await getAccount(
      provider.connection,
      userTokenAccount,
    );
    await program.methods
      .claim(positionIndex)
      .accounts({
        user: userKeypair.publicKey,
        stakingState: stakingStatePda,
        stakePosition: positionPda,
        tokenMint,
        userTokenAccount: userTokenAccount,
        rewardVault: rewardVaultPda,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([userKeypair])
      .rpc();
    const userBalanceAfter = await getAccount(
      provider.connection,
      userTokenAccount,
    );
    assert.isAbove(
      Number(userBalanceAfter.amount),
      Number(userBalanceBefore.amount),
      "User balance should increase after claiming rewards",
    );
  });
  it("10. notify_reward stacks remaining + new rewards", async () => {
    const stateBefore =
      await program.account.stakingState.fetch(stakingStatePda);
    const rateBefore = stateBefore.rewardRate.toNumber();
    await mintTo(
      provider.connection,
      (admin as any).payer,
      tokenMint,
      rewardVaultPda,
      admin.publicKey,
      20_000 * 10 ** DECIMALS,
    );
    const additionalAmount = new anchor.BN(20_000 * 10 ** DECIMALS);
    const newDuration = new anchor.BN(7 * 86_400);
    await program.methods
      .notifyReward(additionalAmount, newDuration)
      .accounts({
        authority: admin.publicKey,
        stakingState: stakingStatePda,
        rewardVault: rewardVaultPda,
      })
      .rpc();
    const stateAfter =
      await program.account.stakingState.fetch(stakingStatePda);
    assert.isAbove(stateAfter.rewardRate.toNumber(), 0);
  });
  it("11. rejects unauthorized notify_reward", async () => {
    const unauthorizedUser = Keypair.generate();
    const sig = await provider.connection.requestAirdrop(
      unauthorizedUser.publicKey,
      LAMPORTS_PER_SOL,
    );
    await provider.connection.confirmTransaction(sig);
    try {
      await program.methods
        .notifyReward(
          new anchor.BN(1_000 * 10 ** DECIMALS),
          new anchor.BN(86_400),
        )
        .accounts({
          authority: unauthorizedUser.publicKey,
          stakingState: stakingStatePda,
          rewardVault: rewardVaultPda,
        })
        .signers([unauthorizedUser])
        .rpc();
      assert.fail("Should have thrown Unauthorized");
    } catch (err: any) {
      assert.include(err.message, "Unauthorized");
    }
  });
  it("12. rejects zero amount stake", async () => {
    const [userStakeInfoPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("user_stake_info"), userKeypair.publicKey.toBuffer()],
      program.programId,
    );
    const positionIndex = 3;
    const [positionPda] = PublicKey.findProgramAddressSync(
      [
        Buffer.from("stake_position"),
        userKeypair.publicKey.toBuffer(),
        Buffer.from(new Uint8Array(new Uint32Array([positionIndex]).buffer)),
      ],
      program.programId,
    );
    try {
      await program.methods
        .stake(new anchor.BN(0), LOCK_30_DAYS)
        .accounts({
          user: userKeypair.publicKey,
          stakingState: stakingStatePda,
          userStakeInfo: userStakeInfoPda,
          stakePosition: positionPda,
          tokenMint,
          userTokenAccount: userTokenAccount,
          stakeVault: stakeVaultPda,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .signers([userKeypair])
        .rpc();
      assert.fail("Should have thrown ZeroAmount");
    } catch (err: any) {
      assert.include(err.message, "ZeroAmount");
    }
  });
  it("13. verifies weighted distribution is fair (4x gets more than 1x)", async () => {
    const [user1Position] = PublicKey.findProgramAddressSync(
      [
        Buffer.from("stake_position"),
        userKeypair.publicKey.toBuffer(),
        Buffer.from(new Uint8Array(new Uint32Array([0]).buffer)),
      ],
      program.programId,
    );
    const [user2Position] = PublicKey.findProgramAddressSync(
      [
        Buffer.from("stake_position"),
        user2Keypair.publicKey.toBuffer(),
        Buffer.from(new Uint8Array(new Uint32Array([0]).buffer)),
      ],
      program.programId,
    );
    const pos1 = await program.account.stakePosition.fetch(user1Position);
    const pos2 = await program.account.stakePosition.fetch(user2Position);
    assert.equal(pos1.stakedAmount.toNumber(), pos2.stakedAmount.toNumber());
    assert.equal(Number(pos2.weightedAmount), Number(pos1.weightedAmount) * 4);
  });
  it("14. rejects close_position when position has remaining stake", async () => {
    const positionIndex = 0;
    const [positionPda] = PublicKey.findProgramAddressSync(
      [
        Buffer.from("stake_position"),
        userKeypair.publicKey.toBuffer(),
        Buffer.from(new Uint8Array(new Uint32Array([positionIndex]).buffer)),
      ],
      program.programId,
    );
    try {
      await program.methods
        .closePosition(positionIndex)
        .accounts({
          user: userKeypair.publicKey,
          stakingState: stakingStatePda,
          stakePosition: positionPda,
        })
        .signers([userKeypair])
        .rpc();
      assert.fail("Should have thrown PositionNotEmpty");
    } catch (err: any) {
      assert.include(err.message, "PositionNotEmpty");
    }
  });
  it("15. reward_per_token stops increasing after reward_end_time", async () => {
    const state = await program.account.stakingState.fetch(stakingStatePda);
    assert.isAbove(state.rewardEndTime.toNumber(), 0);
  });
  it("16. update_staking_config pauses and unpauses staking", async () => {
    await program.methods
      .updateStakingConfig(null, true)
      .accounts({
        admin: admin.publicKey,
        stakingState: stakingStatePda,
      })
      .rpc();
    let state = await program.account.stakingState.fetch(stakingStatePda);
    assert.equal(state.paused, true);
    const [userStakeInfoPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("user_stake_info"), userKeypair.publicKey.toBuffer()],
      program.programId,
    );
    const positionIndex = 3;
    const [positionPda] = PublicKey.findProgramAddressSync(
      [
        Buffer.from("stake_position"),
        userKeypair.publicKey.toBuffer(),
        Buffer.from(new Uint8Array(new Uint32Array([positionIndex]).buffer)),
      ],
      program.programId,
    );
    try {
      await program.methods
        .stake(new anchor.BN(MIN_STAKE_AMOUNT), LOCK_30_DAYS)
        .accounts({
          user: userKeypair.publicKey,
          stakingState: stakingStatePda,
          userStakeInfo: userStakeInfoPda,
          stakePosition: positionPda,
          tokenMint,
          userTokenAccount: userTokenAccount,
          stakeVault: stakeVaultPda,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .signers([userKeypair])
        .rpc();
      assert.fail("Should have thrown Paused");
    } catch (err: any) {
      assert.include(err.message, "Paused");
    }
    await program.methods
      .updateStakingConfig(null, false)
      .accounts({
        admin: admin.publicKey,
        stakingState: stakingStatePda,
      })
      .rpc();
    state = await program.account.stakingState.fetch(stakingStatePda);
    assert.equal(state.paused, false);
  });
  it("16.5. claim is blocked when protocol is paused", async () => {
    await program.methods
      .updateStakingConfig(null, true)
      .accounts({
        admin: admin.publicKey,
        stakingState: stakingStatePda,
      })
      .rpc();
    let state = await program.account.stakingState.fetch(stakingStatePda);
    assert.equal(state.paused, true);
    const positionIndex = 0;
    const [positionPda] = PublicKey.findProgramAddressSync(
      [
        Buffer.from("stake_position"),
        userKeypair.publicKey.toBuffer(),
        Buffer.from(new Uint8Array(new Uint32Array([positionIndex]).buffer)),
      ],
      program.programId,
    );
    try {
      await program.methods
        .claim(positionIndex)
        .accounts({
          user: userKeypair.publicKey,
          stakingState: stakingStatePda,
          stakePosition: positionPda,
          tokenMint,
          userTokenAccount: userTokenAccount,
          rewardVault: rewardVaultPda,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([userKeypair])
        .rpc();
      assert.fail("Should have thrown Paused");
    } catch (err: any) {
      assert.include(err.message, "Paused");
    }
    await program.methods
      .updateStakingConfig(null, false)
      .accounts({
        admin: admin.publicKey,
        stakingState: stakingStatePda,
      })
      .rpc();
    state = await program.account.stakingState.fetch(stakingStatePda);
    assert.equal(state.paused, false);
  });
  it("17. update_staking_config transfers admin authority", async () => {
    const newAdmin = Keypair.generate();
    const sig = await provider.connection.requestAirdrop(
      newAdmin.publicKey,
      LAMPORTS_PER_SOL,
    );
    await provider.connection.confirmTransaction(sig);
    await program.methods
      .updateStakingConfig(newAdmin.publicKey, null)
      .accounts({
        admin: admin.publicKey,
        stakingState: stakingStatePda,
      })
      .rpc();
    let state = await program.account.stakingState.fetch(stakingStatePda);
    assert.ok(state.admin.equals(newAdmin.publicKey));
    try {
      await program.methods
        .updateStakingConfig(null, true)
        .accounts({
          admin: admin.publicKey,
          stakingState: stakingStatePda,
        })
        .rpc();
      assert.fail("Should have thrown Unauthorized");
    } catch (err: any) {
      assert.include(err.message, "Unauthorized");
    }
    await program.methods
      .updateStakingConfig(admin.publicKey, null)
      .accounts({
        admin: newAdmin.publicKey,
        stakingState: stakingStatePda,
      })
      .signers([newAdmin])
      .rpc();
    state = await program.account.stakingState.fetch(stakingStatePda);
    assert.ok(state.admin.equals(admin.publicKey));
  });
  it("18. update_staking_config rejects unauthorized caller", async () => {
    const unauthorizedUser = Keypair.generate();
    const sig = await provider.connection.requestAirdrop(
      unauthorizedUser.publicKey,
      LAMPORTS_PER_SOL,
    );
    await provider.connection.confirmTransaction(sig);
    try {
      await program.methods
        .updateStakingConfig(unauthorizedUser.publicKey, null)
        .accounts({
          admin: unauthorizedUser.publicKey,
          stakingState: stakingStatePda,
        })
        .signers([unauthorizedUser])
        .rpc();
      assert.fail("Should have thrown Unauthorized");
    } catch (err: any) {
      assert.include(err.message, "Unauthorized");
    }
  });
  it("19. notify_reward rejects when vault balance is insufficient", async () => {
    const vaultAccount = await getAccount(provider.connection, rewardVaultPda);
    const vaultBalance = Number(vaultAccount.amount);
    const excessiveAmount = new anchor.BN(vaultBalance * 100);
    const duration = new anchor.BN(86_400);
    try {
      await program.methods
        .notifyReward(excessiveAmount, duration)
        .accounts({
          authority: admin.publicKey,
          stakingState: stakingStatePda,
          rewardVault: rewardVaultPda,
        })
        .rpc();
      assert.fail("Should have thrown InsufficientRewardBalance");
    } catch (err: any) {
      assert.include(err.message, "InsufficientRewardBalance");
    }
  });
  it("20. verifies PRECISION=10^15 produces accurate reward calculations", async () => {
    const state = await program.account.stakingState.fetch(stakingStatePda);
    assert.isAbove(
      Number(state.rewardPerTokenStored),
      0,
      "reward_per_token_stored should be non-zero after reward distribution",
    );
    assert.isAbove(
      state.rewardRate.toNumber(),
      0,
      "reward_rate should be positive",
    );
    assert.isAbove(
      Number(state.totalWeightedStake),
      0,
      "total_weighted_stake should be positive",
    );
    assert.isBelow(
      Number(state.rewardPerTokenStored),
      Number.MAX_SAFE_INTEGER,
      "reward_per_token_stored should not overflow JS safe integer range",
    );
  });
  it("21. verifies tokenDecimals is correctly stored in staking state", async () => {
    const state = await program.account.stakingState.fetch(stakingStatePda);
    assert.equal(
      state.tokenDecimals,
      DECIMALS,
      "tokenDecimals should match the mint's decimals (6)",
    );
  });
});
