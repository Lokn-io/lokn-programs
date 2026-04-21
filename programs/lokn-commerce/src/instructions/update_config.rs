use crate::error::CommerceError;
use crate::events::ConfigUpdatedEvent;
use crate::state::{CommerceConfig, ConfigUpdateParams};
use anchor_lang::prelude::*;
#[derive(Accounts)]
pub struct UpdateConfig<'info> {
    #[account(
        mut,
        seeds = [b"commerce_config"],
        bump = commerce_config.bump,
        has_one = admin @ CommerceError::Unauthorized,
    )]
    pub commerce_config: Account<'info, CommerceConfig>,
    pub admin: Signer<'info>,
}
pub fn handler(ctx: Context<UpdateConfig>, params: ConfigUpdateParams) -> Result<()> {
    let config = &mut ctx.accounts.commerce_config;
    let remaining = &ctx.remaining_accounts;
    let mut remaining_idx: usize = 0;
    let validate_token_account_mint =
        |account: &AccountInfo, expected_mint: &Pubkey| -> Result<()> {
            let data = account.try_borrow_data()?;
            require!(data.len() >= 72, CommerceError::InvalidTokenAccount);
            let mint_bytes: [u8; 32] = data[0..32]
                .try_into()
                .map_err(|_| error!(CommerceError::InvalidTokenAccount))?;
            let account_mint = Pubkey::new_from_array(mint_bytes);
            require!(
                account_mint == *expected_mint,
                CommerceError::InvalidTokenAccount
            );
            Ok(())
        };
    if let Some(treasury) = params.new_treasury {
        require!(
            remaining_idx < remaining.len(),
            CommerceError::MissingValidationAccount
        );
        validate_token_account_mint(&remaining[remaining_idx], &config.token_mint)?;
        require!(
            remaining[remaining_idx].key() == treasury,
            CommerceError::InvalidTokenAccount
        );
        remaining_idx += 1;
        config.treasury = treasury;
    }
    if let Some(vault) = params.new_staking_reward_vault {
        require!(
            remaining_idx < remaining.len(),
            CommerceError::MissingValidationAccount
        );
        validate_token_account_mint(&remaining[remaining_idx], &config.token_mint)?;
        require!(
            remaining[remaining_idx].key() == vault,
            CommerceError::InvalidTokenAccount
        );
        remaining_idx += 1;
        config.staking_reward_vault = vault;
    }
    if let Some(program) = params.new_staking_program {
        require!(
            remaining_idx < remaining.len(),
            CommerceError::MissingValidationAccount
        );
        require!(
            remaining[remaining_idx].key() == program,
            CommerceError::InvalidTokenAccount
        );
        require!(
            remaining[remaining_idx].executable,
            CommerceError::InvalidTokenAccount
        );
        #[allow(unused_assignments)]
        {
            remaining_idx += 1;
        }
        config.staking_program = program;
    }
    if let Some(state) = params.new_staking_state {
        config.staking_state = state;
    }
    if let Some(duration) = params.new_reward_duration {
        require!(duration > 0, CommerceError::ZeroAmount);
        config.reward_duration = duration;
    }
    if let Some(active) = params.new_staking_active {
        config.staking_active = active;
    }
    if let Some(paused) = params.new_paused {
        config.paused = paused;
    }
    if let Some(admin) = params.new_admin {
        config.admin = admin;
    }
    if params.new_treasury_bps.is_some()
        || params.new_staking_bps.is_some()
        || params.new_burn_bps.is_some()
    {
        require!(
            params.new_treasury_bps.is_some()
                && params.new_staking_bps.is_some()
                && params.new_burn_bps.is_some(),
            CommerceError::InvalidSplitRatios
        );
        if let Some(tbps) = params.new_treasury_bps {
            config.treasury_bps = tbps;
        }
        if let Some(sbps) = params.new_staking_bps {
            config.staking_bps = sbps;
        }
        if let Some(bbps) = params.new_burn_bps {
            config.burn_bps = bbps;
        }
        require!(config.validate_splits(), CommerceError::InvalidSplitRatios);
    }
    let clock = Clock::get()?;
    emit!(ConfigUpdatedEvent {
        admin: ctx.accounts.admin.key(),
        timestamp: clock.unix_timestamp,
    });
    msg!(
        "Commerce config updated by admin: {}",
        ctx.accounts.admin.key()
    );
    Ok(())
}
