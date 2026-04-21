# Lokn Protocol Programs

This repository contains the Anchor-based Solana smart contracts for the Lokn Protocol, split into two primary components: **Commerce** and **Staking**.

## Architecture Overview

The protocol is designed as a composite system where commerce activity drives value capture, which is subsequently distributed to stakers.

### Lokn Commerce (`lokn-commerce`)

The Commerce program is responsible for handling revenue-generating activities within the Lokn ecosystem. 
It facilitates user purchases and ensures the incoming value is trustlessly distributed according to protocol rules. 

Key features:
* **Atomic Triple-Split**: Revenue from purchases is automatically broken down and transferred in a single atomic transaction:
  * 50% routed to the Protocol Treasury
  * 40% routed to the Staking Reward Vault
  * 10% routed to SPL Token Burn (deflationary mechanism)
* **CPI Integration**: When staking is active, the Commerce program performs a Cross-Program Invocation (CPI) into the Staking program to notify it of freshly deposited rewards, triggering proportional distribution.

### Lokn Staking (`lokn-staking`)

The Staking program manages user deposits of `$LOKN` tokens, locking mechanisms, and the distribution of rewards accumulated from commerce activity.

Key features:
* **Time-Locked Positions**: Users can deposit `$LOKN` into time-locked positions to be eligible for rewards.
* **Reward Distribution**: Receives notifications of new rewards from the Commerce program and distributes them proportionally among active stakers based on a unified reward epoch.
* **Phase-Driven Authorization**: Implements strict authorization rules (Admin vs. Commerce PDA) to transition from manual reward feeding to autonomous steady-state operation.

## Prerequisites

To audit, build, and test the contracts, you must have the required toolchain installed:

- Rust
- Solana CLI (`v3.1.13` or compatible)
- Anchor CLI (`v1.0.0` or compatible)
- Node.js & npm/yarn/pnpm

## Setup & Build

1. Clone the repository and install dependencies for the test suite:
   ```bash
   npm install
   ```

2. Build the Anchor programs:
   ```bash
   anchor build
   ```

## Testing

The repository contains a comprehensive TypeScript test suite utilizing `solana-bankrun` for fast, lightweight testing execution. 

Run the test suite:
```bash
anchor test
```

## Security & Auditing

These contracts are provided for public audit. Please review the implementation within `programs/lokn-commerce/src` and `programs/lokn-staking/src`.

Key areas of interest for auditors:
- **CPI Safety**: Verification of the CPI from Commerce to Staking via `notify_reward`.
- **Math Precision**: Verification of the exact integer math across the atomic triple-split module and the reward distribution logic.
- **Access Control**: Proper authorization checks on configuration updates and admin functionalities.
