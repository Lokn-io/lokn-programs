use crate::error::StakingError;
use crate::events::ClaimEvent;
use crate::state::*;
use anchor_lang::prelude::*;
use anchor_spl::token_interface::{self, Mint, TokenAccount, TokenInterface, TransferChecked};
#[derive(Accounts)]
#[instruction(position_index: u32)]
pub struct Claim<'info> {
    #[account(mut)]
    pub user: Signer<'info>,
    #[account(
        mut,
        seeds = [b"staking_state"],
        bump = staking_state.bump,
    )]
    pub staking_state: Account<'info, StakingState>,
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
    pub stake_position: Account<'info, StakePosition>,
    #[account(
        address = staking_state.token_mint,
    )]
    pub token_mint: InterfaceAccount<'info, Mint>,
    /// User's $LOKN token account — MUST exist, not created by program.
    #[account(
        mut,
        constraint = user_token_account.mint == staking_state.token_mint @ StakingError::TokenAccountNotFound,
        constraint = user_token_account.owner == user.key() @ StakingError::TokenAccountNotFound,
    )]
    pub user_token_account: InterfaceAccount<'info, TokenAccount>,
    /// PDA-owned reward vault.
    #[account(
        mut,
        address = staking_state.reward_vault,
    )]
    pub reward_vault: InterfaceAccount<'info, TokenAccount>,
    pub token_program: Interface<'info, TokenInterface>,
}
pub fn handler(ctx: Context<Claim>, _position_index: u32) -> Result<()> {
    let staking_state = &mut ctx.accounts.staking_state;
    let position = &mut ctx.accounts.stake_position;
    require!(!staking_state.paused, StakingError::Paused);
    require!(position.is_active, StakingError::PositionNotActive);
    let clock = Clock::get()?;
    staking_state.update_reward_index(clock.unix_timestamp)?;
    position.update_rewards(staking_state.reward_per_token_stored)?;
    let claimable = position.pending_rewards;
    require!(claimable > 0, StakingError::NoRewards);
    let seeds = &[b"staking_state".as_ref(), &[staking_state.bump]];
    let signer_seeds = &[&seeds[..]];
    let transfer_ctx = CpiContext::new_with_signer(
        ctx.accounts.token_program.key(),
        TransferChecked {
            from: ctx.accounts.reward_vault.to_account_info(),
            to: ctx.accounts.user_token_account.to_account_info(),
            authority: staking_state.to_account_info(),
            mint: ctx.accounts.token_mint.to_account_info(),
        },
        signer_seeds,
    );
    token_interface::transfer_checked(transfer_ctx, claimable, staking_state.token_decimals)?;
    position.pending_rewards = 0;
    staking_state.total_rewards_distributed = staking_state
        .total_rewards_distributed
        .checked_add(claimable)
        .ok_or(error!(StakingError::Overflow))?;
    emit!(ClaimEvent {
        user: ctx.accounts.user.key(),
        position_index: position.position_index,
        amount: claimable,
        timestamp: clock.unix_timestamp,
    });
    Ok(())
}
