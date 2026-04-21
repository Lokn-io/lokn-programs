use crate::state::CommerceConfig;
use anchor_lang::prelude::*;
use anchor_spl::token_interface::{Mint, TokenAccount, TokenInterface};
#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    pub token_mint: InterfaceAccount<'info, Mint>,
    /// CommerceConfig PDA — created here.
    #[account(
        init,
        payer = admin,
        space = CommerceConfig::SIZE,
        seeds = [b"commerce_config"],
        bump,
    )]
    pub commerce_config: Account<'info, CommerceConfig>,
    #[account(
        constraint = treasury.mint == token_mint.key(),
    )]
    pub treasury: InterfaceAccount<'info, TokenAccount>,
    /// Staking program's reward_vault token account.
    #[account(
        constraint = staking_reward_vault.mint == token_mint.key(),
    )]
    pub staking_reward_vault: InterfaceAccount<'info, TokenAccount>,
    /// Staking program — validated as executable to prevent misconfiguration.
    /// CHECK: Validated as executable program account.
    #[account(executable)]
    pub staking_program_account: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
    /// Token program — supports both Token and Token-2022.
    pub token_program: Interface<'info, TokenInterface>,
}
pub fn handler(ctx: Context<Initialize>, staking_state: Pubkey) -> Result<()> {
    let config = &mut ctx.accounts.commerce_config;
    config.admin = ctx.accounts.admin.key();
    config.token_mint = ctx.accounts.token_mint.key();
    config.treasury = ctx.accounts.treasury.key();
    config.staking_reward_vault = ctx.accounts.staking_reward_vault.key();
    config.staking_program = ctx.accounts.staking_program_account.key();
    config.staking_state = staking_state;
    config.treasury_bps = 5_000;
    config.staking_bps = 4_000;
    config.burn_bps = 1_000;
    config.reward_duration = 604_800;
    config.total_purchases = 0;
    config.total_burned = 0;
    config.total_revenue = 0;
    config.staking_active = false;
    config.paused = false;
    config.bump = ctx.bumps.commerce_config;
    config.token_decimals = ctx.accounts.token_mint.decimals;
    msg!(
        "Commerce program initialized. Admin: {}, Treasury: {}, Staking active: false (accumulation mode)",
        config.admin,
        config.treasury,
    );
    Ok(())
}
