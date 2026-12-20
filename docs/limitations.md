# Current Limitations

Web DOM, layout and style snapshots retain up to 5,000 elements in document order. New payloads carry a `truncated` flag. Geometry retains observed violations and marks an otherwise passing comparison invalid when its checkpoint is truncated. Legacy snapshots at the limit have unknown completeness.

WeChat batch window reuse relies on a current-page response scoped by the
official driver to a previously verified synthetic project. It does not
preserve scenario storage, remove the candidate identity checks, or keep
windows open between separate batches.

WeChat `doctor` is readiness-only; `probe` demonstrates a bounded read from an
existing synthetic runtime. Neither proves UI acceptance. Human observations
are source/report/image-bound with self-reported aliases. WeChat assessment
provides L4 evidence only; physical GPS, OS permissions, overseas map tiles and
publication remain separate requirements.

Integration interruption exposes diagnostic `partialIntegration` only after
both interrupted summaries publish. Unlike a standalone native partial run, an
integration summary can record failed or unsettled cleanup; consumers must
inspect its stages. References do not prove cleanup, acceptance or permission
to retry/reuse evidence. Pre-initialization cancellation, publication failure,
forced termination and signals arriving during publication of a non-interrupted
result provide no handoff. Consumers must adopt the updated error envelope and
programmatic rejection type explicitly; the result schema is unchanged.

Prepare/check logs contain only the bounded output returned by the command
runner. A silent failure, a command that throws before returning output, an
interruption, or a storage failure may leave no log. Logs are local diagnostics
and do not establish acceptance.

Native interruption can provide diagnostic `partialRun` references only after
both report projections and owned cleanup finish; forced exit, storage failure
or incomplete cleanup may leave unreferenced files. These references do not
establish complete evidence or permit reuse. Optional driver wall/monotonic
timing cannot identify sleep or explain a timeout by itself, excludes candidate
preparation and report publication, and does not measure portable active time.
Pinned consumers require explicit adoption of the updated schema/error envelope.

Native failure diagnostics are supplemental observations of existing artifacts,
not a root-cause classifier or an actual touch trace. Optional hierarchy bounds
come from exact matches after failure, and a checkpoint comparison may span more
than one frame. Absent or malformed diagnostic artifacts remain unavailable.
Native progress covers only explicitly selected scenarios and their currently
declared human criteria. It does not include integration lifecycle/check stages,
authenticate human decisions, or attest to installed binaries and backend state.
It never auto-selects a passing historical run or rewrites an original failure.

Native PNG presence, decoding and byte integrity do not prove visual
completeness: secure inputs or system surfaces may be absent from a capture.
Optional `screenshotMethod` records only the driver command, not OS attestation.
Older reports leave this unspecified. Opted-in checkpoints can add serial
`simctl` captures while retaining primary images; these are ordered, not
simultaneous frames, and can expose additional sensitive system surfaces.
Neither capture method guarantees visual completeness. There is no automated
omission detector or best-image fallback. Human criteria explicitly select the
image method; serial assertion failures retain raw artifacts without the
single-flow diagnostic projection. A human may record `inconclusive` against an intact
passed automatic capture when the selected image cannot support the criterion;
this leaves acceptance pending and does not declare a product failure. Invalid
or missing artifacts still fail validation. Candidate strict readers and pins
must explicitly adopt the new field/decision before using them.

Optional [verification plans](verification-plans.md) reconcile declared requirements only.
Risk selection, command levels and assertion adequacy are trusted project decisions.
Physical-device/manual approvals are not ingested; required visual inspection stays
review and missing external evidence stays unrun. Plan-free suite success does not
establish acceptance of an unspecified feature scope.

The [integration runner](integration-runner.md) aggregates required Web,
experimental WeChat or iOS Simulator scenarios with reviewed preparation/checks.
Native suites can use a candidate-owned session for startup and cleanup. It does not
introduce calibrated scoring, waive review, cache builds
across runs or attest dependencies/build output. Stage durations are measured;
speedup requires candidate launchers to move builds into prepare. Existing
wrappers migrate explicitly. Forced termination or storage failure can prevent
summary publication and cannot establish completion.
The handoff API verifies the summary pair supplied by a caller that observed the
engine invocation. It relies on that caller's expected input and exit status.
It does not independently attest the process, reverify underlying adapter
artifacts, or grant evidence reuse.
Native integration preserves the pilot's limited evidence: no installed-binary
or Metro attestation, real-device/store readiness, Android or Harmony support.
Session ready/stopped messages assert candidate-owned setup and teardown; they
do not independently prove device state, backend isolation or cleanup of escaped
processes. The engine performs no framework-specific bootstrap by itself.

UI Eval currently proves deterministic execution, explicit interaction assertions, runtime health, required-evidence completeness, and optional raw pixel change for a constrained web scenario. It does not produce a universal UI quality score.

The standalone [screenshot alignment command](screenshot-alignment.md) tests
explicit criteria against supplied captures. It does not decide whether two
screens depict the same state, discover missing criteria, or attest the
supplied OCR and interaction receipts. Optional text measurement uses macOS
Vision. The output is separate from the native, Web and release verdicts.

This page is part of the product contract. A schema field or future-facing type does not override these runtime limits.

Native-pilot App reuse (`restartApp: false`) preserves existing navigation and
session state. Candidate setup must make that state ready; an interaction pass
does not establish a fresh launch or isolated account/backend state.
Native literal text entry/erasure and directional swipes
require explicit follow-up assertions; command completion alone does not prove
field validity, keyboard geometry or scroll reachability. Input is unredacted
and must be synthetic. The pilot still has no native runtime/network/design gate.
Bounded native animation waits are best-effort driver synchronization. Completion
can mean the wait expired, so it neither increments assertions nor establishes
stable geometry, keyboard dismissal or UI acceptance. Retain explicit state and
screenshot checks after the subsequent interaction.

## Support matrix

| Area | Current status | Consequence |
| --- | --- | --- |
| Platform | Web `evaluate` plus separate experimental iOS Simulator `native-pilot` and WeChat DevTools `wechat-pilot` commands. | Both pilots report limited interaction/screenshot evidence under separate contracts, without Web policies or release assurance. Generic iOS/Android contracts and real-device acceptance remain unsupported. |
| Browser | Playwright Chromium, with an optional installed Chrome channel. | WebKit, Firefox, cross-OS renderer profiles, and device farms are not supported. |
| Page model | Exactly one declared browser page. | Any popup/additional page fails capture closed, including same-origin popups. |
| Core evaluation | Execution, interaction, and runtime deterministic gates. | All three evaluators and independent hard gates are mandatory. |
| Visual | Same-size PNG raw changed-pixel comparison. Agent suites may declare a scenario-specific maximum changed-pixel ratio. | A raw-pixel threshold is a project acceptance ceiling, not a calibrated perceptual or design-conformance score. |
| Design | Token sets sealed inside the geometry evaluator config. Local constraints can reference an explicit runtime UI ID at a checkpoint. | The project owns the mapping from reference design to runtime IDs. Online design sync and standalone `DesignContract` loading are unavailable. The engine binds the token set by policy; keep its source revision in the candidate record. |
| Geometry/typography | Constraint evaluation over structured web evidence, when a policy registers `geometry@0.1.0`. | Runs only from DOM/CSSOM evidence and never from raster pixels. Tolerances are policy inputs and are not calibrated against a labeled corpus, so a passing geometry gate is not a calibrated score. Padding, margin, and gap are not captured, so spacing is only observable through box rectangles. `box.overflowRight` measures a node against its nearest box-generating ancestor (skipping `display: contents`) but does not inspect that ancestor's clipping or scrolling behavior, so an intentional horizontal scroll container can be reported as a violation. |
| Accessibility | Evidence capability is declared in shared contracts, but no current evaluator/gate is implemented. | Do not claim an accessibility result. |
| Repeatability | One attempt. | No flake agreement or multi-attempt gate is executed. |
| Storage | Local filesystem CAS and run store. | No shared service, encryption at rest, RBAC, or managed retention. |
| Governance | Raw report only. | No baseline promotion, waiver, reviewer role, or append-only decision ledger. |
| Agents | Optional bounded local repair loop over immutable evaluator reports. | Command adapters, path prefixes, file-count budgets, plateau, and iteration limits are enforced; there is no separate protected patch workspace, holdout service, MCP service, or OS security boundary. |
| Service surface | CLI and local programmatic API. | No hosted API, queue, web console, or multi-tenant control plane. |
| Execution profiles | Local server lifecycle or remote pre/post deployment metadata checks. | No deployment scheduler, signed attestation or environment lock. Metadata does not prove the browser used the declared backend, nor that versions remained constant throughout capture. |
| Scope decisions | Mandatory Agent floor plus declared optional scenarios; append-only suggestions and full-pool fallback. | No built-in model or automatic change-impact classification. Acceptance covers recorded scope only; local acceptance cannot establish remote readiness. |
| Distribution | Public source repository; private, unpublished package. | Source visibility is not an open-source license, registry distribution, or compatibility/support promise. |

## Visual truthfulness

A local reference:

- must be project-relative and resolve to a regular non-symlink file;
- requires exactly one screenshot checkpoint;
- must have the same dimensions as the candidate screenshot;
- is bound to the selected checkpoint and candidate artifact digest;
- is marked `local-unprotected`.

Equal pixels can support a pass only when all required execution, interaction, runtime, and evidence gates also pass. Changed pixels require review unless an agent suite predeclares a project-specific maximum changed-pixel ratio. Every variant needs its own explicit ratio in report `metrics`, including zero; a missing finding is not proof of identical pixels. Crossing that ceiling fails the suite; staying below it does not prove design conformance. Corrupt, ambiguous, missing, escaped, or mismatched evidence is inconclusive and cannot be covered by another variant's measured result.

There is no current support for calibrated tolerances, approved masks, dynamic-region governance, perceptual scoring, responsive metamorphic rules, or protected baselines.

## Declared but non-executable scenario state

The authoring and shared contract schemas reserve fields for future providers. The current runtime fails closed rather than ignoring requested state:

- `auth.secretRefs`;
- static, seed-script, and remote fixture providers (`mock-server` fixtures and
  fixture sets containing only that provider are executable);
- feature-flag sets;
- network profiles;
- native-app targets and steps.

Playwright storage state is supported under the exact-origin restrictions in the [Security model](security-model.md). There is no runtime secret injection provider.

## Policy restrictions

New authoring can use `profile: "web-default"`; the loader expands the core
evaluators and hard gates before sealing. Existing complete policies remain
accepted. This profile cannot replace default IDs or enable forward policy
features. The root library API exposes executable web contracts; forward
contracts require the explicit `forwardContracts` namespace.

Default smoke capture requests only screenshot, console, network, and crash.
Geometry requires explicitly requested layout evidence, plus computed styles
when a selected constraint reads style/text properties. Local constraints count
every planned checkpoint, including missing/invalid inputs. Equality compares
stable identities across checkpoints of one evaluation and requires comparable
peers; comparison across variants or scenarios remains unsupported. Unusable
geometry evidence without an observed product defect is invalid/inconclusive.
Non-finite numeric readings, including overflow derived from finite layout
rectangles, cannot become passing equality comparisons.
Numeric constraints accept only numeric abstract properties. Ratio evidence
needs both properties on each matched node, a nonzero denominator and a finite
quotient; unusable pairs cannot count as passing coverage. A product violation
observed on another comparable node still remains a failure.

Color normalization supports hex, `transparent`, `rgb`/`rgba`, `lab`, `oklab`
and `oklch` with complete numeric components. It rejects malformed syntax and
unsupported forms, including unresolved expressions and missing `none`
components; it is not a full CSS parser. Lab/OKLab percentages and OKLCh angle
units are supported, with conversion clipped to 8-bit sRGB rather than
perceptual gamut mapping. Font weights accept numbers in 1–1000 or
`normal`/`bold`. Unnormalizable styles retain invalid coverage; malformed theme
colors remain unresolved rather than becoming palette entries. Theme declaration,
reference and fallback resolution preserves non-CSS whitespace for validation.
Theme import removes a BOM only at the stylesheet start and preserves token
boundaries across comments; it does not implement the full CSS tokenizer.

The current evaluator registry accepts only the implemented evaluator set and exact supported configuration shapes. It rejects:

- missing or optionalized execution/interaction/runtime core evaluators;
- missing independent core hard gates;
- required unknown evaluators or versions;
- a policy with zero gates;
- repeatability above one attempt;
- non-empty tolerances or dynamic regions;
- non-zero evaluator weights.

Optional unsupported evaluators remain visible as skipped. They do not contribute coverage or provenance as though they ran.

Policy `agentMutation` fields remain forward contract data. The executable agent uses the stricter mutation scope declared by its `AgentSuite`, hashes tracked and untracked source files before and after each repair, and blocks protected, out-of-scope, or over-budget mutations. This validation is a repository audit control, not an operating-system security boundary or separate patch workspace.

Agent acceptance score remains the fraction of required dimensions that pass.
Plateau uses a separate continuous check/scenario progress measurement, and
source snapshots are compared after each check and after scenarios.
Source drift during either phase blocks the invocation without product repair and
invalidates that iteration's acceptance. Snapshots are observations, not a source
lock; edits reverted between observations and ignored build outputs are not
attested. Visual thresholds waive only advisory pixel review when all policy
gates pass, never unresolved soft gates. Incomplete evaluator cleanup prevents
the next scenario from starting, even within the same iteration.
Native resume cannot reuse evidence from an invocation whose final source,
engine, recovery-context or evidence validation failed, even after restoring
its starting state; a fresh invocation is required.
Command collection retains bounded output and bounded owned-process cleanup;
descendants that escape the group still require OS/container isolation.

## Evidence and privacy limits

Native doctor now checks candidate-volume free space, but does not reserve space,
monitor every volume, prune evidence or enforce a global retention quota. Another
process can exhaust storage after preflight. Native retry/resume requires an
explicit replay-safety declaration and candidate-owned context witness; neither
independently verifies backend state or installed-binary provenance. Human review
records use self-reported aliases and do not certify geometry, accessibility or
device release readiness. See [native pilot](native-pilot.md).

UI Eval bounds and redacts structured evidence, but:

- redaction is pattern- and marker-based, not general DLP;
- screenshots can contain private information;
- ordinary text that does not match a credential pattern may remain in bounded payloads;
- candidate/reference PNGs have encoded-byte, dimension, and pixel-area
  ceilings, and trace files have an encoded-byte ceiling; exceeding a required
  limit is infrastructure/inconclusive rather than pass;
- browser rendering and trace recording may consume resources before their
  final artifacts can be inspected, and repeated runs have no global disk or
  retention quota;
- local CAS bytes are not encrypted;
- a process with filesystem access can read CAS data;
- collection budgets mean retained arrays may omit observations, with drops/truncation reported separately;
- no centralized retention or deletion policy is enforced.

Use synthetic accounts, deterministic scrubbed fixtures, ephemeral runners, and external access controls.

## Network and process isolation limits

Candidate-origin checks and authenticated browser-context egress denial are browser-automation controls. They do not isolate:

- the candidate development server;
- install/build hooks;
- DNS or browser maintenance traffic outside the controlled context;
- other host processes;
- a malicious trusted `devServer.command` configuration.

Authenticated scenarios that legitimately need third parties must use same-origin proxies or deterministic fixtures. The current runtime has no third-party allowlist.

The mock fixture provider is intentionally not a general proxy. It binds only
`127.0.0.1`, serves fixed bounded `GET`/`HEAD` responses, forbids redirects,
never forwards traffic, and requires the candidate to already target its fixed
port. It does not inject environment variables, match request bodies, generate
dynamic responses, or isolate the candidate process from other host network
access. Other local processes can reach the loopback listener while it is
running; authoritative CI still needs OS/container isolation.

CI that requires a real security boundary must add least-privilege containers, network policy, filesystem isolation, and short-lived credentials.

## Determinism limits

UI Eval fixes or records viewport, DPR, locale, timezone, browser/driver, OS/architecture, and font identity. It applies the largest declared checkpoint timeout to browser actions, navigation, and origin-guard response preflights, and waits for configured font, image, application-readiness, and stable-frame signals within the checkpoint timeout. It cannot make arbitrary applications deterministic, and authoritative runners still need an outer job deadline for browser or operating-system failure modes.

Normal context shutdown gives installed HTTP route handlers a bounded drain
window. Long-lived development-server RSC/HMR requests are then torn down with
the owned browser context. Abort cleanup instead removes routes with close-race
errors ignored so cancellation
does not manufacture an unhandled response-disposal failure.
The route-removal/context/browser cleanup sequence shares a five-second
deadline. A slow close can use time left by earlier operations; browser shutdown
is attempted after a bounded initial context wait. Both close promises still
require successful completion within that shared deadline. A close failure
or expired capture cancellation grace raises `OWNED_RESOURCE_CLEANUP_INCOMPLETE`
and blocks Agent retries, repairs, and acceptance. An outer evaluator rejection
is not proof of resource cleanup. This fail-closed result cannot itself force an
unresponsive browser transport or escaped process to terminate; stronger OS
isolation and an outer job deadline remain necessary for those failure modes.
This budget handling does not guarantee that host scheduling or browser
transport failures will disappear; cleanup status labels distinguish rejected
and timed-out context/browser closes without exposing raw driver messages.
Late observed fulfillment fails the cleanup deadline even if event-loop stalls
cause a driver completion callback to run before the overdue timeout callback.

Potential sources of variation remain:

- remote data and assets not fixture-backed;
- system font differences;
- GPU/rasterizer/OS/browser changes;
- animation or timers outside the stabilization strategy;
- long polling and application-specific readiness;
- non-deterministic server state;
- use of real clock mode;
- browser-channel drift.

There is no cross-run capture cache and no repeatability gate. Compare runs only when their environment provenance is compatible.

## Failure/report limits

Preflight configuration, compilation, source-identity, and evaluator-registration failures occur before a sealed run and therefore return a structured CLI error without `report.json`.

After planning, the orchestrator attempts to write an infrastructure/inconclusive report when server, capture, evidence, or storage work fails and the run store is still writable. Final `report.json` and `report.html` publication occurs only after owned candidate and fixture cleanup succeeds. Cleanup failure may leave bounded intermediate run artifacts for diagnosis, but no finalized report. A completely unwritable run store cannot promise a report.

The static HTML view is convenience output. It does not contain every sensitive artifact and cannot replace `report.json` or authorized CAS inspection.

## Contract maturity

The wire family is currently alpha. Generated schemas, TypeScript types, validators, CLI semantics, and documentation must move together, but this public source repository has no released package compatibility history.

Forward contracts such as `DesignContract`, `ScenarioManifest`, and app unions may change before their runtime paths exist. Consumers must not infer a support promise from their presence.

## What not to claim

The separate [WeChat DevTools pilot](wechat-pilot.md) observes declared
interactions and PNG completeness only. It does not enable the Web geometry,
crash, network, accessibility or design gates on mini programs.
The optional restart gate observes a new App generation and the declared
storage in DevTools. It does not verify phone lifecycle or backend sign-in.

Do not describe the current implementation as:

- design-to-code validation;
- authoritative visual regression testing;
- a Figma evaluator;
- accessibility certification;
- a secure browser or operating-system sandbox;
- a DLP system;
- a protected holdout evaluator;
- an unconstrained or security-isolated autonomous fixing agent;
- a shared team platform or SaaS;
- general native mobile evaluation or native release assurance (the separate iOS Simulator pilot has limited interaction/screenshot scope);
- an open-source project;
- a publicly released package or supported software.

Planned increments and their evidence gates are listed in the [Roadmap](roadmap.md).
