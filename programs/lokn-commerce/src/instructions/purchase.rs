use crate::error::CommerceError;
use crate::events::PurchaseEvent;
use crate::state::{CommerceConfig, PurchaseOperation, MIN_PURCHASE_AMOUNT};
use anchor_lang::prelude::*;
use anchor_spl::token_interface::{
    self, BurnChecked, Mint, TokenAccount, TokenInterface, TransferChecked,
};
#[derive(Accounts)]
pub struct PurchaseVault<'info> {
    #[account(mut)]
    pub user: Signer<'info>,
    #[account(
        mut,
        seeds = [b"commerce_config"],
        bump = commerce_config.bump,
    )]
    pub commerce_config: Box<Account<'info, CommerceConfig>>,
    /// $LOKN token mint — needed for transfer_checked / burn_checked.
    #[account(
        mut,
        address = commerce_config.token_mint,
    )]
    pub token_mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(
        mut,
        constraint = user_token_account.mint == commerce_config.token_mint,
        constraint = user_token_account.owner == user.key(),
    )]
    pub user_token_account: Box<InterfaceAccount<'info, TokenAccount>>,
    /// Treasury token account (receives 50%).
    #[account(
        mut,
        address = commerce_config.treasury,
    )]
    pub treasury: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(
        mut,
        address = commerce_config.staking_reward_vault,
    )]
    pub staking_reward_vault: Box<InterfaceAccount<'info, TokenAccount>>,
    /// Staking program — only needed when staking_active = true for CPI.
    /// Validated against config to prevent passing a malicious program.
    /// CHECK: Validated against commerce_config.staking_program.
    #[account(
        address = commerce_config.staking_program,
    )]
    pub staking_program: UncheckedAccount<'info>,
    #[account(
        mut,
        address = commerce_config.staking_state,
    )]
    pub staking_state: UncheckedAccount<'info>,
    /// Token program — supports both Token and Token-2022.
    pub token_program: Interface<'info, TokenInterface>,
}
pub fn handler(
    ctx: Context<PurchaseVault>,
    amount: u64,
    operation: PurchaseOperation,
) -> Result<()> {
    let config = &mut ctx.accounts.commerce_config;
    let decimals = config.token_decimals;
    require!(!config.paused, CommerceError::Paused);
    require!(amount > 0, CommerceError::ZeroAmount);
    require!(amount >= MIN_PURCHASE_AMOUNT, CommerceError::AmountTooSmall);
    let (treasury_amount, staking_amount, burn_amount) = config
        .calculate_split(amount)
        .ok_or(error!(CommerceError::Overflow))?;
    let treasury_transfer = CpiContext::new(
        ctx.accounts.token_program.key(),
        TransferChecked {
            from: ctx.accounts.user_token_account.to_account_info(),
            to: ctx.accounts.treasury.to_account_info(),
            authority: ctx.accounts.user.to_account_info(),
            mint: ctx.accounts.token_mint.to_account_info(),
        },
    );
    token_interface::transfer_checked(treasury_transfer, treasury_amount, decimals)?;
    let staking_transfer = CpiContext::new(
        ctx.accounts.token_program.key(),
        TransferChecked {
            from: ctx.accounts.user_token_account.to_account_info(),
            to: ctx.accounts.staking_reward_vault.to_account_info(),
            authority: ctx.accounts.user.to_account_info(),
            mint: ctx.accounts.token_mint.to_account_info(),
        },
    );
    token_interface::transfer_checked(staking_transfer, staking_amount, decimals)?;
    if config.staking_active && staking_amount > 0 {
        let seeds = &[b"commerce_config".as_ref(), &[config.bump]];
        let signer_seeds = &[&seeds[..]];
        let cpi_accounts = lokn_staking::cpi::accounts::NotifyReward {
            authority: config.to_account_info(),
            staking_state: ctx.accounts.staking_state.to_account_info(),
            reward_vault: ctx.accounts.staking_reward_vault.to_account_info(),
        };
        let cpi_ctx = CpiContext::new_with_signer(
            ctx.accounts.staking_program.key(),
            cpi_accounts,
            signer_seeds,
        );
        lokn_staking::cpi::notify_reward(cpi_ctx, staking_amount, config.reward_duration)?;
    }
    let burn_ctx = CpiContext::new(
        ctx.accounts.token_program.key(),
        BurnChecked {
            mint: ctx.accounts.token_mint.to_account_info(),
            from: ctx.accounts.user_token_account.to_account_info(),
            authority: ctx.accounts.user.to_account_info(),
        },
    );
    token_interface::burn_checked(burn_ctx, burn_amount, decimals)?;
    let clock = Clock::get()?;
    config.total_purchases = config
        .total_purchases
        .checked_add(1)
        .ok_or(error!(CommerceError::Overflow))?;
    config.total_burned = config
        .total_burned
        .checked_add(burn_amount)
        .ok_or(error!(CommerceError::Overflow))?;
    config.total_revenue = config
        .total_revenue
        .checked_add(amount)
        .ok_or(error!(CommerceError::Overflow))?;
    emit!(PurchaseEvent {
        user: ctx.accounts.user.key(),
        amount,
        treasury_amount,
        staking_amount,
        burned_amount: burn_amount,
        operation,
        timestamp: clock.unix_timestamp,
    });
    msg!(
        "Purchase: {} tokens (treasury={}, staking={}, burned={}). CPI: {}",
        amount,
        treasury_amount,
        staking_amount,
        burn_amount,
        config.staking_active,
    );
    Ok(())
}
