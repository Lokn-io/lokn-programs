use anchor_lang::prelude::*;
pub mod error;
pub mod events;
pub mod instructions;
pub mod state;
use instructions::*;
use state::{ConfigUpdateParams, PurchaseOperation};
declare_id!("Lokn9TRTzgsbCt9b7FggGZ48jET7Y7ccH6qa3dLzNQB");
#[program]
pub mod lokn_commerce {
    use super::*;
    pub fn initialize(ctx: Context<Initialize>, staking_state: Pubkey) -> Result<()> {
        instructions::initialize::handler(ctx, staking_state)
    }
    pub fn purchase_vault(
        ctx: Context<PurchaseVault>,
        amount: u64,
        operation: PurchaseOperation,
    ) -> Result<()> {
        instructions::purchase::handler(ctx, amount, operation)
    }
    pub fn update_config(ctx: Context<UpdateConfig>, params: ConfigUpdateParams) -> Result<()> {
        instructions::update_config::handler(ctx, params)
    }
}
