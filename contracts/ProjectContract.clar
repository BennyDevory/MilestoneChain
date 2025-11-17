(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-INVALID-MILESTONE-DESC u101)
(define-constant ERR-INVALID-MILESTONE-PERCENT u102)
(define-constant ERR-INVALID-MILESTONE-DEADLINE u103)
(define-constant ERR-INVALID-MILESTONE-STATUS u104)
(define-constant ERR-INVALID-TOTAL-FUNDS u105)
(define-constant ERR-INVALID-CURRENT-MILESTONE u106)
(define-constant ERR-PROJECT-ALREADY-EXISTS u107)
(define-constant ERR-PROJECT-NOT-FOUND u108)
(define-constant ERR-INVALID-TIMESTAMP u109)
(define-constant ERR-INVALID-PROJECT-TYPE u110)
(define-constant ERR-INVALID-OWNER u111)
(define-constant ERR-INVALID-MAX-MILESTONES u112)
(define-constant ERR-INVALID-PROJECT-NAME u113)
(define-constant ERR-MAX-PROJECTS-EXCEEDED u114)
(define-constant ERR-INVALID-UPDATE-PARAM u115)
(define-constant ERR-INVALID-PROJECT-STATUS u116)
(define-constant ERR-INVALID-FUND-AMOUNT u117)
(define-constant ERR-INVALID-MILESTONE-INDEX u118)
(define-constant ERR-MILESTONES-PERCENT-SUM u119)

(define-data-var next-project-id uint u0)
(define-data-var max-projects uint u500)
(define-data-var creation-fee uint u500)
(define-data-var authority-contract (optional principal) none)

(define-map projects
  uint
  {
    name: (string-utf8 100),
    owner: principal,
    milestones: (list 10 { desc: (string-utf8 100), percent: uint, deadline: uint, status: (string-utf8 20) }),
    total-funds: uint,
    current-milestone: uint,
    timestamp: uint,
    project-type: (string-utf8 50),
    status: (string-utf8 20),
    max-milestones: uint
  }
)

(define-map projects-by-name
  (string-utf8 100)
  uint
)

(define-map project-updates
  uint
  {
    update-name: (string-utf8 100),
    update-milestones: (list 10 { desc: (string-utf8 100), percent: uint, deadline: uint, status: (string-utf8 20) }),
    update-timestamp: uint,
    updater: principal
  }
)

(define-read-only (get-project (id uint))
  (map-get? projects id)
)

(define-read-only (get-project-updates (id uint))
  (map-get? project-updates id)
)

(define-read-only (is-project-registered (name (string-utf8 100)))
  (is-some (map-get? projects-by-name name))
)

(define-private (validate-name (name (string-utf8 100)))
  (if (and (> (len name) u0) (<= (len name) u100))
      (ok true)
      (err ERR-INVALID-PROJECT-NAME))
)

(define-private (validate-milestone-desc (desc (string-utf8 100)))
  (if (and (> (len desc) u0) (<= (len desc) u100))
      (ok true)
      (err ERR-INVALID-MILESTONE-DESC))
)

(define-private (validate-milestone-percent (percent uint))
  (if (and (> percent u0) (<= percent u100))
      (ok true)
      (err ERR-INVALID-MILESTONE-PERCENT))
)

(define-private (validate-milestone-deadline (deadline uint))
  (if (> deadline block-height)
      (ok true)
      (err ERR-INVALID-MILESTONE-DEADLINE))
)

(define-private (validate-milestone-status (status (string-utf8 20)))
  (if (or (is-eq status "pending") (is-eq status "approved") (is-eq status "rejected"))
      (ok true)
      (err ERR-INVALID-MILESTONE-STATUS))
)

(define-private (validate-total-funds (funds uint))
  (if (> funds u0)
      (ok true)
      (err ERR-INVALID-TOTAL-FUNDS))
)

(define-private (validate-current-milestone (milestone uint))
  (if (<= milestone u10)
      (ok true)
      (err ERR-INVALID-CURRENT-MILESTONE))
)

(define-private (validate-project-type (ptype (string-utf8 50)))
  (if (or (is-eq ptype "freelance") (is-eq ptype "crowdfund") (is-eq ptype "development"))
      (ok true)
      (err ERR-INVALID-PROJECT-TYPE))
)

(define-private (validate-max-milestones (max uint))
  (if (and (> max u0) (<= max u10))
      (ok true)
      (err ERR-INVALID-MAX-MILESTONES))
)

(define-private (validate-project-status (status (string-utf8 20)))
  (if (or (is-eq status "active") (is-eq status "completed") (is-eq status "canceled"))
      (ok true)
      (err ERR-INVALID-PROJECT-STATUS))
)

(define-private (validate-milestones-percent-sum (milestones (list 10 { desc: (string-utf8 100), percent: uint, deadline: uint, status: (string-utf8 20) })))
  (let ((sum (fold sum-percents u0 milestones)))
    (if (is-eq sum u100)
        (ok true)
        (err ERR-MILESTONES-PERCENT-SUM))
  )
)

(define-private (sum-percents (acc uint) (m { desc: (string-utf8 100), percent: uint, deadline: uint, status: (string-utf8 20) }))
  (+ acc (get percent m))
)

(define-public (set-authority-contract (contract-principal principal))
  (begin
    (asserts! (not (is-eq contract-principal 'SP000000000000000000002Q6VF78)) (err ERR-NOT-AUTHORIZED))
    (asserts! (is-none (var-get authority-contract)) (err ERR-INVALID-OWNER))
    (var-set authority-contract (some contract-principal))
    (ok true)
  )
)

(define-public (set-max-projects (new-max uint))
  (begin
    (asserts! (> new-max u0) (err ERR-INVALID-MAX-MILESTONES))
    (asserts! (is-some (var-get authority-contract)) (err ERR-INVALID-OWNER))
    (var-set max-projects new-max)
    (ok true)
  )
)

(define-public (set-creation-fee (new-fee uint))
  (begin
    (asserts! (>= new-fee u0) (err ERR-INVALID-UPDATE-PARAM))
    (asserts! (is-some (var-get authority-contract)) (err ERR-INVALID-OWNER))
    (var-set creation-fee new-fee)
    (ok true)
  )
)

(define-public (create-project
  (project-name (string-utf8 100))
  (milestones (list 10 { desc: (string-utf8 100), percent: uint, deadline: uint, status: (string-utf8 20) }))
  (total-funds uint)
  (project-type (string-utf8 50))
  (max-milestones uint)
)
  (let (
        (next-id (var-get next-project-id))
        (current-max (var-get max-projects))
        (authority (var-get authority-contract))
      )
    (asserts! (< next-id current-max) (err ERR-MAX-PROJECTS-EXCEEDED))
    (try! (validate-name project-name))
    (try! (fold validate-milestone milestones (ok true)))
    (try! (validate-total-funds total-funds))
    (try! (validate-project-type project-type))
    (try! (validate-max-milestones max-milestones))
    (try! (validate-milestones-percent-sum milestones))
    (asserts! (is-none (map-get? projects-by-name project-name)) (err ERR-PROJECT-ALREADY-EXISTS))
    (let ((authority-recipient (unwrap! authority (err ERR-INVALID-OWNER))))
      (try! (stx-transfer? (var-get creation-fee) tx-sender authority-recipient))
    )
    (map-set projects next-id
      {
        name: project-name,
        owner: tx-sender,
        milestones: milestones,
        total-funds: total-funds,
        current-milestone: u0,
        timestamp: block-height,
        project-type: project-type,
        status: "active",
        max-milestones: max-milestones
      }
    )
    (map-set projects-by-name project-name next-id)
    (var-set next-project-id (+ next-id u1))
    (print { event: "project-created", id: next-id })
    (ok next-id)
  )
)

(define-private (validate-milestone (acc (response bool uint)) (m { desc: (string-utf8 100), percent: uint, deadline: uint, status: (string-utf8 20) }))
  (if (is-ok acc)
      (begin
        (try! (validate-milestone-desc (get desc m)))
        (try! (validate-milestone-percent (get percent m)))
        (try! (validate-milestone-deadline (get deadline m)))
        (try! (validate-milestone-status (get status m)))
        (ok true)
      )
      acc
  )
)

(define-public (update-project
  (project-id uint)
  (update-name (string-utf8 100))
  (update-milestones (list 10 { desc: (string-utf8 100), percent: uint, deadline: uint, status: (string-utf8 20) }))
)
  (let ((project (map-get? projects project-id)))
    (match project
      p
        (begin
          (asserts! (is-eq (get owner p) tx-sender) (err ERR-NOT-AUTHORIZED))
          (try! (validate-name update-name))
          (try! (fold validate-milestone update-milestones (ok true)))
          (try! (validate-milestones-percent-sum update-milestones))
          (let ((existing (map-get? projects-by-name update-name)))
            (match existing
              existing-id
                (asserts! (is-eq existing-id project-id) (err ERR-PROJECT-ALREADY-EXISTS))
              (begin true)
            )
          )
          (let ((old-name (get name p)))
            (if (is-eq old-name update-name)
                (ok true)
                (begin
                  (map-delete projects-by-name old-name)
                  (map-set projects-by-name update-name project-id)
                  (ok true)
                )
            )
          )
          (map-set projects project-id
            {
              name: update-name,
              owner: (get owner p),
              milestones: update-milestones,
              total-funds: (get total-funds p),
              current-milestone: (get current-milestone p),
              timestamp: block-height,
              project-type: (get project-type p),
              status: (get status p),
              max-milestones: (get max-milestones p)
            }
          )
          (map-set project-updates project-id
            {
              update-name: update-name,
              update-milestones: update-milestones,
              update-timestamp: block-height,
              updater: tx-sender
            }
          )
          (print { event: "project-updated", id: project-id })
          (ok true)
        )
      (err ERR-PROJECT-NOT-FOUND)
    )
  )
)

(define-public (get-project-count)
  (ok (var-get next-project-id))
)

(define-public (check-project-existence (name (string-utf8 100)))
  (ok (is-project-registered name))
)