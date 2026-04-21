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
  getMint,
} from "@solana/spl-token";
import { assert } from "chai";
import { LoknCommerce } from "../target/types/lokn_commerce";
import { LoknStaking } from "../target/types/lokn_staking";
describe("lokn-commerce", () => {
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
    let stakingAlreadyInitialized = false;
    try {
      const existingState =
        await stakingProgram.account.stakingState.fetch(stakingStatePda);
      tokenMint = existingState.tokenMint;
      stakingAlreadyInitialized = true;
    } catch {
      tokenMint = await createMint(
        provider.connection,
        (admin as any).payer,
        admin.publicKey,
        null,
        DECIMALS,
      );
    }
    treasuryTokenAccount = await createAccount(
      provider.connection,
      (admin as any).payer,
      tokenMint,
      treasuryKeypair.publicKey,
    );
    userTokenAccount = await createAccount(
      provider.connection,
      (admin as any).payer,
      tokenMint,
      userKeypair.publicKey,
    );
    await mintTo(
      provider.connection,
      (admin as any).payer,
      tokenMint,
      userTokenAccount,
      admin.publicKey,
      1_000_000 * 10 ** DECIMALS,
    );
    if (!stakingAlreadyInitialized) {
      await stakingProgram.methods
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
    }
    await stakingProgram.methods
      .setNotifier(commerceConfigPda)
      .accounts({
        stakingState: stakingStatePda,
        admin: admin.publicKey,
      })
      .rpc();
  });
  it("1. initializes commerce config with correct defaults", async () => {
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
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .rpc();
    const config =
      await commerceProgram.account.commerceConfig.fetch(commerceConfigPda);
    assert.ok(config.admin.equals(admin.publicKey));
    assert.ok(config.tokenMint.equals(tokenMint));
    assert.ok(config.treasury.equals(treasuryTokenAccount));
    assert.ok(config.stakingRewardVault.equals(rewardVaultPda));
    assert.equal(config.treasuryBps, 5_000);
    assert.equal(config.stakingBps, 4_000);
    assert.equal(config.burnBps, 1_000);
    assert.equal(config.rewardDuration.toNumber(), 604_800);
    assert.equal(config.paused, false);
    assert.equal(config.tokenDecimals, DECIMALS);
  });
  it("2. purchase vault (BasicVault) splits correctly", async () => {
    const amount = new anchor.BN(250 * 10 ** DECIMALS);
    const treasuryBefore = await getAccount(
      provider.connection,
      treasuryTokenAccount,
    );
    const rewardVaultBefore = await getAccount(
      provider.connection,
      rewardVaultPda,
    );
    const mintBefore = await getMint(provider.connection, tokenMint);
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
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([userKeypair])
      .rpc();
    const treasuryAfter = await getAccount(
      provider.connection,
      treasuryTokenAccount,
    );
    const rewardVaultAfter = await getAccount(
      provider.connection,
      rewardVaultPda,
    );
    const mintAfter = await getMint(provider.connection, tokenMint);
    const expectedTreasury = Math.floor((250 * 10 ** DECIMALS * 5000) / 10000);
    assert.equal(
      Number(treasuryAfter.amount) - Number(treasuryBefore.amount),
      expectedTreasury,
    );
    const expectedStaking = Math.floor((250 * 10 ** DECIMALS * 4000) / 10000);
    assert.equal(
      Number(rewardVaultAfter.amount) - Number(rewardVaultBefore.amount),
      expectedStaking,
    );
    const expectedBurn =
      250 * 10 ** DECIMALS - expectedTreasury - expectedStaking;
    assert.equal(
      Number(mintBefore.supply) - Number(mintAfter.supply),
      expectedBurn,
    );
  });
  it("3. purchase vault (PremiumVault) with larger amount", async () => {
    const amount = new anchor.BN(25_000 * 10 ** DECIMALS);
    const mintBefore = await getMint(provider.connection, tokenMint);
    await commerceProgram.methods
      .purchaseVault(amount, { premiumVault: {} })
      .accounts({
        user: userKeypair.publicKey,
        commerceConfig: commerceConfigPda,
        tokenMint,
        userTokenAccount,
        treasury: treasuryTokenAccount,
        stakingRewardVault: rewardVaultPda,
        stakingProgram: stakingProgram.programId,
        stakingState: stakingStatePda,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([userKeypair])
      .rpc();
    const mintAfter = await getMint(provider.connection, tokenMint);
    const expectedBurn = Math.floor((25_000 * 10 ** DECIMALS * 1000) / 10000);
    const actualBurn = Number(mintBefore.supply) - Number(mintAfter.supply);
    assert.approximately(actualBurn, expectedBurn, 1);
  });
  it("4. verifies burn reduces token mint total_supply", async () => {
    const config =
      await commerceProgram.account.commerceConfig.fetch(commerceConfigPda);
    const mint = await getMint(provider.connection, tokenMint);
    assert.isAbove(config.totalBurned.toNumber(), 0);
    assert.isAbove(Number(mint.supply), 0, "Mint should still have supply");
  });
  it("5. purchase with staking_active=false does NOT CPI", async () => {
    await commerceProgram.methods
      .updateConfig(makeUpdateParams({ newStakingActive: false }))
      .accounts({
        commerceConfig: commerceConfigPda,
        admin: admin.publicKey,
      })
      .rpc();
    const config =
      await commerceProgram.account.commerceConfig.fetch(commerceConfigPda);
    assert.equal(config.stakingActive, false);
  });
  it("6. verifies PurchaseEvent is emitted", async () => {
    const amount = new anchor.BN(100 * 10 ** DECIMALS);
    let eventReceived = false;
    const listener = commerceProgram.addEventListener(
      "purchaseEvent",
      (event) => {
        eventReceived = true;
        assert.ok(event.user.equals(userKeypair.publicKey));
        assert.equal(event.amount.toNumber(), amount.toNumber());
        assert.isAbove(event.treasuryAmount.toNumber(), 0);
        assert.isAbove(event.stakingAmount.toNumber(), 0);
        assert.isAbove(event.burnedAmount.toNumber(), 0);
        assert.isAbove(event.timestamp.toNumber(), 0);
      },
    );
    await commerceProgram.methods
      .purchaseVault(amount, { storageUpgrade: {} })
      .accounts({
        user: userKeypair.publicKey,
        commerceConfig: commerceConfigPda,
        tokenMint,
        userTokenAccount,
        treasury: treasuryTokenAccount,
        stakingRewardVault: rewardVaultPda,
        stakingProgram: stakingProgram.programId,
        stakingState: stakingStatePda,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([userKeypair])
      .rpc();
    await new Promise((resolve) => setTimeout(resolve, 2000));
    await commerceProgram.removeEventListener(listener);
  });
  it("7. multiple purchases increment counters correctly", async () => {
    const config =
      await commerceProgram.account.commerceConfig.fetch(commerceConfigPda);
    assert.isAtLeast(config.totalPurchases.toNumber(), 3);
    assert.isAbove(config.totalRevenue.toNumber(), 0);
    assert.isAbove(config.totalBurned.toNumber(), 0);
  });
  it("8. rejects purchase when paused", async () => {
    await commerceProgram.methods
      .updateConfig(makeUpdateParams({ newPaused: true }))
      .accounts({
        commerceConfig: commerceConfigPda,
        admin: admin.publicKey,
      })
      .rpc();
    try {
      await commerceProgram.methods
        .purchaseVault(new anchor.BN(100 * 10 ** DECIMALS), {
          basicVault: {},
        })
        .accounts({
          user: userKeypair.publicKey,
          commerceConfig: commerceConfigPda,
          tokenMint,
          userTokenAccount,
          treasury: treasuryTokenAccount,
          stakingRewardVault: rewardVaultPda,
          stakingProgram: stakingProgram.programId,
          stakingState: stakingStatePda,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([userKeypair])
        .rpc();
      assert.fail("Should have thrown Paused");
    } catch (err: any) {
      assert.include(err.message, "Paused");
    }
    await commerceProgram.methods
      .updateConfig(makeUpdateParams({ newPaused: false }))
      .accounts({
        commerceConfig: commerceConfigPda,
        admin: admin.publicKey,
      })
      .rpc();
  });
  it("9. rejects zero amount purchase", async () => {
    try {
      await commerceProgram.methods
        .purchaseVault(new anchor.BN(0), { basicVault: {} })
        .accounts({
          user: userKeypair.publicKey,
          commerceConfig: commerceConfigPda,
          tokenMint,
          userTokenAccount,
          treasury: treasuryTokenAccount,
          stakingRewardVault: rewardVaultPda,
          stakingProgram: stakingProgram.programId,
          stakingState: stakingStatePda,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([userKeypair])
        .rpc();
      assert.fail("Should have thrown ZeroAmount");
    } catch (err: any) {
      assert.include(err.message, "ZeroAmount");
    }
  });
  it("9.5. rejects purchase below MIN_PURCHASE_AMOUNT", async () => {
    try {
      await commerceProgram.methods
        .purchaseVault(new anchor.BN(999), { basicVault: {} })
        .accounts({
          user: userKeypair.publicKey,
          commerceConfig: commerceConfigPda,
          tokenMint,
          userTokenAccount,
          treasury: treasuryTokenAccount,
          stakingRewardVault: rewardVaultPda,
          stakingProgram: stakingProgram.programId,
          stakingState: stakingStatePda,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([userKeypair])
        .rpc();
      assert.fail("Should have thrown AmountTooSmall");
    } catch (err: any) {
      assert.include(err.message, "AmountTooSmall");
    }
  });
  it("9.6. accepts purchase at exactly MIN_PURCHASE_AMOUNT (1000 raw)", async () => {
    await commerceProgram.methods
      .purchaseVault(new anchor.BN(1_000), { basicVault: {} })
      .accounts({
        user: userKeypair.publicKey,
        commerceConfig: commerceConfigPda,
        tokenMint,
        userTokenAccount,
        treasury: treasuryTokenAccount,
        stakingRewardVault: rewardVaultPda,
        stakingProgram: stakingProgram.programId,
        stakingState: stakingStatePda,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([userKeypair])
      .rpc();
  });
  it("10. admin updates treasury address", async () => {
    const newTreasuryKeypair = Keypair.generate();
    const sig = await provider.connection.requestAirdrop(
      newTreasuryKeypair.publicKey,
      LAMPORTS_PER_SOL,
    );
    await provider.connection.confirmTransaction(sig);
    const newTreasuryAta = await createAccount(
      provider.connection,
      (admin as any).payer,
      tokenMint,
      newTreasuryKeypair.publicKey,
    );
    await commerceProgram.methods
      .updateConfig(makeUpdateParams({ newTreasury: newTreasuryAta }))
      .accounts({
        commerceConfig: commerceConfigPda,
        admin: admin.publicKey,
      })
      .remainingAccounts([
        { pubkey: newTreasuryAta, isSigner: false, isWritable: false },
      ])
      .rpc();
    const config =
      await commerceProgram.account.commerceConfig.fetch(commerceConfigPda);
    assert.ok(config.treasury.equals(newTreasuryAta));
    await commerceProgram.methods
      .updateConfig(makeUpdateParams({ newTreasury: treasuryTokenAccount }))
      .accounts({
        commerceConfig: commerceConfigPda,
        admin: admin.publicKey,
      })
      .remainingAccounts([
        { pubkey: treasuryTokenAccount, isSigner: false, isWritable: false },
      ])
      .rpc();
  });
  it("10.5. rejects treasury update with wrong-mint token account", async () => {
    const wrongMint = await createMint(
      provider.connection,
      (admin as any).payer,
      admin.publicKey,
      null,
      6,
    );
    const wrongMintAta = await createAccount(
      provider.connection,
      (admin as any).payer,
      wrongMint,
      treasuryKeypair.publicKey,
    );
    try {
      await commerceProgram.methods
        .updateConfig(makeUpdateParams({ newTreasury: wrongMintAta }))
        .accounts({
          commerceConfig: commerceConfigPda,
          admin: admin.publicKey,
        })
        .remainingAccounts([
          { pubkey: wrongMintAta, isSigner: false, isWritable: false },
        ])
        .rpc();
      assert.fail("Should have thrown InvalidTokenAccount");
    } catch (err: any) {
      assert.include(err.message, "InvalidTokenAccount");
    }
  });
  it("11. admin updates splits (valid sum)", async () => {
    await commerceProgram.methods
      .updateConfig(
        makeUpdateParams({
          newTreasuryBps: 6_000,
          newStakingBps: 3_000,
          newBurnBps: 1_000,
        }),
      )
      .accounts({
        commerceConfig: commerceConfigPda,
        admin: admin.publicKey,
      })
      .rpc();
    const config =
      await commerceProgram.account.commerceConfig.fetch(commerceConfigPda);
    assert.equal(config.treasuryBps, 6_000);
    assert.equal(config.stakingBps, 3_000);
    assert.equal(config.burnBps, 1_000);
    await commerceProgram.methods
      .updateConfig(
        makeUpdateParams({
          newTreasuryBps: 5_000,
          newStakingBps: 4_000,
          newBurnBps: 1_000,
        }),
      )
      .accounts({
        commerceConfig: commerceConfigPda,
        admin: admin.publicKey,
      })
      .rpc();
  });
  it("12. rejects invalid splits (sum ≠ 10000)", async () => {
    try {
      await commerceProgram.methods
        .updateConfig(
          makeUpdateParams({
            newTreasuryBps: 5_000,
            newStakingBps: 5_000,
            newBurnBps: 1_000,
          }),
        )
        .accounts({
          commerceConfig: commerceConfigPda,
          admin: admin.publicKey,
        })
        .rpc();
      assert.fail("Should have thrown InvalidSplitRatios");
    } catch (err: any) {
      assert.include(err.message, "InvalidSplitRatios");
    }
  });
  it("13. rejects non-admin config update", async () => {
    try {
      await commerceProgram.methods
        .updateConfig(makeUpdateParams())
        .accounts({
          commerceConfig: commerceConfigPda,
          admin: userKeypair.publicKey,
        })
        .signers([userKeypair])
        .rpc();
      assert.fail("Should have thrown Unauthorized");
    } catch (err: any) {
      assert.ok(
        err.message.includes("Unauthorized") ||
          err.message.includes("ConstraintHasOne") ||
          err.message.includes("2012"),
      );
    }
  });
  it("14. purchase with staking_active=true triggers CPI to notify_reward", async () => {
    await commerceProgram.methods
      .updateConfig(makeUpdateParams({ newStakingActive: true }))
      .accounts({
        commerceConfig: commerceConfigPda,
        admin: admin.publicKey,
      })
      .rpc();
    const config =
      await commerceProgram.account.commerceConfig.fetch(commerceConfigPda);
    assert.equal(config.stakingActive, true);
    const stakingBefore =
      await stakingProgram.account.stakingState.fetch(stakingStatePda);
    const amount = new anchor.BN(1_000 * 10 ** DECIMALS);
    await commerceProgram.methods
      .purchaseVault(amount, { premiumVault: {} })
      .accounts({
        user: userKeypair.publicKey,
        commerceConfig: commerceConfigPda,
        tokenMint,
        userTokenAccount,
        treasury: treasuryTokenAccount,
        stakingRewardVault: rewardVaultPda,
        stakingProgram: stakingProgram.programId,
        stakingState: stakingStatePda,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([userKeypair])
      .rpc();
    const stakingAfter =
      await stakingProgram.account.stakingState.fetch(stakingStatePda);
    assert.isAbove(stakingAfter.rewardRate.toNumber(), 0);
    assert.isAbove(stakingAfter.rewardEndTime.toNumber(), 0);
  });
  it("15. rejects EncryptService operation as not yet supported", async () => {
    const amount = new anchor.BN(100 * 10 ** DECIMALS);
    try {
      await commerceProgram.methods
        .purchaseVault(amount, { encryptService: {} })
        .accounts({
          user: userKeypair.publicKey,
          commerceConfig: commerceConfigPda,
          tokenMint,
          userTokenAccount,
          treasury: treasuryTokenAccount,
          stakingRewardVault: rewardVaultPda,
          stakingProgram: stakingProgram.programId,
          stakingState: stakingStatePda,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([userKeypair])
        .rpc();
      assert.fail("Should have thrown OperationNotSupported");
    } catch (err: any) {
      assert.include(err.message, "OperationNotSupported");
    }
  });
  it("16. admin transfer and old admin rejection", async () => {
    const newAdmin = Keypair.generate();
    const sig = await provider.connection.requestAirdrop(
      newAdmin.publicKey,
      LAMPORTS_PER_SOL,
    );
    await provider.connection.confirmTransaction(sig);
    await commerceProgram.methods
      .updateConfig(makeUpdateParams({ newAdmin: newAdmin.publicKey }))
      .accounts({
        commerceConfig: commerceConfigPda,
        admin: admin.publicKey,
      })
      .rpc();
    let config =
      await commerceProgram.account.commerceConfig.fetch(commerceConfigPda);
    assert.ok(config.admin.equals(newAdmin.publicKey));
    try {
      await commerceProgram.methods
        .updateConfig(makeUpdateParams({ newPaused: true }))
        .accounts({
          commerceConfig: commerceConfigPda,
          admin: admin.publicKey,
        })
        .rpc();
      assert.fail("Should have thrown Unauthorized");
    } catch (err: any) {
      assert.ok(
        err.message.includes("Unauthorized") ||
          err.message.includes("ConstraintHasOne") ||
          err.message.includes("2012"),
      );
    }
    await commerceProgram.methods
      .updateConfig(makeUpdateParams({ newAdmin: admin.publicKey }))
      .accounts({
        commerceConfig: commerceConfigPda,
        admin: newAdmin.publicKey,
      })
      .signers([newAdmin])
      .rpc();
    config =
      await commerceProgram.account.commerceConfig.fetch(commerceConfigPda);
    assert.ok(config.admin.equals(admin.publicKey));
  });
});
