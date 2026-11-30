/-
  SiteSight Formal Verification — Mechanized Lean 4 Proofs
  Verifies hybrid escalation routing, strict on-device cloud isolation,
  Good/Better/Best quote tier monotonicity, truck inventory shortfall
  reorder coverage, telemetry on-device percentage bounds, crew dispatch
  trade-match ranking dominance, and privacy-state scrubbing idempotence.
-/

inductive RoutingMode where
  | PreferOnDevice
  | OnlyOnDevice
  | OnlyInCloud
  deriving DecidableEq, Repr

inductive Connectivity where
  | Online
  | DeadZone
  deriving DecidableEq, Repr

inductive PiiState where
  | RawPII
  | Redacted
  | Clean
  deriving DecidableEq, Repr

/-- Smart Document Escalator routing policy:
    - Forced offline / dead-zone always yields `OnlyOnDevice`.
    - Otherwise, documents with `charLen > 1200` or `sectionCount >= 3`
      escalate to `OnlyInCloud`.
    - Compact notes remain `PreferOnDevice`. -/
def selectEscalationMode (charLen sectionCount : Nat) (forceOffline : Bool) : RoutingMode :=
  if forceOffline then
    RoutingMode.OnlyOnDevice
  else if charLen > 1200 ∨ sectionCount ≥ 3 then
    RoutingMode.OnlyInCloud
  else
    RoutingMode.PreferOnDevice

/-- Theorem 1: `selectEscalationMode` is sound across offline override,
    complex manual cloud escalation, and compact on-device routing. -/
theorem selectEscalationMode_sound (charLen sectionCount : Nat) (forceOffline : Bool) :
    (forceOffline = true →
      selectEscalationMode charLen sectionCount forceOffline = RoutingMode.OnlyOnDevice) ∧
    (forceOffline = false → (charLen > 1200 ∨ sectionCount ≥ 3) →
      selectEscalationMode charLen sectionCount forceOffline = RoutingMode.OnlyInCloud) ∧
    (forceOffline = false → charLen ≤ 1200 → sectionCount < 3 →
      selectEscalationMode charLen sectionCount forceOffline = RoutingMode.PreferOnDevice) := by
  unfold selectEscalationMode
  refine ⟨?_, ?_, ?_⟩
  · intro hOffline
    simp [hOffline]
  · intro hOnline hComplex
    simp [hOnline, hComplex]
  · intro hOnline hChars hSecs
    have hCompact : ¬ (charLen > 1200 ∨ sectionCount ≥ 3) := by omega
    simp [hOnline, hCompact]

/-- Telemetry counters tracked by the hybrid AI dispatcher. -/
structure DispatchState where
  onDeviceCalls : Nat
  cloudCalls : Nat
  piiRedactions : Nat
  deriving DecidableEq, Repr

/-- Parameters of a single dispatch inference request. -/
structure DispatchRequest where
  conn : Connectivity
  pii : PiiState
  charLen : Nat
  sectionCount : Nat
  deriving DecidableEq, Repr

/-- Deterministic single-step hybrid dispatch state transition. -/
def stepHybridDispatch (st : DispatchState) (mode : RoutingMode) (req : DispatchRequest) : DispatchState :=
  match mode with
  | RoutingMode.OnlyOnDevice =>
      { st with onDeviceCalls := st.onDeviceCalls + 1 }
  | RoutingMode.OnlyInCloud =>
      match req.conn with
      | Connectivity.DeadZone => st
      | Connectivity.Online =>
          let nextRedactions :=
            match req.pii with
            | PiiState.RawPII => st.piiRedactions + 1
            | _ => st.piiRedactions
          { onDeviceCalls := st.onDeviceCalls
          , cloudCalls := st.cloudCalls + 1
          , piiRedactions := nextRedactions }
  | RoutingMode.PreferOnDevice =>
      match req.conn with
      | Connectivity.DeadZone =>
          { st with onDeviceCalls := st.onDeviceCalls + 1 }
      | Connectivity.Online =>
          if req.charLen > 1200 ∨ req.sectionCount ≥ 3 then
            let nextRedactions :=
              match req.pii with
              | PiiState.RawPII => st.piiRedactions + 1
              | _ => st.piiRedactions
            { onDeviceCalls := st.onDeviceCalls
            , cloudCalls := st.cloudCalls + 1
            , piiRedactions := nextRedactions }
          else
            { st with onDeviceCalls := st.onDeviceCalls + 1 }

/-- Multi-request trace execution under a fixed routing policy. -/
def runDispatchTrace (st : DispatchState) (mode : RoutingMode) (reqs : List DispatchRequest) : DispatchState :=
  reqs.foldl (fun acc r => stepHybridDispatch acc mode r) st

/-- Theorem 2: Cloud call count stays strictly invariant under `OnlyOnDevice`
    for both individual requests and arbitrary multi-request traces. -/
theorem onlyOnDevice_never_routes_cloud (st : DispatchState) (req : DispatchRequest) :
    (stepHybridDispatch st RoutingMode.OnlyOnDevice req).cloudCalls = st.cloudCalls := by
  rfl

/-- Multi-step corollary: `OnlyOnDevice` preserves `cloudCalls` over any request batch. -/
theorem onlyOnDevice_trace_never_routes_cloud (reqs : List DispatchRequest) (st : DispatchState) :
    (runDispatchTrace st RoutingMode.OnlyOnDevice reqs).cloudCalls = st.cloudCalls := by
  induction reqs generalizing st with
  | nil => rfl
  | cons hd tl ih =>
      change (runDispatchTrace (stepHybridDispatch st RoutingMode.OnlyOnDevice hd) RoutingMode.OnlyOnDevice tl).cloudCalls = st.cloudCalls
      rw [ih]
      exact onlyOnDevice_never_routes_cloud st hd

/-- Dead-zone corollary: `DeadZone` connectivity never increments `cloudCalls` in any mode. -/
theorem deadZone_never_routes_cloud (st : DispatchState) (mode : RoutingMode) (pii : PiiState) (charLen sectionCount : Nat) :
    (stepHybridDispatch st mode { conn := Connectivity.DeadZone, pii := pii, charLen := charLen, sectionCount := sectionCount }).cloudCalls = st.cloudCalls := by
  cases mode <;> rfl

/-- Good tier = the contractor-approved base quote, exactly as
    `buildQuoteTierOptions` in web/src/PaymentPage.tsx. -/
def goodCents (baseCostCents : Nat) : Nat :=
  baseCostCents

/-- Better tier = `max(base + 9500, Math.round(base * 1.4))` in integer cents
    (`Math.round(14b / 10)` is `(14b + 5) / 10` for natural `b`). -/
def betterCents (baseCostCents : Nat) : Nat :=
  max (baseCostCents + 9500) ((baseCostCents * 14 + 5) / 10)

/-- Best tier = `max(base + 24000, base * 2)` in integer cents. -/
def bestCents (baseCostCents : Nat) : Nat :=
  max (baseCostCents + 24000) (baseCostCents * 2)

/-- Theorem 3: the production Good/Better/Best integer-cent tiers are strictly
    increasing for every natural `baseCostCents`. -/
theorem quote_tiers_monotonic (baseCostCents : Nat) :
    goodCents baseCostCents < betterCents baseCostCents ∧
    betterCents baseCostCents < bestCents baseCostCents := by
  unfold goodCents betterCents bestCents
  omega

/-- Theorem 4: Truck inventory reorder shortfall `needed - onHand` guarantees
    post-restock stock `onHand + (needed - onHand)` covers `needed`. -/
theorem inventory_reorder_covers_shortfall (onHand needed : Nat) :
    onHand + (needed - onHand) ≥ needed := by
  omega

/-- Half-up rounded integer percentage `[0..100]` of inference calls kept on-device. -/
def onDevicePct (onDev cloud : Nat) : Nat :=
  let total := onDev + cloud
  if total = 0 then 0 else (onDev * 100 + total / 2) / total

/-- Theorem 5: Telemetry on-device execution percentage is bounded within `[0, 100]`
    for all natural `onDev` and `cloud` call counts. -/
theorem telemetry_on_device_pct_bounded (onDev cloud : Nat) :
    0 ≤ onDevicePct onDev cloud ∧ onDevicePct onDev cloud ≤ 100 := by
  constructor
  · exact Nat.zero_le _
  · unfold onDevicePct
    dsimp
    split
    · omega
    · next hNonZero =>
      have hPos : 0 < onDev + cloud := by omega
      have hNumLt : onDev * 100 + (onDev + cloud) / 2 < 101 * (onDev + cloud) := by omega
      have hDivLt : (onDev * 100 + (onDev + cloud) / 2) / (onDev + cloud) < 101 :=
        (Nat.div_lt_iff_lt_mul hPos).mpr hNumLt
      omega

/-- Primary contractor trade licensure domain for crew dispatch ranking. -/
inductive ServiceTrade where
  | HVAC
  | Plumbing
  | Electrical
  deriving DecidableEq, Repr

/-- Technician candidate profile evaluated by the crew dispatch ranker. -/
structure CrewCandidate where
  trade : ServiceTrade
  partsStocked : Bool
  etaMinutes : Nat
  activeJobs : Nat
  deriving DecidableEq, Repr

/-- Integer dispatch ranking score balancing primary trade match, truck SKU
    availability, drive-time ETA penalty, and active job workload penalty. -/
def crewDispatchScore (reqTrade : ServiceTrade) (tech : CrewCandidate) : Int :=
  let tradeBonus : Int := if tech.trade = reqTrade then 500 else 0
  let stockBonus : Int := if tech.partsStocked then 200 else 0
  let etaPenalty : Int := 3 * Int.ofNat tech.etaMinutes
  let loadPenalty : Int := 40 * Int.ofNat tech.activeJobs
  1000 + tradeBonus + stockBonus - etaPenalty - loadPenalty

/-- Theorem 6: A trade-matched, stocked technician strictly outranks any
    mismatched technician under bounded ETA (`≤ 90` min) and load (`≤ 5` jobs) penalties. -/
theorem crew_rank_trade_match_dominates
    (reqTrade : ServiceTrade)
    (matched mismatched : CrewCandidate)
    (hMatch : matched.trade = reqTrade)
    (hStocked : matched.partsStocked = true)
    (hEta : matched.etaMinutes ≤ 90)
    (hLoad : matched.activeJobs ≤ 5)
    (hMismatch : mismatched.trade ≠ reqTrade) :
    crewDispatchScore reqTrade mismatched < crewDispatchScore reqTrade matched := by
  unfold crewDispatchScore
  simp [hMatch, hStocked, hMismatch]
  cases mismatched.partsStocked <;> simp <;> omega

/-- Abstract privacy lattice alias (`RawPII`, `Redacted`, `Clean`) for pre-flight scrubbing. -/
abbrev PrivacyState := PiiState

/-- On-device privacy scrubber transition on `PrivacyState`:
    `RawPII → Redacted`, `Redacted → Redacted`, `Clean → Clean`. -/
def scrub (s : PrivacyState) : PrivacyState :=
  match s with
  | PiiState.RawPII => PiiState.Redacted
  | PiiState.Redacted => PiiState.Redacted
  | PiiState.Clean => PiiState.Clean

/-- Theorem 7: On-device privacy scrubbing is idempotent (`scrub (scrub s) = scrub s`)
    across all states of the `PrivacyState` lattice. -/
theorem pii_scrub_idempotent_state (s : PrivacyState) :
    scrub (scrub s) = scrub s := by
  cases s <;> rfl
