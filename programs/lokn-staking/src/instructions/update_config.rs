use crate::error::StakingError;
use crate::events::StakingConfigUpdatedEvent;
use crate::state::StakingState;
use anchor_lang::prelude::*;
#[derive(Accounts)]
pub struct UpdateStakingConfig<'info> {
    #[account(
        constraint = admin.key() == staking_state.admin @ StakingError::Unauthorized,
    )]
    pub admin: Signer<'info>,
    #[account(
        mut,
        seeds = [b"staking_state"],
        bump = staking_state.bump,
    )]
    pub staking_state: Account<'info, StakingState>,
}
pub fn handler(
    ctx: Context<UpdateStakingConfig>,
    new_admin: Option<Pubkey>,
    paused: Option<bool>,
) -> Result<()> {
    let state = &mut ctx.accounts.staking_state;
    if let Some(admin) = new_admin {
        msg!("Admin transferred: {} → {}", state.admin, admin);
        state.admin = admin;
    }
    if let Some(p) = paused {
        msg!("Paused state changed: {} → {}", state.paused, p);
        state.paused = p;
    }
    let clock = Clock::get()?;
    emit!(StakingConfigUpdatedEvent {
        admin: ctx.accounts.admin.key(),
        timestamp: clock.unix_timestamp,
    });
    Ok(())
}
