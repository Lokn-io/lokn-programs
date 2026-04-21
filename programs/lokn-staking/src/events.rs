use anchor_lang::prelude::*;
#[event]
pub struct StakeEvent {
    pub user: Pubkey,
    pub position_index: u32,
    pub amount: u64,
    pub lock_duration: u64,
    pub multiplier_bps: u16,
    pub timestamp: i64,
}
#[event]
pub struct UnstakeEvent {
    pub user: Pubkey,
    pub position_index: u32,
    pub amount: u64,
    pub remaining_stake: u64,
    pub claimed_rewards: u64,
    pub timestamp: i64,
}
#[event]
pub struct ClaimEvent {
    pub user: Pubkey,
    pub position_index: u32,
    pub amount: u64,
    pub timestamp: i64,
}
#[event]
pub struct RewardNotifiedEvent {
    pub amount: u64,
    pub duration: u64,
    pub new_rate: u64,
    pub total_staked: u64,
    pub timestamp: i64,
}
#[event]
pub struct NotifierSetEvent {
    pub old_notifier: Pubkey,
    pub new_notifier: Pubkey,
    pub timestamp: i64,
}
#[event]
pub struct StakingConfigUpdatedEvent {
    pub admin: Pubkey,
    pub timestamp: i64,
}
#[event]
pub struct PositionClosedEvent {
    pub user: Pubkey,
    pub position_index: u32,
    pub timestamp: i64,
}
