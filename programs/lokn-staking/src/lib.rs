use anchor_lang::prelude::*;
pub mod error;
pub mod events;
pub mod instructions;
pub mod state;
use instructions::*;
declare_id!("Lokn14P9hQQK5ZwQmGXPpra2PmVuboxRMY9tHJPjxWv");
#[program]
pub mod lokn_staking {
    use super::*;
    pub fn initialize(ctx: Context<Initialize>) -> Result<()> {
        instructions::initialize::handler(ctx)
    }
    pub fn set_notifier(ctx: Context<SetNotifier>, notifier: Pubkey) -> Result<()> {
        instructions::set_notifier::handler(ctx, notifier)
    }
    pub fn stake(ctx: Context<Stake>, amount: u64, lock_duration: u64) -> Result<()> {
        instructions::stake::handler(ctx, amount, lock_duration)
    }
    pub fn unstake(ctx: Context<Unstake>, position_index: u32, amount: u64) -> Result<()> {
        instructions::unstake::handler(ctx, position_index, amount)
    }
    pub fn claim(ctx: Context<Claim>, position_index: u32) -> Result<()> {
        instructions::claim::handler(ctx, position_index)
    }
    pub fn notify_reward(ctx: Context<NotifyReward>, amount: u64, duration: u64) -> Result<()> {
        instructions::notify_reward::handler(ctx, amount, duration)
    }
    pub fn close_position(ctx: Context<ClosePosition>, position_index: u32) -> Result<()> {
        instructions::close_position::handler(ctx, position_index)
    }
    pub fn update_staking_config(
        ctx: Context<UpdateStakingConfig>,
        new_admin: Option<Pubkey>,
        paused: Option<bool>,
    ) -> Result<()> {
        instructions::update_config::handler(ctx, new_admin, paused)
    }
}
