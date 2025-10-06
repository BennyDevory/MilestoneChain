(define-constant ERR-NOT-AUTHORIZED u401)
(define-constant ERR-INVALID-PROJECT-ID u402)
(define-constant ERR-INSUFFICIENT-BALANCE u403)
(define-constant ERR-INVALID-AMOUNT u404)
(define-constant ERR-PROJECT-NOT-FOUND u405)
(define-constant ERR-ALREADY-FUNDED u406)
(define-constant ERR-ESCROW-LOCKED u407)
(define-constant ERR-ESCROW-EXPIRED u408)
(define-constant ERR-INVALID-RECIPIENT u409)
(define-constant ERR-FEE-TOO-HIGH u410)
(define-constant ERR-INVALID-LOCK-PERIOD u411)
(define-constant ERR-INVALID-FEE-RATE u412)
(define-constant ERR-MAX-ESCROWS-EXCEEDED u413)
(define-constant ERR-INVALID-STATUS u414)
(define-constant ERR-TRANSFER-FAILED u415)
(define-constant ERR-AUTHORITY-NOT-SET u416)
(define-constant ERR-INVALID-UPDATE u417)
(define-constant ERR-REFUND-NOT-ALLOWED u418)
(define-constant ERR-RELEASE-NOT-ALLOWED u419)
(define-constant ERR-INVALID-TIMESTAMP u420)

(define-data-var admin principal tx-sender)
(define-data-var platform-fee-rate uint u5)
(define-data-var max-escrows uint u10000)
(define-data-var escrow-counter uint u0)
(define-data-var authority-contract (optional principal) none)
(define-data-var min-lock-period uint u144)
(define-data-var max-lock-period uint u52560)

(define-map escrows uint 
  {
    project-id: uint,
    balance: uint,
    funded-by: principal,
    recipient: principal,
    lock-until: uint,
    fee-amount: uint,
    status: (string-ascii 20),
    timestamp: uint
  }
)

(define-map escrow-by-project uint uint)

(define-map escrow-updates uint 
  {
    updated-balance: uint,
    updated-lock-until: uint,
    updater: principal,
    update-timestamp: uint
  }
)

(define-read-only (get-escrow (escrow-id uint))
  (map-get? escrows escrow-id)
)

(define-read-only (get-escrow-by-project (project-id uint))
  (match (map-get? escrow-by-project project-id)
    escrow-id (get-escrow escrow-id)
    none none
  )
)

(define-read-only (get-escrow-updates (escrow-id uint))
  (map-get? escrow-updates escrow-id)
)

(define-read-only (get-admin)
  (var-get admin)
)

(define-read-only (get-platform-fee-rate)
  (var-get platform-fee-rate)
)

(define-read-only (is-escrow-active (escrow-id uint))
  (match (map-get? escrows escrow-id)
    escrow (is-eq (get status escrow) "active")
    false
  )
)

(define-private (validate-amount (amount uint))
  (if (> amount u0)
    (ok true)
    (err ERR-INVALID-AMOUNT)
  )
)

(define-private (validate-project-id (project-id uint))
  (if (> project-id u0)
    (ok true)
    (err ERR-INVALID-PROJECT-ID)
  )
)

(define-private (validate-recipient (recipient principal))
  (if (not (is-eq recipient tx-sender))
    (ok true)
    (err ERR-INVALID-RECIPIENT)
  )
)

(define-private (validate-lock-period (period uint))
  (if (and (>= period (var-get min-lock-period)) (<= period (var-get max-lock-period)))
    (ok true)
    (err ERR-INVALID-LOCK-PERIOD)
  )
)

(define-private (validate-fee-rate (rate uint))
  (if (<= rate u10)
    (ok true)
    (err ERR-INVALID-FEE-RATE)
  )
)

(define-private (validate-timestamp (ts uint))
  (if (>= ts block-height)
    (ok true)
    (err ERR-INVALID-TIMESTAMP)
  )
)

(define-private (validate-status (status (string-ascii 20)))
  (if (or (is-eq status "active") (is-eq status "released") (is-eq status "refunded") (is-eq status "expired"))
    (ok true)
    (err ERR-INVALID-STATUS)
  )
)

(define-private (calculate-fee (amount uint))
  (/ (* amount (var-get platform-fee-rate)) u100)
)

(define-public (set-authority-contract (contract-principal principal))
  (begin
    (asserts! (is-eq tx-sender (var-get admin)) (err ERR-NOT-AUTHORIZED))
    (var-set authority-contract (some contract-principal))
    (ok true)
  )
)

(define-public (set-platform-fee-rate (new-rate uint))
  (begin
    (asserts! (is-eq tx-sender (var-get admin)) (err ERR-NOT-AUTHORIZED))
    (try! (validate-fee-rate new-rate))
    (var-set platform-fee-rate new-rate)
    (ok true)
  )
)

(define-public (set-min-lock-period (new-min uint))
  (begin
    (asserts! (is-eq tx-sender (var-get admin)) (err ERR-NOT-AUTHORIZED))
    (asserts! (> new-min u0) (err ERR-INVALID-LOCK-PERIOD))
    (var-set min-lock-period new-min)
    (ok true)
  )
)

(define-public (set-max-lock-period (new-max uint))
  (begin
    (asserts! (is-eq tx-sender (var-get admin)) (err ERR-NOT-AUTHORIZED))
    (asserts! (> new-max (var-get min-lock-period)) (err ERR-INVALID-LOCK-PERIOD))
    (var-set max-lock-period new-max)
    (ok true)
  )
)

(define-public (fund-project (project-id uint) (amount uint) (recipient principal) (lock-period uint))
  (let (
    (escrow-id (var-get escrow-counter))
    (fee (calculate-fee amount))
    (net-amount (- amount fee))
    (lock-until (+ block-height lock-period))
    (authority (unwrap! (var-get authority-contract) (err ERR-AUTHORITY-NOT-SET)))
  )
    (asserts! (< escrow-id (var-get max-escrows)) (err ERR-MAX-ESCROWS-EXCEEDED))
    (try! (validate-project-id project-id))
    (try! (validate-amount amount))
    (try! (validate-recipient recipient))
    (try! (validate-lock-period lock-period))
    (asserts! (is-none (map-get? escrow-by-project project-id)) (err ERR-ALREADY-FUNDED))
    (try! (stx-transfer? fee tx-sender authority))
    (try! (stx-transfer? net-amount tx-sender (as-contract tx-sender)))
    (map-set escrows escrow-id 
      {
        project-id: project-id,
        balance: net-amount,
        funded-by: tx-sender,
        recipient: recipient,
        lock-until: lock-until,
        fee-amount: fee,
        status: "active",
        timestamp: block-height
      }
    )
    (map-set escrow-by-project project-id escrow-id)
    (var-set escrow-counter (+ escrow-id u1))
    (print { event: "project-funded", escrow-id: escrow-id, project-id: project-id, amount: amount })
    (ok escrow-id)
  )
)

(define-public (release-funds (escrow-id uint) (amount uint))
  (as-contract
    (let (
      (escrow (unwrap! (map-get? escrows escrow-id) (err ERR-PROJECT-NOT-FOUND)))
      (current-balance (get balance escrow))
      (lock-until (get lock-until escrow))
      (recipient (get recipient escrow))
    )
      (asserts! (is-eq (get status escrow) "active") (err ERR-INVALID-STATUS))
      (asserts! (>= block-height lock-until) (err ERR-ESCROW-LOCKED))
      (asserts! (<= amount current-balance) (err ERR-INSUFFICIENT-BALANCE))
      (try! (stx-transfer? amount tx-sender recipient))
      (let ((new-balance (- current-balance amount)))
        (map-set escrows escrow-id (merge escrow { balance: new-balance, timestamp: block-height }))
        (if (is-eq new-balance u0)
          (map-set escrows escrow-id (merge escrow { status: "released" }))
          true
        )
      )
      (map-set escrow-updates escrow-id 
        {
          updated-balance: (- current-balance amount),
          updated-lock-until: lock-until,
          updater: tx-sender,
          update-timestamp: block-height
        }
      )
      (print { event: "funds-released", escrow-id: escrow-id, amount: amount })
      (ok true)
    )
  )
)

(define-public (refund (escrow-id uint))
  (as-contract
    (let (
      (escrow (unwrap! (map-get? escrows escrow-id) (err ERR-PROJECT-NOT-FOUND)))
      (balance (get balance escrow))
      (funded-by (get funded-by escrow))
      (lock-until (get lock-until escrow))
    )
      (asserts! (is-eq tx-sender (get admin)) (err ERR-NOT-AUTHORIZED))
      (asserts! (is-eq (get status escrow) "active") (err ERR-INVALID-STATUS))
      (asserts! (> block-height (+ lock-until (var-get max-lock-period))) (err ERR-REFUND-NOT-ALLOWED))
      (try! (stx-transfer? balance tx-sender funded-by))
      (map-set escrows escrow-id (merge escrow { balance: u0, status: "refunded", timestamp: block-height }))
      (print { event: "escrow-refunded", escrow-id: escrow-id, amount: balance })
      (ok true)
    )
  )
)

(define-public (expire-escrow (escrow-id uint))
  (let (
    (escrow (unwrap! (map-get? escrows escrow-id) (err ERR-PROJECT-NOT-FOUND)))
    (lock-until (get lock-until escrow))
  )
    (asserts! (is-eq tx-sender (var-get admin)) (err ERR-NOT-AUTHORIZED))
    (asserts! (> block-height lock-until) (err ERR-ESCROW-LOCKED))
    (map-set escrows escrow-id (merge escrow { status: "expired", timestamp: block-height }))
    (print { event: "escrow-expired", escrow-id: escrow-id })
    (ok true)
  )
)

(define-public (update-lock-period (escrow-id uint) (new-lock-period uint))
  (let (
    (escrow (unwrap! (map-get? escrows escrow-id) (err ERR-PROJECT-NOT-FOUND)))
    (new-lock-until (+ block-height new-lock-period))
  )
    (asserts! (is-eq tx-sender (get funded-by escrow)) (err ERR-NOT-AUTHORIZED))
    (asserts! (is-eq (get status escrow) "active") (err ERR-INVALID-STATUS))
    (try! (validate-lock-period new-lock-period))
    (map-set escrows escrow-id (merge escrow { lock-until: new-lock-until, timestamp: block-height }))
    (map-set escrow-updates escrow-id 
      {
        updated-balance: (get balance escrow),
        updated-lock-until: new-lock-until,
        updater: tx-sender,
        update-timestamp: block-height
      }
    )
    (print { event: "lock-period-updated", escrow-id: escrow-id, new-lock-until: new-lock-until })
    (ok true)
  )
)

(define-public (get-escrow-count)
  (ok (var-get escrow-counter))
)