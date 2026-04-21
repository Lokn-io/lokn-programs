use crate::error::StakingError;
use crate::events::PositionClosedEvent;
use crate::state::*;
use anchor_lang::prelude::*;
#[derive(Accounts)]
#[instruction(position_index: u32)]
pub struct ClosePosition<'info> {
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
        close = user,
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
}
pub fn handler(ctx: Context<ClosePosition>, _position_index: u32) -> Result<()> {
    let staking_state = &mut ctx.accounts.staking_state;
    let position = &mut ctx.accounts.stake_position;
    let clock = Clock::get()?;
    staking_state.update_reward_index(clock.unix_timestamp)?;
    position.update_rewards(staking_state.reward_per_token_stored)?;
    require!(
        position.staked_amount == 0 && position.pending_rewards == 0,
        StakingError::PositionNotEmpty
    );
    emit!(PositionClosedEvent {
        user: ctx.accounts.user.key(),
        position_index: _position_index,
        timestamp: clock.unix_timestamp,
    });
    msg!(
        "Position #{} closed. Rent returned to user.",
        _position_index,
    );
    Ok(())
}
