--------------------------- MODULE HybridDispatch ---------------------------
(***************************************************************************)
(* Formal TLA+ specification of SiteSight multi-request hybrid dispatch    *)
(* routing across Gemini Nano / Apple FoundationModels on-device inference *)
(* and Firebase AI Logic Cloud Gemini escalation, offline dead-zone queue  *)
(* synchronization, pre-flight PII scrubbing, and quote payment lifecycle. *)
(***************************************************************************)
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS
    Requests,       \* Set of concurrent service requests, e.g. {r1, r2}
    MaxQueue,       \* Maximum bounded offline clip/dispatch queue capacity (2)
    MaxCalls        \* Bounded telemetry horizon for exhaustive model checking

ASSUME MaxQueue \in Nat /\ MaxQueue >= 1
ASSUME MaxCalls \in Nat /\ MaxCalls >= 1

Modes          == {"PreferOnDevice", "OnlyOnDevice", "OnlyInCloud"}
Connectivities == {"Online", "DeadZone"}
PiiStates      == {"RawPII", "Redacted", "Clean"}
DocSizes       == {"ShortNote", "LongManual"}
QuoteStates    == {"None", "Draft", "Sent", "Approved", "Paid"}
QuoteVisited   == {"Draft", "Sent", "Approved", "Paid"}
ExecTargets    == {"None", "OnDevice", "InCloud"}

NoReq == "NONE_REQ"
NoPii == "NONE_PII"

VARIABLES
    mode,           \* Active hybrid routing policy \in Modes
    connectivity,   \* Field network state \in Connectivities
    piiState,       \* Per-request privacy state \in [Requests -> PiiStates]
    docSize,        \* Per-request document complexity \in [Requests -> DocSizes]
    offlineQueue,   \* Bounded FIFO offline clip/dispatch queue \in Seq(Requests)
    quoteState,     \* Per-request quote lifecycle stage \in [Requests -> QuoteStates]
    quoteHistory,   \* Per-request causal set of completed quote stages
    onDeviceCalls,  \* Telemetry counter: local $0 inference executions
    cloudCalls,     \* Telemetry counter: Cloud Gemini inference executions
    piiRedactions,  \* Telemetry counter: local pre-flight PII redaction passes
    lastStep        \* Step certificate recording the latest transition's target

vars == <<
    mode, connectivity, piiState, docSize, offlineQueue,
    quoteState, quoteHistory, onDeviceCalls, cloudCalls, piiRedactions, lastStep
>>

IdleStep == [req |-> NoReq, target |-> "None", piiBefore |-> NoPii]

InOfflineQueue(r) ==
    \E i \in 1..Len(offlineQueue) : offlineQueue[i] = r

TypeOK ==
    /\ mode \in Modes
    /\ connectivity \in Connectivities
    /\ piiState \in [Requests -> PiiStates]
    /\ docSize \in [Requests -> DocSizes]
    /\ \A i \in 1..Len(offlineQueue) : offlineQueue[i] \in Requests
    /\ Len(offlineQueue) <= MaxQueue
    /\ quoteState \in [Requests -> QuoteStates]
    /\ quoteHistory \in [Requests -> SUBSET QuoteVisited]
    /\ onDeviceCalls \in 0..MaxCalls
    /\ cloudCalls \in 0..MaxCalls
    /\ piiRedactions \in 0..MaxCalls
    /\ lastStep.req \in (Requests \cup {NoReq})
    /\ lastStep.target \in ExecTargets
    /\ lastStep.piiBefore \in (PiiStates \cup {NoPii})

-----------------------------------------------------------------------------
(* Initial states span connectivity and per-request PII & document sizes.  *)

Init ==
    /\ mode = "PreferOnDevice"
    /\ connectivity \in Connectivities
    /\ piiState \in [Requests -> {"RawPII", "Clean"}]
    /\ docSize \in [Requests -> DocSizes]
    /\ offlineQueue = <<>>
    /\ quoteState = [r \in Requests |-> "None"]
    /\ quoteHistory = [r \in Requests |-> {}]
    /\ onDeviceCalls = 0
    /\ cloudCalls = 0
    /\ piiRedactions = 0
    /\ lastStep = IdleStep

-----------------------------------------------------------------------------
(* Environment & Router Configuration Transitions                          *)

SetRoutingMode(m) ==
    /\ m \in Modes
    /\ m # mode
    /\ mode' = m
    /\ lastStep' = IdleStep
    /\ UNCHANGED <<connectivity, piiState, docSize, offlineQueue,
                   quoteState, quoteHistory, onDeviceCalls, cloudCalls, piiRedactions>>

EnterDeadZone ==
    /\ connectivity = "Online"
    /\ connectivity' = "DeadZone"
    /\ lastStep' = IdleStep
    /\ UNCHANGED <<mode, piiState, docSize, offlineQueue,
                   quoteState, quoteHistory, onDeviceCalls, cloudCalls, piiRedactions>>

RecoverOnline ==
    /\ connectivity = "DeadZone"
    /\ connectivity' = "Online"
    /\ lastStep' = IdleStep
    /\ UNCHANGED <<mode, piiState, docSize, offlineQueue,
                   quoteState, quoteHistory, onDeviceCalls, cloudCalls, piiRedactions>>

-----------------------------------------------------------------------------
(* On-Device Privacy Shield & Hybrid Inference Routing                     *)

ScrubRequestPII(r) ==
    /\ piiState[r] = "RawPII"
    /\ piiRedactions < MaxCalls
    /\ piiState' = [piiState EXCEPT ![r] = "Redacted"]
    /\ piiRedactions' = piiRedactions + 1
    /\ lastStep' = IdleStep
    /\ UNCHANGED <<mode, connectivity, docSize, offlineQueue,
                   quoteState, quoteHistory, onDeviceCalls, cloudCalls>>

DispatchOnDevice(r) ==
    /\ onDeviceCalls < MaxCalls
    /\ \/ mode = "OnlyOnDevice"
       \/ (mode = "PreferOnDevice" /\ connectivity = "DeadZone")
       \/ (mode = "PreferOnDevice" /\ connectivity = "Online" /\ docSize[r] = "ShortNote")
    /\ onDeviceCalls' = onDeviceCalls + 1
    /\ lastStep' = [req |-> r, target |-> "OnDevice", piiBefore |-> piiState[r]]
    /\ UNCHANGED <<mode, connectivity, piiState, docSize, offlineQueue,
                   quoteState, quoteHistory, cloudCalls, piiRedactions>>

DispatchInCloud(r) ==
    /\ cloudCalls < MaxCalls
    /\ connectivity = "Online"
    /\ \/ mode = "OnlyInCloud"
       \/ (mode = "PreferOnDevice" /\ docSize[r] = "LongManual")
    /\ piiState[r] \in {"Redacted", "Clean"}
    /\ cloudCalls' = cloudCalls + 1
    /\ lastStep' = [req |-> r, target |-> "InCloud", piiBefore |-> piiState[r]]
    /\ UNCHANGED <<mode, connectivity, piiState, docSize, offlineQueue,
                   quoteState, quoteHistory, onDeviceCalls, piiRedactions>>

-----------------------------------------------------------------------------
(* Bounded Offline Clip / Dispatch Queue & Online Firestore Drain          *)

EnqueueOfflineClip(r) ==
    /\ connectivity = "DeadZone"
    /\ Len(offlineQueue) < MaxQueue
    /\ ~InOfflineQueue(r)
    /\ offlineQueue' = Append(offlineQueue, r)
    /\ lastStep' = IdleStep
    /\ UNCHANGED <<mode, connectivity, piiState, docSize,
                   quoteState, quoteHistory, onDeviceCalls, cloudCalls, piiRedactions>>

SyncOfflineQueue ==
    /\ connectivity = "Online"
    /\ Len(offlineQueue) > 0
    /\ offlineQueue' = Tail(offlineQueue)
    /\ lastStep' = IdleStep
    /\ UNCHANGED <<mode, connectivity, piiState, docSize,
                   quoteState, quoteHistory, onDeviceCalls, cloudCalls, piiRedactions>>

-----------------------------------------------------------------------------
(* Quote Lifecycle: None -> Draft -> Sent -> Approved -> Paid              *)

DraftQuote(r) ==
    /\ quoteState[r] = "None"
    /\ (onDeviceCalls + cloudCalls) > 0
    /\ quoteState' = [quoteState EXCEPT ![r] = "Draft"]
    /\ quoteHistory' = [quoteHistory EXCEPT ![r] = @ \cup {"Draft"}]
    /\ lastStep' = IdleStep
    /\ UNCHANGED <<mode, connectivity, piiState, docSize, offlineQueue,
                   onDeviceCalls, cloudCalls, piiRedactions>>

SendQuote(r) ==
    /\ quoteState[r] = "Draft"
    /\ "Draft" \in quoteHistory[r]
    /\ connectivity = "Online"
    /\ quoteState' = [quoteState EXCEPT ![r] = "Sent"]
    /\ quoteHistory' = [quoteHistory EXCEPT ![r] = @ \cup {"Sent"}]
    /\ lastStep' = IdleStep
    /\ UNCHANGED <<mode, connectivity, piiState, docSize, offlineQueue,
                   onDeviceCalls, cloudCalls, piiRedactions>>

ApproveQuote(r) ==
    /\ quoteState[r] = "Sent"
    /\ "Sent" \in quoteHistory[r]
    /\ quoteState' = [quoteState EXCEPT ![r] = "Approved"]
    /\ quoteHistory' = [quoteHistory EXCEPT ![r] = @ \cup {"Approved"}]
    /\ lastStep' = IdleStep
    /\ UNCHANGED <<mode, connectivity, piiState, docSize, offlineQueue,
                   onDeviceCalls, cloudCalls, piiRedactions>>

PayQuote(r) ==
    /\ quoteState[r] = "Approved"
    /\ "Approved" \in quoteHistory[r]
    /\ connectivity = "Online"
    /\ quoteState' = [quoteState EXCEPT ![r] = "Paid"]
    /\ quoteHistory' = [quoteHistory EXCEPT ![r] = @ \cup {"Paid"}]
    /\ lastStep' = IdleStep
    /\ UNCHANGED <<mode, connectivity, piiState, docSize, offlineQueue,
                   onDeviceCalls, cloudCalls, piiRedactions>>

-----------------------------------------------------------------------------
(* Next-State Relation & Fairness Specification                            *)

Next ==
    \/ \E m \in Modes : SetRoutingMode(m)
    \/ EnterDeadZone
    \/ RecoverOnline
    \/ \E r \in Requests :
        \/ ScrubRequestPII(r)
        \/ DispatchOnDevice(r)
        \/ DispatchInCloud(r)
        \/ EnqueueOfflineClip(r)
        \/ DraftQuote(r)
        \/ SendQuote(r)
        \/ ApproveQuote(r)
        \/ PayQuote(r)
    \/ SyncOfflineQueue

Fairness ==
    /\ WF_vars(RecoverOnline)
    /\ SF_vars(SyncOfflineQueue)

Spec == Init /\ [][Next]_vars /\ Fairness

-----------------------------------------------------------------------------
(* Safety Invariants                                                       *)

\* 1. No request with RawPII is ever sent to cloud inference.
NoUnredactedCloudLeak ==
    lastStep.target = "InCloud" =>
        /\ lastStep.piiBefore # "RawPII"
        /\ lastStep.piiBefore \in {"Redacted", "Clean"}
        /\ lastStep.req \in Requests
        /\ piiState[lastStep.req] \in {"Redacted", "Clean"}

\* 2. Whenever connectivity = DeadZone or mode = OnlyOnDevice, cloud inference never runs for that step.
StrictOnDeviceDeadZoneSafety ==
    (connectivity = "DeadZone" \/ mode = "OnlyOnDevice") =>
        lastStep.target # "InCloud"

\* 3. OnlyInCloud or LongManual in Online mode routes to cloud after PII redaction.
StrictInCloudRouting ==
    (lastStep.target \in {"OnDevice", "InCloud"}
     /\ lastStep.req \in Requests
     /\ connectivity = "Online"
     /\ (mode = "OnlyInCloud"
         \/ (mode = "PreferOnDevice" /\ docSize[lastStep.req] = "LongManual")))
    => (lastStep.target = "InCloud"
        /\ piiState[lastStep.req] \in {"Redacted", "Clean"})

\* 4. Paid requires Approved, Approved requires Sent, Sent requires Draft.
QuotePaymentCausality ==
    \A r \in Requests :
        /\ (quoteState[r] = "Paid"     => {"Draft", "Sent", "Approved", "Paid"} \subseteq quoteHistory[r])
        /\ (quoteState[r] = "Approved" => {"Draft", "Sent", "Approved"} \subseteq quoteHistory[r])
        /\ (quoteState[r] = "Sent"     => {"Draft", "Sent"} \subseteq quoteHistory[r])
        /\ (quoteState[r] = "Draft"    => "Draft" \in quoteHistory[r])
        /\ ("Paid" \in quoteHistory[r]     => "Approved" \in quoteHistory[r])
        /\ ("Approved" \in quoteHistory[r] => "Sent" \in quoteHistory[r])
        /\ ("Sent" \in quoteHistory[r]     => "Draft" \in quoteHistory[r])

\* 5. Offline queue never exceeds MaxQueue.
BoundedOfflineQueueSafety ==
    Len(offlineQueue) <= MaxQueue

-----------------------------------------------------------------------------
(* Temporal Liveness Property                                              *)

\* Under fairness, every offline queued item drains and sustained Online connectivity empties the queue.
EventuallySyncedWhenOnline ==
    /\ \A r \in Requests : (InOfflineQueue(r) ~> ~InOfflineQueue(r))
    /\ [](([] (connectivity = "Online")) => <>(Len(offlineQueue) = 0))

=============================================================================
