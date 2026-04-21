use anchor_lang::prelude::*;
pub const MIN_PURCHASE_AMOUNT: u64 = 1_000;
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug)]
pub enum PurchaseOperation {
    BasicVault,
    PremiumVault,
    StorageUpgrade,
    EncryptService,
}
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Debug)]
pub struct ConfigUpdateParams {
    pub new_treasury: Option<Pubkey>,
    pub new_staking_reward_vault: Option<Pubkey>,
    pub new_staking_program: Option<Pubkey>,
    pub new_staking_state: Option<Pubkey>,
    pub new_treasury_bps: Option<u16>,
    pub new_staking_bps: Option<u16>,
    pub new_burn_bps: Option<u16>,
    pub new_reward_duration: Option<u64>,
    pub new_staking_active: Option<bool>,
    pub new_paused: Option<bool>,
    pub new_admin: Option<Pubkey>,
}
#[account]
#[derive(Debug)]
pub struct CommerceConfig {
    pub admin: Pubkey,
    pub token_mint: Pubkey,
    pub treasury: Pubkey,
    pub staking_reward_vault: Pubkey,
    pub staking_program: Pubkey,
    pub staking_state: Pubkey,
    pub treasury_bps: u16,
    pub staking_bps: u16,
    pub burn_bps: u16,
    pub reward_duration: u64,
    pub total_purchases: u64,
    pub total_burned: u64,
    pub total_revenue: u64,
    pub staking_active: bool,
    pub paused: bool,
    pub bump: u8,
    pub token_decimals: u8,
}
impl CommerceConfig {
    pub const SIZE: usize =
        8 + 32 + 32 + 32 + 32 + 32 + 32 + 2 + 2 + 2 + 8 + 8 + 8 + 8 + 1 + 1 + 1 + 1;
    pub fn validate_splits(&self) -> bool {
        (self.treasury_bps as u32) + (self.staking_bps as u32) + (self.burn_bps as u32) == 10_000
    }
    pub fn calculate_split(&self, amount: u64) -> Option<(u64, u64, u64)> {
        let treasury_amount = (amount as u128)
            .checked_mul(self.treasury_bps as u128)?
            .checked_div(10_000)? as u64;
        let staking_amount = (amount as u128)
            .checked_mul(self.staking_bps as u128)?
            .checked_div(10_000)? as u64;
        let burn_amount = amount
            .checked_sub(treasury_amount)?
            .checked_sub(staking_amount)?;
        Some((treasury_amount, staking_amount, burn_amount))
    }
}
