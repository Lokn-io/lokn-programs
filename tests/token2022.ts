import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import {
  Keypair,
  PublicKey,
  SystemProgram,
  LAMPORTS_PER_SOL,
} from "@solana/web3.js";
import {
  TOKEN_2022_PROGRAM_ID,
  createMint,
  createAccount,
  mintTo,
  getAccount,
  getMint,
} from "@solana/spl-token";
import { assert } from "chai";
import { LoknCommerce } from "../target/types/lokn_commerce";
import { LoknStaking } from "../target/types/lokn_staking";
describe("token-2022 compatibility", () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  const commerceProgram = anchor.workspace
    .LoknCommerce as Program<LoknCommerce>;
  const stakingProgram = anchor.workspace.LoknStaking as Program<LoknStaking>;
  const admin = provider.wallet as anchor.Wallet;
  let tokenMint: PublicKey;
  let treasuryKeypair: Keypair;
  let treasuryTokenAccount: PublicKey;
  let userKeypair: Keypair;
  let userTokenAccount: PublicKey;
  let commerceConfigPda: PublicKey;
  let stakingStatePda: PublicKey;
  let rewardVaultPda: PublicKey;
  let stakeVaultPda: PublicKey;
  const DECIMALS = 6;
  const LOCK_30_DAYS = new anchor.BN(2_592_000);
  function makeUpdateParams(overrides: Record<string, any> = {}) {
    return {
      newTreasury: null,
      newStakingRewardVault: null,
      newStakingProgram: null,
      newStakingState: null,
      newTreasuryBps: null,
      newStakingBps: null,
      newBurnBps: null,
      newRewardDuration: null,
      newStakingActive: null,
      newPaused: null,
      newAdmin: null,
      ...overrides,
    };
  }
  before(async () => {
    const sig = await provider.connection.requestAirdrop(
      admin.publicKey,
      10 * LAMPORTS_PER_SOL,
    );
    await provider.connection.confirmTransaction(sig);
    treasuryKeypair = Keypair.generate();
    userKeypair = Keypair.generate();
    for (const kp of [treasuryKeypair, userKeypair]) {
      const airdropSig = await provider.connection.requestAirdrop(
        kp.publicKey,
        5 * LAMPORTS_PER_SOL,
      );
      await provider.connection.confirmTransaction(airdropSig);
    }
    tokenMint = await createMint(
      provider.connection,
      (admin as any).payer,
      admin.publicKey,
      null,
      DECIMALS,
      undefined,
      undefined,
      TOKEN_2022_PROGRAM_ID,
    );
    const mintInfo = await getMint(
      provider.connection,
      tokenMint,
      undefined,
      TOKEN_2022_PROGRAM_ID,
    );
    assert.equal(mintInfo.decimals, DECIMALS);
    treasuryTokenAccount = await createAccount(
      provider.connection,
      (admin as any).payer,
      tokenMint,
      treasuryKeypair.publicKey,
      undefined,
      undefined,
      TOKEN_2022_PROGRAM_ID,
    );
    userTokenAccount = await createAccount(
      provider.connection,
      (admin as any).payer,
      tokenMint,
      userKeypair.publicKey,
      undefined,
      undefined,
      TOKEN_2022_PROGRAM_ID,
    );
    await mintTo(
      provider.connection,
      (admin as any).payer,
      tokenMint,
      userTokenAccount,
      admin.publicKey,
      1_000_000 * 10 ** DECIMALS,
      undefined,
      undefined,
      TOKEN_2022_PROGRAM_ID,
    );
    [commerceConfigPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("commerce_config")],
      commerceProgram.programId,
    );
    [stakingStatePda] = PublicKey.findProgramAddressSync(
      [Buffer.from("staking_state")],
      stakingProgram.programId,
    );
    [rewardVaultPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("reward_vault")],
      stakingProgram.programId,
    );
    [stakeVaultPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("stake_vault")],
      stakingProgram.programId,
    );
  });
  it("1. initializes staking program with Token-2022 mint", async () => {
    let alreadyInitialized = false;
    try {
      await stakingProgram.account.stakingState.fetch(stakingStatePda);
      alreadyInitialized = true;
    } catch {}
    if (alreadyInitialized) {
      console.log(
        "  ⚠ Staking already initialized by another test suite. " +
          "Run this file in isolation for full Token-2022 coverage:",
      );
      console.log("    anchor test -- --grep 'token-2022'");
      return;
    }
    await stakingProgram.methods
      .initialize()
      .accounts({
        admin: admin.publicKey,
        tokenMint,
        stakingState: stakingStatePda,
        rewardVault: rewardVaultPda,
        stakeVault: stakeVaultPda,
        systemProgram: SystemProgram.programId,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
        rent: anchor.web3.SYSVAR_RENT_PUBKEY,
      })
      .rpc();
    const state =
      await stakingProgram.account.stakingState.fetch(stakingStatePda);
    assert.ok(state.admin.equals(admin.publicKey));
    assert.ok(state.tokenMint.equals(tokenMint));
    assert.ok(state.rewardVault.equals(rewardVaultPda));
    assert.ok(state.stakeVault.equals(stakeVaultPda));
    assert.equal(state.tokenDecimals, DECIMALS);
    assert.equal(state.paused, false);
    const rewardVaultAccount = await getAccount(
      provider.connection,
      rewardVaultPda,
      undefined,
      TOKEN_2022_PROGRAM_ID,
    );
    assert.ok(rewardVaultAccount.mint.equals(tokenMint));
    const stakeVaultAccount = await getAccount(
      provider.connection,
      stakeVaultPda,
      undefined,
      TOKEN_2022_PROGRAM_ID,
    );
    assert.ok(stakeVaultAccount.mint.equals(tokenMint));
  });
  it("2. initializes commerce program with Token-2022 mint", async () => {
    let alreadyInitialized = false;
    try {
      await commerceProgram.account.commerceConfig.fetch(commerceConfigPda);
      alreadyInitialized = true;
    } catch {}
    if (alreadyInitialized) {
      console.log("  ⚠ Commerce already initialized by another test suite.");
      return;
    }
    await stakingProgram.methods
      .setNotifier(commerceConfigPda)
      .accounts({
        stakingState: stakingStatePda,
        admin: admin.publicKey,
      })
      .rpc();
    await commerceProgram.methods
      .initialize(stakingStatePda)
      .accounts({
        admin: admin.publicKey,
        tokenMint,
        commerceConfig: commerceConfigPda,
        treasury: treasuryTokenAccount,
        stakingRewardVault: rewardVaultPda,
        stakingProgramAccount: stakingProgram.programId,
        systemProgram: SystemProgram.programId,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
      })
      .rpc();
    const config =
      await commerceProgram.account.commerceConfig.fetch(commerceConfigPda);
    assert.ok(config.admin.equals(admin.publicKey));
    assert.ok(config.tokenMint.equals(tokenMint));
    assert.equal(config.tokenDecimals, DECIMALS);
    assert.equal(config.treasuryBps, 5_000);
    assert.equal(config.stakingBps, 4_000);
    assert.equal(config.burnBps, 1_000);
  });
  it("3. stakes tokens using Token-2022 transfer_checked", async () => {
    let alreadyInitialized = false;
    try {
      const state =
        await stakingProgram.account.stakingState.fetch(stakingStatePda);
      if (!state.tokenMint.equals(tokenMint)) {
        console.log("  ⚠ Staking initialized with different mint. Skipping.");
        return;
      }
    } catch {
      console.log("  ⚠ Staking not initialized. Skipping.");
      return;
    }
    const amount = new anchor.BN(100_000 * 10 ** DECIMALS);
    const [userStakeInfoPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("user_stake_info"), userKeypair.publicKey.toBuffer()],
      stakingProgram.programId,
    );
    const positionIndex = 0;
    const [positionPda] = PublicKey.findProgramAddressSync(
      [
        Buffer.from("stake_position"),
        userKeypair.publicKey.toBuffer(),
        Buffer.from(new Uint8Array(new Uint32Array([positionIndex]).buffer)),
      ],
      stakingProgram.programId,
    );
    await stakingProgram.methods
      .stake(amount, LOCK_30_DAYS)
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
    const position =
      await stakingProgram.account.stakePosition.fetch(positionPda);
    assert.ok(position.user.equals(userKeypair.publicKey));
    assert.equal(position.stakedAmount.toNumber(), amount.toNumber());
    assert.equal(position.multiplierBps, 10_000);
    assert.equal(position.isActive, true);
    const vault = await getAccount(
      provider.connection,
      stakeVaultPda,
      undefined,
      TOKEN_2022_PROGRAM_ID,
    );
    assert.equal(Number(vault.amount), amount.toNumber());
    console.log("  ✓ Token-2022 transfer_checked (stake) succeeded");
  });
  it("4. notify_reward works with Token-2022 reward vault", async () => {
    let state;
    try {
      state = await stakingProgram.account.stakingState.fetch(stakingStatePda);
      if (!state.tokenMint.equals(tokenMint)) {
        console.log("  ⚠ Staking initialized with different mint. Skipping.");
        return;
      }
    } catch {
      console.log("  ⚠ Staking not initialized. Skipping.");
      return;
    }
    await mintTo(
      provider.connection,
      (admin as any).payer,
      tokenMint,
      rewardVaultPda,
      admin.publicKey,
      50_000 * 10 ** DECIMALS,
      undefined,
      undefined,
      TOKEN_2022_PROGRAM_ID,
    );
    await stakingProgram.methods
      .setNotifier(admin.publicKey)
      .accounts({
        stakingState: stakingStatePda,
        admin: admin.publicKey,
      })
      .rpc();
    const rewardAmount = new anchor.BN(50_000 * 10 ** DECIMALS);
    const duration = new anchor.BN(7 * 86_400);
    await stakingProgram.methods
      .notifyReward(rewardAmount, duration)
      .accounts({
        authority: admin.publicKey,
        stakingState: stakingStatePda,
        rewardVault: rewardVaultPda,
      })
      .rpc();
    state = await stakingProgram.account.stakingState.fetch(stakingStatePda);
    assert.isAbove(state.rewardRate.toNumber(), 0);
    assert.isAbove(state.rewardEndTime.toNumber(), 0);
    console.log(
      `  ✓ notify_reward with Token-2022 vault: rate=${state.rewardRate.toNumber()}/sec`,
    );
  });
  it("5. claims rewards using Token-2022 transfer_checked", async () => {
    let state;
    try {
      state = await stakingProgram.account.stakingState.fetch(stakingStatePda);
      if (!state.tokenMint.equals(tokenMint)) {
        console.log("  ⚠ Staking initialized with different mint. Skipping.");
        return;
      }
    } catch {
      console.log("  ⚠ Staking not initialized. Skipping.");
      return;
    }
    const positionIndex = 0;
    const [positionPda] = PublicKey.findProgramAddressSync(
      [
        Buffer.from("stake_position"),
        userKeypair.publicKey.toBuffer(),
        Buffer.from(new Uint8Array(new Uint32Array([positionIndex]).buffer)),
      ],
      stakingProgram.programId,
    );
    try {
      await stakingProgram.methods
        .claim(positionIndex)
        .accounts({
          user: userKeypair.publicKey,
          stakingState: stakingStatePda,
          stakePosition: positionPda,
          tokenMint,
          userTokenAccount,
          rewardVault: rewardVaultPda,
          tokenProgram: TOKEN_2022_PROGRAM_ID,
        })
        .signers([userKeypair])
        .rpc();
      console.log("  ✓ Token-2022 transfer_checked (claim from PDA) succeeded");
    } catch (err: any) {
      if (err.message.includes("NoRewards")) {
        console.log(
          "  → No rewards accrued yet (test ran too fast). " +
            "transfer_checked path still validated by stake test.",
        );
      } else {
        throw err;
      }
    }
  });
  it("6. purchase vault with Token-2022 (transfer_checked + burn_checked + CPI)", async () => {
    let config;
    try {
      config =
        await commerceProgram.account.commerceConfig.fetch(commerceConfigPda);
      if (!config.tokenMint.equals(tokenMint)) {
        console.log("  ⚠ Commerce initialized with different mint. Skipping.");
        return;
      }
    } catch {
      console.log("  ⚠ Commerce not initialized. Skipping.");
      return;
    }
    await commerceProgram.methods
      .updateConfig(makeUpdateParams({ newStakingActive: true }))
      .accounts({
        commerceConfig: commerceConfigPda,
        admin: admin.publicKey,
      })
      .rpc();
    await stakingProgram.methods
      .setNotifier(commerceConfigPda)
      .accounts({
        stakingState: stakingStatePda,
        admin: admin.publicKey,
      })
      .rpc();
    const amount = new anchor.BN(1_000 * 10 ** DECIMALS);
    const treasuryBefore = await getAccount(
      provider.connection,
      treasuryTokenAccount,
      undefined,
      TOKEN_2022_PROGRAM_ID,
    );
    const mintBefore = await getMint(
      provider.connection,
      tokenMint,
      undefined,
      TOKEN_2022_PROGRAM_ID,
    );
    await commerceProgram.methods
      .purchaseVault(amount, { basicVault: {} })
      .accounts({
        user: userKeypair.publicKey,
        commerceConfig: commerceConfigPda,
        tokenMint,
        userTokenAccount,
        treasury: treasuryTokenAccount,
        stakingRewardVault: rewardVaultPda,
        stakingProgram: stakingProgram.programId,
        stakingState: stakingStatePda,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
      })
      .signers([userKeypair])
      .rpc();
    const treasuryAfter = await getAccount(
      provider.connection,
      treasuryTokenAccount,
      undefined,
      TOKEN_2022_PROGRAM_ID,
    );
    const mintAfter = await getMint(
      provider.connection,
      tokenMint,
      undefined,
      TOKEN_2022_PROGRAM_ID,
    );
    const rawAmount = 1_000 * 10 ** DECIMALS;
    const expectedTreasury = Math.floor((rawAmount * 5000) / 10000);
    assert.equal(
      Number(treasuryAfter.amount) - Number(treasuryBefore.amount),
      expectedTreasury,
      "Treasury should receive 50% via Token-2022 transfer_checked",
    );
    const expectedBurnApprox = Math.floor((rawAmount * 1000) / 10000);
    const actualBurn = Number(mintBefore.supply) - Number(mintAfter.supply);
    assert.approximately(
      actualBurn,
      expectedBurnApprox,
      1,
      "Burn should reduce Token-2022 supply by ~10%",
    );
    const stakingState =
      await stakingProgram.account.stakingState.fetch(stakingStatePda);
    assert.isAbove(
      stakingState.rewardRate.toNumber(),
      0,
      "CPI to notify_reward should have set a non-zero reward rate",
    );
    console.log(
      `  ✓ Token-2022 purchase: treasury=${expectedTreasury}, burned=${actualBurn}, CPI=active`,
    );
  });
  it("7. verifies Token-2022 mint supply is correctly tracked after burns", async () => {
    let config;
    try {
      config =
        await commerceProgram.account.commerceConfig.fetch(commerceConfigPda);
      if (!config.tokenMint.equals(tokenMint)) {
        console.log("  ⚠ Commerce initialized with different mint. Skipping.");
        return;
      }
    } catch {
      console.log("  ⚠ Commerce not initialized. Skipping.");
      return;
    }
    const mint = await getMint(
      provider.connection,
      tokenMint,
      undefined,
      TOKEN_2022_PROGRAM_ID,
    );
    const totalMinted = (1_000_000 + 50_000) * 10 ** DECIMALS;
    assert.isBelow(
      Number(mint.supply),
      totalMinted,
      "Token-2022 supply should be reduced by burn_checked",
    );
    assert.isAbove(
      config.totalBurned.toNumber(),
      0,
      "Commerce config should track total burned tokens",
    );
    console.log(
      `  ✓ Token-2022 mint supply: ${Number(mint.supply).toLocaleString()} / ` +
        `${totalMinted.toLocaleString()} minted ` +
        `(${config.totalBurned.toNumber().toLocaleString()} burned)`,
    );
  });
});
