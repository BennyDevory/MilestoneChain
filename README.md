# MilestoneChain

## Overview

MilestoneChain is a decentralized Web3 platform built on the Stacks blockchain using Clarity smart contracts. It enables milestone-based funding for real-world projects, where funds are escrowed and automatically released upon verifiable achievement of predefined milestones. This solves key problems in traditional freelancing, crowdfunding, and project management, such as:

- **Trust issues**: Clients or donors often withhold payments due to fear of non-delivery, while creators face delayed or withheld funds.
- **Dispute resolution**: Manual interventions lead to delays and biases.
- **Transparency and accountability**: Funds can be misused without clear tracking.
- **Inefficiency in verification**: Relying on centralized parties for milestone checks.

By leveraging smart contracts, MilestoneChain ensures funds are released only when milestones are met, verified by trusted oracles or community voting. It's ideal for freelance work (e.g., software development), open-source projects, humanitarian aid (e.g., building infrastructure in developing regions), or construction contracts. For example, a client funds a web app development project with milestones like "UI design complete" or "Backend deployed," and funds unlock automatically upon proof.

The platform uses STX (Stacks' native token) for funding, avoiding custom tokens for simplicity and security. All logic is implemented in Clarity, a secure, decidable language that prevents common vulnerabilities like reentrancy or infinite loops.

## Real-World Problems Solved

- **Freelancing and Gig Economy**: Reduces payment disputes by tying releases to deliverables, benefiting platforms like Upwork but in a decentralized way.
- **Crowdfunding**: Improves on Kickstarter by ensuring backers' funds are used as promised, with refunds if milestones fail.
- **Humanitarian Aid**: Ensures donations (e.g., for disaster relief) are released only upon evidence of impact, like photos/videos verified by oracles, combating corruption.
- **Supply Chain and Construction**: Funds release on shipment arrivals or phase completions, reducing financial risks in global trade.
- **Open-Source Development**: Bounties or grants unlock as code merges or features ship, incentivizing contributors.

This promotes global collaboration, lowers barriers for underserved creators, and builds trust through blockchain immutability.

## Architecture

MilestoneChain operates as a dApp where:
- Users register roles (Client, Freelancer, Verifier).
- Clients create projects with milestones and escrow funds.
- Freelancers submit proofs (e.g., IPFS links to evidence).
- Verifiers (oracles or DAOs) confirm achievements.
- Smart contracts handle escrow, releases, and disputes automatically.
- Frontend (not included here) could be built with React and Stacks.js for wallet integration.

The system is modular, with 6 core smart contracts interacting via contract calls. State is managed via maps and variables for efficiency. No Turing-complete features ensure predictability.

## Smart Contracts

The project consists of 6 solid Clarity smart contracts. Each is designed for modularity, with traits for interfaces where needed. Below is an overview, including purpose, key functions, and sample code snippets. Full deployment requires the Clarinet tool for testing on Stacks.

### 1. RegistryContract.clar
**Purpose**: Manages user registration, roles, and reputation. Ensures only verified users interact with the platform. Roles include Client, Freelancer, and Verifier (e.g., trusted third-parties).

**Key Functions**:
- `register-user`: Registers a principal with a role.
- `get-user-role`: Retrieves a user's role.
- `update-reputation`: Adjusts reputation based on project outcomes.

**Sample Code**:
```clarity
(define-map users principal { role: (string-ascii 20), reputation: uint })

(define-public (register-user (user principal) (role (string-ascii 20)))
  (map-set users user { role: role, reputation: u100 })
  (ok true)
)

(define-read-only (get-user-role (user principal))
  (match (map-get? users user)
    some-user (ok (get role some-user))
    none (err u404)
  )
)
```

### 2. ProjectContract.clar
**Purpose**: Handles project creation, milestone definitions, and status tracking. Each project is stored in a map, with milestones as a list of descriptions, deadlines, and fund percentages.

**Key Functions**:
- `create-project`: Creates a new project with milestones.
- `get-project-details`: Retrieves project info.
- `update-milestone-status`: Marks a milestone as pending review (called by Freelancer).

**Sample Code**:
```clarity
(define-map projects uint { owner: principal, milestones: (list 10 { desc: (string-ascii 100), percent: uint, deadline: uint, status: (string-ascii 20) }), total-funds: uint, current-milestone: uint })

(define-data-var project-counter uint u0)

(define-public (create-project (milestones (list 10 { desc: (string-ascii 100), percent: uint, deadline: uint })) (total-funds uint))
  (let ((project-id (var-get project-counter)))
    (map-set projects project-id { owner: tx-sender, milestones: milestones, total-funds: total-funds, current-milestone: u0, status: "active" })
    (var-set project-counter (+ project-id u1))
    (ok project-id)
  )
)

(define-read-only (get-project-details (project-id uint))
  (map-get? projects project-id)
)
```

### 3. EscrowContract.clar
**Purpose**: Manages fund escrow and partial releases. Funds are transferred to the contract and released in tranches based on milestone approvals. Uses STX transfers for payments.

**Key Functions**:
- `fund-project`: Escrows STX for a project.
- `release-funds`: Releases funds for a completed milestone (called by verifier).
- `refund`: Refunds remaining funds on project cancellation.

**Sample Code**:
```clarity
(define-map escrows uint { project-id: uint, balance: uint })

(define-public (fund-project (project-id uint) (amount uint))
  (try! (stx-transfer? amount tx-sender (as-contract tx-sender)))
  (map-set escrows project-id { project-id: project-id, balance: amount })
  (ok true)
)

(define-public (release-funds (project-id uint) (amount uint) (recipient principal))
  (as-contract
    (let ((escrow (unwrap! (map-get? escrows project-id) (err u404))))
      (try! (stx-transfer? amount tx-sender recipient))
      (map-set escrows project-id { project-id: project-id, balance: (- (get balance escrow) amount) })
      (ok true)
    )
  )
)
```

### 4. OracleContract.clar
**Purpose**: Integrates oracle-like verification for milestones. Verifiers submit proofs (e.g., IPFS hashes), and the contract checks consensus or single-verifier approval. This ensures real-world evidence ties to on-chain releases.

**Key Functions**:
- `submit-proof`: Freelancer submits evidence for a milestone.
- `verify-milestone`: Verifier approves or rejects.
- `get-verification-status`: Checks if milestone is verified.

**Sample Code**:
```clarity
(define-map verifications { project-id: uint, milestone-index: uint } { proof: (string-ascii 256), status: (string-ascii 20), verifier: principal })

(define-public (submit-proof (project-id uint) (milestone-index uint) (proof (string-ascii 256)))
  (map-set verifications { project-id: project-id, milestone-index: milestone-index } { proof: proof, status: "pending", verifier: 'SP000000000000000000002Q6VF78 })
  (ok true)
)

(define-public (verify-milestone (project-id uint) (milestone-index uint) (approved bool))
  (let ((key { project-id: project-id, milestone-index: milestone-index }))
    (match (map-get? verifications key)
      some-verif (begin
        (asserts! (is-eq tx-sender (get verifier some-verif)) (err u403))
        (map-set verifications key (merge some-verif { status: (if approved "approved" "rejected") }))
        (ok approved)
      )
      none (err u404)
    )
  )
)
```

### 5. DisputeContract.clar
**Purpose**: Handles disputes if milestones are contested. Uses a simple voting mechanism among registered verifiers or escalates to governance. Locks funds during disputes.

**Key Functions**:
- `raise-dispute`: Initiates a dispute on a milestone.
- `vote-on-dispute`: Verifiers vote.
- `resolve-dispute`: Finalizes based on votes and releases/refunds.

**Sample Code**:
```clarity
(define-map disputes { project-id: uint, milestone-index: uint } { votes-for: uint, votes-against: uint, status: (string-ascii 20) })

(define-public (raise-dispute (project-id uint) (milestone-index uint))
  (map-set disputes { project-id: project-id, milestone-index: milestone-index } { votes-for: u0, votes-against: u0, status: "open" })
  (ok true)
)

(define-public (vote-on-dispute (project-id uint) (milestone-index uint) (vote bool))
  (let ((key { project-id: project-id, milestone-index: milestone-index }))
    (match (map-get? disputes key)
      some-dispute (begin
        (map-set disputes key (merge some-dispute (if vote { votes-for: (+ (get votes-for some-dispute) u1) } { votes-against: (+ (get votes-against some-dispute) u1) })))
        (ok true)
      )
      none (err u404)
    )
  )
)
```

### 6. GovernanceContract.clar
**Purpose**: Provides DAO-like governance for platform upgrades, verifier approvals, and fee settings. Token holders (or STX stakers) vote on proposals.

**Key Functions**:
- `create-proposal`: Submits a governance proposal.
- `vote-on-proposal`: Votes yes/no.
- `execute-proposal`: Executes if passed (e.g., update contract vars).

**Sample Code**:
```clarity
(define-map proposals uint { description: (string-ascii 256), votes-yes: uint, votes-no: uint, end-block: uint, executed: bool })

(define-data-var proposal-counter uint u0)

(define-public (create-proposal (description (string-ascii 256)) (duration uint))
  (let ((prop-id (var-get proposal-counter)))
    (map-set proposals prop-id { description: description, votes-yes: u0, votes-no: u0, end-block: (+ block-height duration), executed: false })
    (var-set proposal-counter (+ prop-id u1))
    (ok prop-id)
  )
)

(define-public (vote-on-proposal (prop-id uint) (vote bool))
  (match (map-get? proposals prop-id)
    some-prop (if (< block-height (get end-block some-prop))
      (begin
        (map-set proposals prop-id (merge some-prop (if vote { votes-yes: (+ (get votes-yes some-prop) u1) } { votes-no: (+ (get votes-no some-prop) u1) })))
        (ok true)
      )
      (err u410)
    )
    none (err u404)
  )
)
```

## Installation and Deployment

1. **Prerequisites**: Install Clarinet (Stacks CLI) via `cargo install clarinet`.
2. **Setup**: Create a new project: `clarinet new milestone-chain`.
3. **Add Contracts**: Place the above `.clar` files in `contracts/`.
4. **Test**: Run `clarinet test` for unit tests (add your own based on snippets).
5. **Deploy**: Use Clarinet to deploy to Stacks testnet/mainnet. Configure `settings/Devnet.toml` for dependencies.
6. **Integration**: Build a frontend with Stacks.js to call these contracts (e.g., via `contract-call?`).

## Security Considerations

- Clarity's decidability prevents overflows/loops.
- Use principal checks for access control.
- Audit for edge cases like deadline misses or oracle failures.
- Funds are held in-contract, with STX transfers ensuring atomicity.

## Future Enhancements

- Integrate IPFS for proof storage.
- Add multi-verifier consensus.
- Support SIP-10 tokens for multi-currency.