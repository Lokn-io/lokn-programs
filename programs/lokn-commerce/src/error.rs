use anchor_lang::prelude::*;
#[error_code]
pub enum CommerceError {
    #[msg("Program is paused")]
    Paused,
    #[msg("Invalid split ratios: treasury_bps + staking_bps + burn_bps must equal 10000")]
    InvalidSplitRatios,
    #[msg("Purchase amount must be greater than zero")]
    ZeroAmount,
    #[msg("Purchase amount below minimum threshold")]
    AmountTooSmall,
    #[msg("Unauthorized: caller is not admin")]
    Unauthorized,
    #[msg("Arithmetic overflow")]
    Overflow,
    #[msg("Operation not yet supported")]
    OperationNotSupported,
    #[msg("Invalid token account: wrong mint or does not exist")]
    InvalidTokenAccount,
    #[msg(
        "Missing validation account: pass new treasury/vault token account as remaining_account"
    )]
    MissingValidationAccount,
}
