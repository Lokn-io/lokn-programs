use anchor_lang::prelude::*;
#[error_code]
pub enum StakingError {
    #[msg("Program is paused")]
    Paused,
    #[msg("Amount must be greater than zero")]
    ZeroAmount,
    #[msg("Stake amount below minimum threshold (10 $LOKN)")]
    AmountTooSmall,
    #[msg("Invalid lock duration. Must be 30 days (2592000s), 90 days (7776000s), or 365 days (31536000s)")]
    InvalidLockDuration,
    #[msg("Tokens are still locked. Wait until lock period expires to unstake")]
    StillLocked,
    #[msg("Insufficient staked balance for this unstake amount")]
    InsufficientBalance,
    #[msg("No rewards to claim")]
    NoRewards,
    #[msg("Arithmetic overflow in reward calculation")]
    Overflow,
    #[msg("Unauthorized: caller is not admin or authorized notifier")]
    Unauthorized,
    #[msg("Position is not active (already fully unstaked)")]
    PositionNotActive,
    #[msg("Cannot close position: still has staked tokens or unclaimed rewards")]
    PositionNotEmpty,
    #[msg("Maximum positions reached (20). Close an empty position before opening a new one")]
    MaxPositionsReached,
    #[msg("No $LOKN token account found. Buy or receive any amount of $LOKN to create your token account, then try again")]
    TokenAccountNotFound,
    #[msg("Reward duration must be greater than zero")]
    ZeroRewardDuration,
    #[msg("Reward vault balance insufficient for the configured reward rate and duration")]
    InsufficientRewardBalance,
}
