use anchor_lang::prelude::*;
pub const PRECISION: u128 = 1_000_000_000_000_000;
pub const MAX_POSITIONS_PER_USER: u32 = 20;
pub const MIN_STAKE_AMOUNT: u64 = 10_000_000;
pub const LOCK_30_DAYS: u64 = 2_592_000;
pub const LOCK_90_DAYS: u64 = 7_776_000;
pub const LOCK_365_DAYS: u64 = 31_536_000;
pub const MULTIPLIER_30_DAYS: u16 = 10_000;
pub const MULTIPLIER_90_DAYS: u16 = 20_000;
pub const MULTIPLIER_365_DAYS: u16 = 40_000;
pub fn multiplier_for_duration(lock_duration: u64) -> Option<u16> {
    match lock_duration {
        LOCK_30_DAYS => Some(MULTIPLIER_30_DAYS),
        LOCK_90_DAYS => Some(MULTIPLIER_90_DAYS),
        LOCK_365_DAYS => Some(MULTIPLIER_365_DAYS),
        _ => None,
    }
}
pub fn calculate_weighted_amount(amount: u64, multiplier_bps: u16) -> Option<u128> {
    (amount as u128)
        .checked_mul(multiplier_bps as u128)?
        .checked_div(10_000)
}
#[account]
#[derive(Debug)]
pub struct StakingState {
    pub admin: Pubkey,
    pub token_mint: Pubkey,
    pub reward_vault: Pubkey,
    pub stake_vault: Pubkey,
    pub notifier: Pubkey,
    pub total_staked: u64,
    pub total_weighted_stake: u128,
    pub reward_per_token_stored: u128,
    pub reward_rate: u64,
    pub last_update_time: i64,
    pub reward_end_time: i64,
    pub total_rewards_distributed: u64,
    pub paused: bool,
    pub bump: u8,
    pub reward_vault_bump: u8,
    pub stake_vault_bump: u8,
    pub token_decimals: u8,
}
impl StakingState {
    pub const SIZE: usize =
        8 + 32 + 32 + 32 + 32 + 32 + 8 + 16 + 16 + 8 + 8 + 8 + 8 + 1 + 1 + 1 + 1 + 1;
    pub fn update_reward_index(&mut self, current_time: i64) -> Result<()> {
        if self.total_weighted_stake == 0 {
            self.last_update_time = current_time;
            return Ok(());
        }
        let applicable_time = current_time.min(self.reward_end_time);
        let elapsed = applicable_time
            .checked_sub(self.last_update_time)
            .unwrap_or(0);
        if elapsed > 0 {
            let reward_accrued = (elapsed as u128)
                .checked_mul(self.reward_rate as u128)
                .ok_or(error!(crate::error::StakingError::Overflow))?
                .checked_mul(PRECISION)
                .ok_or(error!(crate::error::StakingError::Overflow))?
                .checked_div(self.total_weighted_stake)
                .ok_or(error!(crate::error::StakingError::Overflow))?;
            self.reward_per_token_stored = self
                .reward_per_token_stored
                .checked_add(reward_accrued)
                .ok_or(error!(crate::error::StakingError::Overflow))?;
        }
        self.last_update_time = current_time;
        Ok(())
    }
}
#[account]
#[derive(Debug)]
pub struct UserStakeInfo {
    pub user: Pubkey,
    pub position_count: u32,
    pub active_positions: u32,
    pub bump: u8,
}
impl UserStakeInfo {
    pub const SIZE: usize = 8 + 32 + 4 + 4 + 1;
}
#[account]
#[derive(Debug)]
pub struct StakePosition {
    pub user: Pubkey,
    pub staking_state: Pubkey,
    pub position_index: u32,
    pub staked_amount: u64,
    pub weighted_amount: u128,
    pub reward_debt: u128,
    pub pending_rewards: u64,
    pub lock_end_time: i64,
    pub lock_duration: u64,
    pub multiplier_bps: u16,
    pub is_active: bool,
    pub bump: u8,
}
impl StakePosition {
    pub const SIZE: usize = 8 + 32 + 32 + 4 + 8 + 16 + 16 + 8 + 8 + 8 + 2 + 1 + 1;
    pub fn update_rewards(&mut self, current_reward_per_token: u128) -> Result<()> {
        if self.weighted_amount > 0 {
            let delta = current_reward_per_token
                .checked_sub(self.reward_debt)
                .unwrap_or(0);
            let newly_accrued = self
                .weighted_amount
                .checked_mul(delta)
                .ok_or(error!(crate::error::StakingError::Overflow))?
                .checked_div(PRECISION)
                .ok_or(error!(crate::error::StakingError::Overflow))?;
            self.pending_rewards = self
                .pending_rewards
                .checked_add(
                    u64::try_from(newly_accrued)
                        .map_err(|_| error!(crate::error::StakingError::Overflow))?,
                )
                .ok_or(error!(crate::error::StakingError::Overflow))?;
        }
        self.reward_debt = current_reward_per_token;
        Ok(())
    }
}
