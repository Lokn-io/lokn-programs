use crate::error::StakingError;
use crate::events::UnstakeEvent;
use crate::state::*;
use anchor_lang::prelude::*;
use anchor_spl::token_interface::{self, Mint, TokenAccount, TokenInterface, TransferChecked};
#[derive(Accounts)]
#[instruction(position_index: u32)]
pub struct Unstake<'info> {
    #[account(mut)]
    pub user: Signer<'info>,
    #[account(
        mut,
        seeds = [b"staking_state"],
        bump = staking_state.bump,
    )]
    pub staking_state: Box<Account<'info, StakingState>>,
    #[account(
        mut,
        seeds = [b"user_stake_info", user.key().as_ref()],
        bump = user_stake_info.bump,
        has_one = user,
    )]
    pub user_stake_info: Account<'info, UserStakeInfo>,
    #[account(
        mut,
        seeds = [
            b"stake_position",
            user.key().as_ref(),
            position_index.to_le_bytes().as_ref(),
        ],
        bump = stake_position.bump,
        has_one = user,
        has_one = staking_state,
    )]
    pub stake_position: Box<Account<'info, StakePosition>>,
    /// $LOKN token mint — needed for transfer_checked.
    #[account(
        address = staking_state.token_mint,
    )]
    pub token_mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(
        mut,
        constraint = user_token_account.mint == staking_state.token_mint @ StakingError::TokenAccountNotFound,
        constraint = user_token_account.owner == user.key() @ StakingError::TokenAccountNotFound,
    )]
    pub user_token_account: Box<InterfaceAccount<'info, TokenAccount>>,
    /// PDA-owned stake vault.
    #[account(
        mut,
        address = staking_state.stake_vault,
    )]
    pub stake_vault: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(
        mut,
        address = staking_state.reward_vault,
    )]
    pub reward_vault: Box<InterfaceAccount<'info, TokenAccount>>,
    pub token_program: Interface<'info, TokenInterface>,
}
pub fn handler(ctx: Context<Unstake>, _position_index: u32, amount: u64) -> Result<()> {
    let staking_state = &mut ctx.accounts.staking_state;
    let position = &mut ctx.accounts.stake_position;
    let decimals = staking_state.token_decimals;
    require!(amount > 0, StakingError::ZeroAmount);
    require!(position.is_active, StakingError::PositionNotActive);
    require!(
        amount <= position.staked_amount,
        StakingError::InsufficientBalance
    );
    let clock = Clock::get()?;
    require!(
        clock.unix_timestamp >= position.lock_end_time,
        StakingError::StillLocked
    );
    staking_state.update_reward_index(clock.unix_timestamp)?;
    position.update_rewards(staking_state.reward_per_token_stored)?;
    let weighted_reduction = calculate_weighted_amount(amount, position.multiplier_bps)
        .ok_or(error!(StakingError::Overflow))?;
    let seeds = &[b"staking_state".as_ref(), &[staking_state.bump]];
    let signer_seeds = &[&seeds[..]];
    let transfer_ctx = CpiContext::new_with_signer(
        ctx.accounts.token_program.key(),
        TransferChecked {
            from: ctx.accounts.stake_vault.to_account_info(),
            to: ctx.accounts.user_token_account.to_account_info(),
            authority: staking_state.to_account_info(),
            mint: ctx.accounts.token_mint.to_account_info(),
        },
        signer_seeds,
    );
    token_interface::transfer_checked(transfer_ctx, amount, decimals)?;
    position.staked_amount = position
        .staked_amount
        .checked_sub(amount)
        .ok_or(error!(StakingError::Overflow))?;
    position.weighted_amount = position
        .weighted_amount
        .checked_sub(weighted_reduction)
        .ok_or(error!(StakingError::Overflow))?;
    let remaining_stake = position.staked_amount;
    if position.staked_amount == 0 {
        position.is_active = false;
        position.weighted_amount = 0;
        let user_info = &mut ctx.accounts.user_stake_info;
        user_info.active_positions = user_info.active_positions.saturating_sub(1);
    }
    staking_state.total_staked = staking_state
        .total_staked
        .checked_sub(amount)
        .ok_or(error!(StakingError::Overflow))?;
    staking_state.total_weighted_stake = staking_state
        .total_weighted_stake
        .checked_sub(weighted_reduction)
        .ok_or(error!(StakingError::Overflow))?;
    let claimed_rewards = position.pending_rewards;
    if claimed_rewards > 0 {
        let claim_ctx = CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            TransferChecked {
                from: ctx.accounts.reward_vault.to_account_info(),
                to: ctx.accounts.user_token_account.to_account_info(),
                authority: staking_state.to_account_info(),
                mint: ctx.accounts.token_mint.to_account_info(),
            },
            signer_seeds,
        );
        token_interface::transfer_checked(claim_ctx, claimed_rewards, decimals)?;
        position.pending_rewards = 0;
        staking_state.total_rewards_distributed = staking_state
            .total_rewards_distributed
            .checked_add(claimed_rewards)
            .ok_or(error!(StakingError::Overflow))?;
    }
    emit!(UnstakeEvent {
        user: ctx.accounts.user.key(),
        position_index: _position_index,
        amount,
        remaining_stake,
        claimed_rewards,
        timestamp: clock.unix_timestamp,
    });
    Ok(())
}
