use crate::state::PurchaseOperation;
use anchor_lang::prelude::*;
#[event]
pub struct PurchaseEvent {
    pub user: Pubkey,
    pub amount: u64,
    pub treasury_amount: u64,
    pub staking_amount: u64,
    pub burned_amount: u64,
    pub operation: PurchaseOperation,
    pub timestamp: i64,
}
#[event]
pub struct ConfigUpdatedEvent {
    pub admin: Pubkey,
    pub timestamp: i64,
}
