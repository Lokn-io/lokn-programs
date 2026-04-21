use crate::error::StakingError;
use crate::events::StakeEvent;
use crate::state::*;
use anchor_lang::prelude::*;
use anchor_spl::token_interface::{self, Mint, TokenAccount, TokenInterface, TransferChecked};
#[derive(Accounts)]
pub struct Stake<'info> {
    #[account(mut)]
    pub user: Signer<'info>,
    #[account(
        mut,
        seeds = [b"staking_state"],
        bump = staking_state.bump,
    )]
    pub staking_state: Box<Account<'info, StakingState>>,
    /// User's stake info PDA — created on first stake, reused thereafter.
    #[account(
        init_if_needed,
        payer = user,
        space = UserStakeInfo::SIZE,
        seeds = [b"user_stake_info", user.key().as_ref()],
        bump,
    )]
    pub user_stake_info: Box<Account<'info, UserStakeInfo>>,
    /// New StakePosition PDA — created for this stake.
    /// Uses position_count from user_stake_info as the index.
    #[account(
        init,
        payer = user,
        space = StakePosition::SIZE,
        seeds = [
            b"stake_position",
            user.key().as_ref(),
            user_stake_info.position_count.to_le_bytes().as_ref(),
        ],
        bump,
    )]
    pub stake_position: Box<Account<'info, StakePosition>>,
    #[account(
        address = staking_state.token_mint,
    )]
    pub token_mint: InterfaceAccount<'info, Mint>,
    /// User's $LOKN token account (source of staked tokens).
    #[account(
        mut,
        constraint = user_token_account.mint == staking_state.token_mint,
        constraint = user_token_account.owner == user.key(),
    )]
    pub user_token_account: InterfaceAccount<'info, TokenAccount>,
    /// PDA-owned stake vault (destination for staked tokens).
    #[account(
        mut,
        address = staking_state.stake_vault,
    )]
    pub stake_vault: InterfaceAccount<'info, TokenAccount>,
    pub token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
}
pub fn handler(ctx: Context<Stake>, amount: u64, lock_duration: u64) -> Result<()> {
    let staking_state = &mut ctx.accounts.staking_state;
    require!(!staking_state.paused, StakingError::Paused);
    require!(amount > 0, StakingError::ZeroAmount);
    require!(amount >= MIN_STAKE_AMOUNT, StakingError::AmountTooSmall);
    let user_info = &ctx.accounts.user_stake_info;
    require!(
        user_info.active_positions < MAX_POSITIONS_PER_USER,
        StakingError::MaxPositionsReached
    );
    let multiplier_bps =
        multiplier_for_duration(lock_duration).ok_or(error!(StakingError::InvalidLockDuration))?;
    let clock = Clock::get()?;
    staking_state.update_reward_index(clock.unix_timestamp)?;
    let weighted_amount =
        calculate_weighted_amount(amount, multiplier_bps).ok_or(error!(StakingError::Overflow))?;
    let transfer_ctx = CpiContext::new(
        ctx.accounts.token_program.key(),
        TransferChecked {
            from: ctx.accounts.user_token_account.to_account_info(),
            to: ctx.accounts.stake_vault.to_account_info(),
            authority: ctx.accounts.user.to_account_info(),
            mint: ctx.accounts.token_mint.to_account_info(),
        },
    );
    token_interface::transfer_checked(transfer_ctx, amount, staking_state.token_decimals)?;
    let position = &mut ctx.accounts.stake_position;
    position.user = ctx.accounts.user.key();
    position.staking_state = staking_state.key();
    position.position_index = ctx.accounts.user_stake_info.position_count;
    position.staked_amount = amount;
    position.weighted_amount = weighted_amount;
    position.reward_debt = staking_state.reward_per_token_stored;
    position.pending_rewards = 0;
    position.lock_end_time = clock
        .unix_timestamp
        .checked_add(lock_duration as i64)
        .ok_or(error!(StakingError::Overflow))?;
    position.lock_duration = lock_duration;
    position.multiplier_bps = multiplier_bps;
    position.is_active = true;
    position.bump = ctx.bumps.stake_position;
    let user_info = &mut ctx.accounts.user_stake_info;
    if user_info.position_count == 0 {
        user_info.user = ctx.accounts.user.key();
        user_info.bump = ctx.bumps.user_stake_info;
    }
    user_info.position_count = user_info
        .position_count
        .checked_add(1)
        .ok_or(error!(StakingError::Overflow))?;
    user_info.active_positions = user_info
        .active_positions
        .checked_add(1)
        .ok_or(error!(StakingError::Overflow))?;
    staking_state.total_staked = staking_state
        .total_staked
        .checked_add(amount)
        .ok_or(error!(StakingError::Overflow))?;
    staking_state.total_weighted_stake = staking_state
        .total_weighted_stake
        .checked_add(weighted_amount)
        .ok_or(error!(StakingError::Overflow))?;
    emit!(StakeEvent {
        user: ctx.accounts.user.key(),
        position_index: position.position_index,
        amount,
        lock_duration,
        multiplier_bps,
        timestamp: clock.unix_timestamp,
    });
    msg!(
        "Staked {} tokens with {}-day lock ({}bps multiplier). Position #{}",
        amount,
        lock_duration / 86_400,
        multiplier_bps,
        position.position_index,
    );
    Ok(())
}
