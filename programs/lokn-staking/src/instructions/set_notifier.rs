use crate::error::StakingError;
use crate::events::NotifierSetEvent;
use crate::state::StakingState;
use anchor_lang::prelude::*;
#[derive(Accounts)]
pub struct SetNotifier<'info> {
    #[account(
        mut,
        seeds = [b"staking_state"],
        bump = staking_state.bump,
        has_one = admin @ StakingError::Unauthorized,
    )]
    pub staking_state: Account<'info, StakingState>,
    pub admin: Signer<'info>,
}
pub fn handler(ctx: Context<SetNotifier>, notifier: Pubkey) -> Result<()> {
    let state = &mut ctx.accounts.staking_state;
    let old_notifier = state.notifier;
    state.notifier = notifier;
    let clock = Clock::get()?;
    emit!(NotifierSetEvent {
        old_notifier,
        new_notifier: notifier,
        timestamp: clock.unix_timestamp,
    });
    msg!("Notifier set to: {}", notifier);
    Ok(())
}
