use crate::error::StakingError;
use crate::events::RewardNotifiedEvent;
use crate::state::*;
use anchor_lang::prelude::*;
use anchor_spl::token_interface::TokenAccount;
#[derive(Accounts)]
pub struct NotifyReward<'info> {
    /// Signer — must be either admin or notifier.
    pub authority: Signer<'info>,
    #[account(
        mut,
        seeds = [b"staking_state"],
        bump = staking_state.bump,
    )]
    pub staking_state: Account<'info, StakingState>,
    /// Reward vault — read-only, validates deposited balance covers distribution.
    #[account(address = staking_state.reward_vault)]
    pub reward_vault: InterfaceAccount<'info, TokenAccount>,
}
pub fn handler(ctx: Context<NotifyReward>, amount: u64, duration: u64) -> Result<()> {
    let staking_state = &mut ctx.accounts.staking_state;
    let authority_key = ctx.accounts.authority.key();
    require!(
        authority_key == staking_state.admin || authority_key == staking_state.notifier,
        StakingError::Unauthorized
    );
    require!(amount > 0, StakingError::ZeroAmount);
    require!(duration > 0, StakingError::ZeroRewardDuration);
    let clock = Clock::get()?;
    staking_state.update_reward_index(clock.unix_timestamp)?;
    let now = clock.unix_timestamp;
    let new_rate = if now < staking_state.reward_end_time {
        let remaining_time = (staking_state.reward_end_time - now) as u64;
        let remaining_rewards = remaining_time
            .checked_mul(staking_state.reward_rate)
            .ok_or(error!(StakingError::Overflow))?;
        remaining_rewards
            .checked_add(amount)
            .ok_or(error!(StakingError::Overflow))?
            .checked_div(duration)
            .ok_or(error!(StakingError::Overflow))?
    } else {
        amount
            .checked_div(duration)
            .ok_or(error!(StakingError::Overflow))?
    };
    staking_state.reward_rate = new_rate;
    let total_distributable = new_rate
        .checked_mul(duration)
        .ok_or(error!(StakingError::Overflow))?;
    require!(
        ctx.accounts.reward_vault.amount >= total_distributable,
        StakingError::InsufficientRewardBalance
    );
    staking_state.last_update_time = now;
    staking_state.reward_end_time = now
        .checked_add(duration as i64)
        .ok_or(error!(StakingError::Overflow))?;
    emit!(RewardNotifiedEvent {
        amount,
        duration,
        new_rate,
        total_staked: staking_state.total_staked,
        timestamp: now,
    });
    msg!(
        "Reward notified: {} tokens over {} seconds = {} rate/sec",
        amount,
        duration,
        new_rate,
    );
    Ok(())
}
