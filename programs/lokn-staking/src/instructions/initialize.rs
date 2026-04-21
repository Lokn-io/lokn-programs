use crate::state::StakingState;
use anchor_lang::prelude::*;
use anchor_spl::token_interface::{Mint, TokenAccount, TokenInterface};
#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    pub token_mint: Box<InterfaceAccount<'info, Mint>>,
    /// StakingState PDA — created here.
    #[account(
        init,
        payer = admin,
        space = StakingState::SIZE,
        seeds = [b"staking_state"],
        bump,
    )]
    pub staking_state: Box<Account<'info, StakingState>>,
    #[account(
        init,
        payer = admin,
        token::mint = token_mint,
        token::authority = staking_state,
        seeds = [b"reward_vault"],
        bump,
    )]
    pub reward_vault: Box<InterfaceAccount<'info, TokenAccount>>,
    /// PDA-owned token account for staked tokens (user principal).
    /// Authority = staking_state PDA.
    #[account(
        init,
        payer = admin,
        token::mint = token_mint,
        token::authority = staking_state,
        seeds = [b"stake_vault"],
        bump,
    )]
    pub stake_vault: Box<InterfaceAccount<'info, TokenAccount>>,
    pub system_program: Program<'info, System>,
    pub token_program: Interface<'info, TokenInterface>,
    pub rent: Sysvar<'info, Rent>,
}
#[inline(never)]
pub fn handler(ctx: Context<Initialize>) -> Result<()> {
    init_state(
        &mut ctx.accounts.staking_state,
        ctx.accounts.admin.key(),
        ctx.accounts.token_mint.key(),
        ctx.accounts.reward_vault.key(),
        ctx.accounts.stake_vault.key(),
        ctx.accounts.token_mint.decimals,
        Clock::get()?.unix_timestamp,
        ctx.bumps.staking_state,
        ctx.bumps.reward_vault,
        ctx.bumps.stake_vault,
    )
}
#[inline(never)]
fn init_state(
    state: &mut StakingState,
    admin: Pubkey,
    token_mint: Pubkey,
    reward_vault: Pubkey,
    stake_vault: Pubkey,
    token_decimals: u8,
    now: i64,
    bump: u8,
    reward_vault_bump: u8,
    stake_vault_bump: u8,
) -> Result<()> {
    state.admin = admin;
    state.token_mint = token_mint;
    state.reward_vault = reward_vault;
    state.stake_vault = stake_vault;
    state.notifier = Pubkey::default();
    state.total_staked = 0;
    state.total_weighted_stake = 0;
    state.reward_per_token_stored = 0;
    state.reward_rate = 0;
    state.last_update_time = now;
    state.reward_end_time = 0;
    state.total_rewards_distributed = 0;
    state.paused = false;
    state.bump = bump;
    state.reward_vault_bump = reward_vault_bump;
    state.stake_vault_bump = stake_vault_bump;
    state.token_decimals = token_decimals;
    msg!("Staking program initialized. Admin: {}", state.admin);
    Ok(())
}
