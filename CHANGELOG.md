# Changelog

All notable user-visible changes to this source repository should be recorded here.

The source repository is public, but the project has no package release or configured package distribution channel. Version headings must not be marked as released until an approved immutable artifact exists.

## Unreleased

### Changed

- The full check runs schema drift verification in the unit suite. The CI
  packaging dry run reuses the build verified by that check.

- Generated Web scenarios and the basic example navigate to their entrypoint once.
  Evidence alias materialization releases cached artifact bytes after their last use.

- Integration HTML leads with the run outcome and candidate revision and groups
  evidence under each scenario. Executed non-passing scenarios open by default.
  Execution issues and dirty worktrees are flagged in the summary.

- Web evaluation honors false predicate expectations and rejects incompatible assertion inputs.
  It checks local source identity after capture cleanup. Truncated DOM, layout and style
  snapshots carry an explicit flag and partial geometry cannot produce a passing comparison.
- Web capture provides separate identity and visibility evidence for exact
  geometry targets, preserving general layout identities and coverage.
- The Agent blocks source-changing checks and missing or altered accepted evidence.
  Dimensions require every declared input and programmatic repair requires explicit opt-in.
- WeChat assessment recognizes tracked verification plans with non-ASCII and literal path characters.
- Canonical JSON preserves own `__proto__` properties when calculating evidence digests.

### Added

- Local Web geometry constraints can target a stable UI ID at one named
  checkpoint. Absent, hidden, ambiguous, or unplanned observations cannot
  satisfy the targeted comparison.
- The local `design:assess` command evaluates declared screenshot alignment
  criteria for comparable states. It records individual copy, layout, color,
  region and interaction decisions. An optional macOS adapter produces sRGB
  image and text observations without sending screenshots to a service.

- `check-screenshots` compares the expected screenshot checkpoint IDs with a
  selected WeChat or iOS Simulator pilot scenario before runtime preparation.
  Missing or unexpected IDs produce exit 2.

- WeChat scenarios can opt into a verified App restart after staging synthetic
  storage. The pilot checks the new App generation and selected storage before
  applying mocks and collecting evidence.

- `prepareIntegrationHandoff` snapshots the reviewed execution scope.
  `verifyIntegrationHandoff` checks the observed result against that invocation,
  its plan and replay policy, all mandatory stages and its canonical JSON/HTML
  pair. It returns both file digests without changing the result status.
  Integration publication rejects a summary pair above 16 MiB per file.

- Integration retains bounded output from failed or timed-out prepare/check
  commands in local logs and shows their locations in the stage summary.

- `supplemental-report` renders externally collected UI records as local HTML
  while preserving their reported outcome and scope.

- WeChat reports include elapsed milliseconds for attempted steps alongside
  the phase/tool totals, retaining the existing status and evidence checks.
  Older reports with no step timing retain their rendering.

- A WeChat batch integration can request reuse of a connected dedicated
  window at the previous scenario's compiled-runtime fingerprint. The adapter
  keeps per-scenario setup, evidence and cleanup.

- WeChat scenarios can opt in to native synchronous storage batching when the
  selected DevTools base library provides it. Backups are complete before any
  mutation and restore failures still quarantine the dedicated runtime.

- WeChat evaluation reports preserve aggregate counts and elapsed time for
  successful and failed driver calls, grouped by phase and tool, alongside
  source/runtime identity timing. Older reports remain readable. Strict readers
  of new reports should use the updated result schema.

- Native scenarios can declare a bounded `wait-for-animation` step using the
  existing Maestro driver. Exact required-command evidence is bound to its
  timeout; completion remains separate from assertions and UI acceptance.

- WeChat runtime probes separate transport readiness from UI acceptance.
  Sanitized phase diagnostics identify bounded failures without raw output.
  Optional declared visual criteria support original-image-bound observations
  and scoped code/UI/release conclusions. Missing physical-device evidence
  remains pending. Strict consumers must adopt new schemas/runtime together.

- Native checkpoints can explicitly request supplemental `simctl` screenshots.
  Ordered Maestro segments preserve every original step/image and share one
  monotonic timeout budget. Continuations never relaunch the App; failed or
  invalid captures stop without fallback. Original and supplemental bytes,
  device, segment plan and timing transcript are revalidated offline. Trusted
  human criteria explicitly select the image method, and review/progress bind
  that choice. JSON/HTML expose both images; no automatic visual decision is
  added. Strict consumers must adopt the new schemas and verifier together.
  Serial failures retain raw artifacts without the single-flow diagnostic
  projection. Supplemental images are private and can contain system surfaces;
  ordered captures are not simultaneous or guaranteed visually complete.

- Native human reviews accept `inconclusive` (review exit 2) when an intact PNG
  cannot support a visual criterion. Progress keeps that item inconclusive and
  the scope pending unless another item blocks it; automatic results remain
  unchanged. Missing/corrupt/failed evidence still cannot receive a review.
- Native captures with validated screenshot bytes record optional
  `screenshotMethod: "maestro-take-screenshot"`; native/review HTML expose it
  and explain that decoding does not prove visual completeness. Older records
  remain readable with an unspecified method. Strict pinned consumers must
  adopt the extended native-result/review schemas; no automatic omission
  detector or integration release gate is added.

- Interrupted `integrate` commands retain diagnostic `partialIntegration` in
  JSON errors and summary paths in text stderr after both interrupted summaries
  publish. Programmatic callers receive `IntegrationInterruptedError` with the
  original abort reason as `cause`. Strict pinned consumers must adopt the new
  envelope/rejection type; result schemas and 130/143 exits remain unchanged.
  Cleanup failures remain visible and the handoff does not authorize acceptance,
  retry or evidence reuse. Publication failure and late cancellation of a
  non-interrupted result withhold references.
- Standalone native interruption retains diagnostic `partialRun` references to
  this invocation's synchronized inconclusive reports after successful cleanup,
  while preserving 130/143 exits. Programmatic callers receive
  `NativePilotInterruptedError` with the original abort reason as `cause`.
- Native reports include optional wall/monotonic driver timing and the configured
  timeout in JSON/HTML, without attributing sleep or changing acceptance/deadlines.
  Old records remain readable; strict consumers must explicitly adopt the new
  result schema and interruption envelope.

- Native visibility failures include supplemental, bounded diagnostics derived
  from existing driver artifacts: preceding interaction, checkpoint/failure PNGs,
  exact decoded-pixel comparison and unique exact-selector hierarchy bounds when
  available. Cause remains undetermined; no new gestures, retries or waivers.
- `native-pilot progress --scope <project-relative-json>` publishes synchronized
  native acceptance JSON/HTML from explicitly selected captures and human reviews.
  Missing, stale, failed and invalid evidence remain visible with next actions.
  Exit codes are 0 complete, 1 blocked and 2 pending. Original reports are unchanged.
  New strict progress schemas and optional native-result diagnostics extend the
  experimental contracts; older strict result readers need this source revision.

### Fixed

- WeChat pilot evaluation keeps its dedicated DevTools window in `fullMode` to
  avoid the observed automator loss after switching an initialized window to
  `liteMode`. Version/authentication, evidence and cleanup checks stay unchanged.

- Cleanup unit tests use controlled timers and monotonic time for route-teardown
  and deadline assertions. Invalid integration-evidence tests reach their target
  without an unrelated prepare process, with preparation timeout gating covered
  separately. Production deadlines and acceptance behavior are unchanged.
- Color and font-weight normalization rejects numeric prefixes, extra color
  arguments and malformed separators instead of allowing guessed values to pass
  geometry constraints. Malformed theme colors remain unresolved during import,
  including non-CSS whitespace preserved through declarations and references.
  Theme comments retain token boundaries, and a leading stylesheet BOM remains supported.
  Supported Lab/OKLab percentages and OKLCh angle units now normalize correctly;
  font weights must be complete numbers in 1–1000 or `normal`/`bold`.
  Report/store shapes and evaluator identifiers remain unchanged.
- Native resume refuses evidence from invocations with failed source, engine,
  recovery-context or final evidence validation, even after starting identities
  or bytes are restored. Safe partial-run reuse still revalidates each report.
- Agent acceptance rechecks source after scenarios and blocks source drift
  without repair or evidence reuse, preserving original reports and earlier
  iterations. Incomplete cleanup stops remaining scenarios immediately.
- Agent visual ceilings no longer waive failed or unknown policy gates.
- Geometry ratios retain invalid coverage for missing pairs, zero denominators
  and non-finite quotients. Numeric ranges/scales cannot pass unreadable numeric
  evidence, and equality comparisons reject non-finite derived values rather
  than comparing their string representations. The alpha geometry config schema now rejects nonnumeric properties
  for numeric constraints; correct such authoring inputs before running again.
  Report/store shapes and evaluator identifiers remain unchanged.

- Plan reconciliation rechecks loaded content at both source boundaries,
  including ignored files, and treats invalid native recovery-context witnesses
  as inconclusive UI evidence even when the raw capture passed.

- Playwright owned-resource cleanup shares its existing five-second deadline
  across route removal and context/browser closure, avoiding premature failure
  when an individual close needs unused time from an earlier phase. Both close
  promises must still fulfill; failures retain the incomplete-cleanup code and
  report withholding, with safe per-resource rejection/timeout diagnostics.
  Monotonic settlement checks reject late fulfillment after an event-loop stall,
  even when overdue driver callbacks run before overdue timeout callbacks.
- Real-browser conformance test files run serially to reduce Chromium resource
  contention during lifecycle checks, without reducing assertions or extending
  cleanup deadlines.
- Verification guidance makes command-specific browser/profile selection
  explicit so agents do not forward direct-command flags to `integrate`.
- Native pilot distinguishes pinned visibility-assertion mismatch diagnostics
  from infrastructure exceptions and missing/unknown error evidence, even when
  Maestro returns exit 1 with a FAILED assertion command.
- Late native-pilot cancellation invalidates both report projections before
  propagating the signal, including final source checks and report publication.
- The real-browser live-navigation cancellation test now waits for its hanging
  request before aborting, rather than racing browser startup with a wall-clock
  timer. Its cancellation-cleanup deadline and evidence assertions are unchanged.

### Added

- Native storage preflight and sanitized prerequisite recovery actions;
  point-to-point drag authoring with exact command binding and required outcome
  assertion; separate evidence-bound human review JSON/HTML records.
- Native integration opt-in finite infrastructure retries and `--resume` for
  explicitly replay-safe scenarios, with source/engine/device/suite/context and
  original-evidence verification. Attempt and reuse provenance is present in
  synchronized JSON/HTML, without certifying real-device or release readiness.

- Checkout-local `ui-eval-verify` agent guidance, a candidate feature-verification
  workflow, and a Basic Web feature map referencing existing assertions and
  coverage gaps. Maps are review aids only; CLI/report contracts, runtime scope
  and acceptance are unchanged.

- Optional `VerificationPlan` contracts and reusable evidence reconciliation in
  integration JSON/HTML. Missing environments, stale evidence and required visual
  inspection cannot pass. Plan-free suites retain behavior. No human approval or
  physical-device evidence ingestion is added.

- `integrate` accepts experimental `native-pilot` suites with explicit simulator
  selection, strict original report/command/PNG verification and source metadata.
  Optional candidate-owned sessions remain alive across scenarios and require
  bounded ready/stop acknowledgement and process cleanup. Native integration
  preserves existing pilot evidence limits and does not certify store releases.

- Experimental native pilot supports bounded literal text entry/erasure and
  directional swipes, with exact command evidence binding. These
  interactions do not replace visibility assertions or establish release readiness.

- System design overview with Mermaid diagrams for execution modes, the Web
  evidence pipeline and complete integration acceptance, including the separate
  iOS Simulator pilot. README, Agent docs and
  CLI help clarify the existing Agent terminal exit mapping separately from
  Web/integration outcomes; runtime exit behavior is unchanged.
  Real-browser popup assertions accept rejection at either the click or following
  checkpoint while requiring a failed run and blocked capture.
- Pinned-source `integrate` suites for mandatory Web and experimental WeChat
  scenarios, once-per-invocation prepare, before/after checks and stage durations.
  Canonical `summary.json` and derived `summary.html` include external failures,
  scope, capability limits and original evidence links. Missing/foreign evidence,
  unsettled cleanup, and candidate/engine drift cannot pass.
- Generated engine-pin/integration schemas and a synthetic prepared Web built-CLI
  verifier. Existing evaluate/Agent/pilot contracts, exit codes and storage formats
  remain unchanged. Consumer wrappers migrate explicitly; native iOS support
  is added through the experimental native-suite extension described above.

- Native-pilot projects may explicitly set `restartApp: false` to reuse an App
  prepared by candidate setup. Omitted values retain stop/relaunch behavior;
  command evidence binds the selected launch policy.
- Separate experimental `native-pilot doctor/evaluate` for an explicitly selected
  iOS Simulator and Maestro 2.9.0. Restricted JSON scenarios, bound command
  evidence, decoded PNGs and synchronized JSON/HTML reports have their own
  generated schemas and library namespace. Web policies and release assurance
  remain outside this pilot.
- Experimental `wechat-pilot` command and `wechatPilot` API namespace for
  declared interactions and validated PNG screenshots in WeChat DevTools through
  the installed official CLI. A separate result/schema family records source
  and compiled-file identities, missing steps, state restoration, and JSON/HTML
  reports. This does not extend Web gates or certify phone-WeChat rendering.

- Optional local/remote execution profiles for `doctor`, `evaluate`, and Agent
  suites. Remote runs bind a clean frontend commit and declared backend/API,
  feature-flag or data versions, verify bounded metadata before/after capture,
  and refuse local server ownership, mock fixtures and product repair.
- Agent mandatory scenario floors, reviewed optional pools, append-only
  suggestions and a full-scope fallback. JSON/HTML summaries record the selected
  scope. Remote infrastructure retries re-capture all selected scenarios.
  Existing inputs remain valid; older strict readers need the updated schemas
  for new optional report, manifest and summary fields. Evaluator versions,
  exit codes and the local store format are unchanged.

- Optional canonical report `metrics`, binding raw evaluator measurements used
  for gates, including a zero changed-pixel ratio. Existing reports without the
  field remain readable; older strict-schema readers need the updated source
  revision for new output. These measurements are not calibrated quality scores.

- Compact `web-default` policy authoring, expanded into the existing sealed
  policy with shared mandatory core evaluators and hard gates. Complete policy
  documents remain accepted; duplicate additions cannot replace profile defaults.
- Generated Agent suite and terminal-summary schemas. Agent result types now
  derive from TypeBox, and terminal values are validated before JSON/HTML handoff.

- Agent terminal runs now publish a responsive, print-friendly `summary.html`
  acceptance dashboard beside canonical `summary.json`. It aggregates required
  dimensions, project/API checks, interaction and visual scenarios,
  candidate/reference/diff evidence, detailed report links, changed files, and
  the repair iteration timeline. Text CLI output presents HTML first, JSON
  output includes both paths, and failure to publish the human report fails the
  Agent command closed.

- Public source hosting at `https://github.com/budded-water/ui-eval` with GitHub
  Private Vulnerability Reporting enabled; the project remains `UNLICENSED`,
  unpublished as a package, and without a support promise.
- Standalone `init`, `doctor`, and `evaluate` CLI with a buildable package bin
  and programmatic entry point.
- Contract compiler, Playwright web capture adapter, deterministic evaluators,
  policy engine, local CAS/run store, and JSON/HTML reporting pipeline.
- Generated JSON Schemas, a dependency-free executable web example, and CI
  coverage for unit, schema, documentation, build, package, and real Chromium
  paths.
- Standalone current-capability documentation for architecture, contracts, security, integration, development, release readiness, limitations, roadmap, and repository governance.
- ADR 0002 defining a design-source-neutral and platform-neutral constraint
  contract, and a `measure-capture-noise` script that derives an observed
  run-to-run noise floor instead of hand-picking tolerances.
- Reference Tailwind v4 design-token producer under `src/design-adapters/`, with
  a `design:import` entry point. It parses declarative CSS only, resolves
  `var()` and a restricted `calc()` subset, normalizes OKLCh/hex/rgb to sRGB
  components and rem/px to logical pixels, and reports every token it could not
  resolve instead of dropping it. It emits a token set, not a sealed contract.
- `design:check`, a read-only drift guard that compares the Tailwind producer's
  `valueSets` and `scales` with a sealed geometry config while leaving
  policy-authored `ranges` outside the producer ownership profile. Drift exits
  `1`; invalid or unresolved input fails closed with exit `2`.
- Bounded `mock-server` fixture configs and per-matrix-variant loopback fixture
  lifecycle. Exact fixed routes are sealed before capture, cannot forward or
  redirect, and may be marked required so an unused fixture becomes
  infrastructure failure instead of manufactured data-flow coverage.
- Final run reports are published only after owned candidate and fixture server
  cleanup succeeds, so a cleanup failure cannot leave a misleading pass report.
- Font stabilization no longer follows its bounded status check with an
  unbounded `document.fonts.ready` wait between matrix variants.
- Browser navigation receives the same bounded default as other Playwright
  operations before the first candidate request, including origin-guard
  response preflights.
- Browser-context shutdown drains origin-guard route callbacks and tolerates
  response disposal racing an explicit abort.
- Shared value normalization under `src/normalize/`, a normalized property space
  and web evidence normalizer, and the five constraint kinds from ADR 0002 under
  `src/evaluators/geometry/`. A found defect is reported as a defect while
  unreadable values are counted separately, so a coverage gap never masks a
  failure and an unmatched or unreadable constraint never passes.
- `design:audit`, an offline analysis entry point that composes the token
  producer, the evidence normalizer, and the constraint kinds over an existing
  run. It is not a gate and does not affect any run disposition.
- Runnable `geometry@0.1.0` evaluator. A policy that registers it evaluates the
  five constraint kinds against structured web evidence and contributes
  `geometry.violations`, `geometry.failedConstraints`, and
  `geometry.indecisiveConstraints` metrics, geometry coverage counts, and
  `design-candidate` findings. Its config is the new
  `geometry-evaluator-config.schema.json`, sealed through the existing
  `configPath` mechanism. A policy that does not register it is unaffected.

### Changed

- Canonical source hosting now uses the `budded-water/ui-eval` personal public
  repository. Repository metadata, documentation, and the private security
  reporting link point to the same destination.

- New `init` and example smoke scenarios request screenshot, console, network,
  and crash by default. DOM, computed styles, layout, and trace remain explicit
  supported requests. Existing authoring files are not rewritten by `init`.
- The root library API now names executable web contracts. Generic native,
  design-binding, and governance imports move to the explicit `forwardContracts`
  namespace; their wire contracts remain available. Existing consumers of those
  former root names must update imports for this source revision.
- Extracted coverage, geometry evidence loading, normalized decision-evidence
  digests, report capability projection, and pure Agent assessment from the
  orchestration modules. Gate and local artifact types derive from shared contracts.
- Shared owned-process signaling for server and Agent commands, with bounded
  collection, graceful/forced timeout cleanup, and cancellation propagation.

- Widened `DesignContract` from image-only to also carry a normalized token set
  of value sets, scales, and ranges, plus a `structured` source kind and an
  optional `targets` list. Existing image-only contracts remain valid unchanged.
  Declared capabilities and present payloads must now agree, unbounded and
  inverted ranges are rejected, and token identifiers must be unique. A
  standalone `DesignContract` is not bound at evaluation time; the optional
  geometry evaluator instead consumes a token set sealed in its policy config.
- Named the currently executable public authoring contracts
  `ProjectConfigSchema` and `WebScenarioSourceSchema`, distinct from the forward
  multi-platform scenario envelope.

### Fixed

- Browser cancellation conformance now aborts after its hanging navigation
  request starts, preserving the cleanup budget while avoiding a startup race
  on slower CI runners.

- Agent visual acceptance requires each variant's explicit pixel measurement;
  equal screenshots can pass without a finding, while missing measurements and
  failed or inconclusive reports cannot be covered by another variant's result.
  Inconclusive visual comparisons remain infrastructure retries rather than
  product repair, even when scenario execution itself was valid.
- Browser close failures and expired capture cancellation cleanup propagate as
  `OWNED_RESOURCE_CLEANUP_INCOMPLETE`. Final evaluation reports are withheld;
  Agent failure records retain `cleanupSettled` and block further work when
  cleanup is incomplete, even if the outer evaluator Promise has settled.

- Geometry retains missing planned checkpoints as invalid coverage and compares
  equality peers across checkpoints within one evaluation. Cross-variant and
  cross-scenario comparison remains unsupported. Missing geometry without an
  observed product defect is inconclusive, and normalized evidence identity
  includes decision-relevant layout/style artifacts when geometry runs.
- HTML geometry/typography capability labels derive from canonical coverage
  and actual execution instead of a fixed unsupported label.
- Agent plateau uses continuous `progressScore` independently of strict
  acceptance score. Evidence reuse compares source snapshots after checks;
  repair-request source identity hashes file contents instead of changed paths.
  Snapshots preserve NUL-delimited Git paths, executable mode, and symlink
  targets without following symlinks or buffering whole source files.
- Real-browser navigation assertions allow an asynchronous keyboard navigation
  failure to be attributed to its checkpoint while still requiring failed
  capture, no retained checkpoint evidence, and no external request.

- Infrastructure-only Agent retries no longer count toward product score
  plateau detection. They consume the finite iteration budget and can end as
  `exhausted`, but never masquerade as repair stagnation or invoke product
  repair. Accepted immutable scenario evidence is reused only while source
  state remains unchanged, so the retry runs failed or unexecuted scenarios
  instead of repeating all live browser/API work; any repair clears the reuse
  set.
- Diagnostic scenario reports with `infra-error` or `invalid-evidence`
  execution outcomes no longer enter product repair. Report presence improves
  diagnosis but cannot reclassify non-valid evidence as a candidate defect.
- Agent scenario timeouts now block immediately when evaluator cleanup misses
  its bounded grace period. A run cannot repair, reuse evidence, or later claim
  acceptance while browser resources may still be live.
- The executable CLI now exits explicitly after awaited report publication and
  bounded cleanup, preventing cancelled third-party browser handles from
  keeping a terminal command resident. Programmatic APIs retain process
  ownership and never force exit.

- Normalized `lab()` and `oklab()`, the notations Chromium serializes computed
  colors into when a stylesheet declares `oklch()`. Without them every correctly
  tokenized color was counted as unreadable while only hardcoded hex and rgb
  values were compared, so a color constraint silently checked a biased subset
  of the page.

- Made the packaged CLI entry independent of its invocation path so package
  manager bin symlinks execute instead of silently exiting.
- Serialized owned Playwright context/browser shutdown so an abort after trace
  finalization cannot race concurrent close operations and stall cleanup.
- Isolated candidate-server lifecycle per matrix variant. An owned server is now
  stopped before the next variant starts, preventing generated run artifacts
  from driving a live framework watcher into a stalled second capture; cleanup
  failure causes the matrix to fail closed. Reused servers remain unowned and are
  identity-checked for each variant.

### Security

- Added fail-closed byte, image-dimension, pixel-area, and file-stability
  budgets for screenshots, local PNG references, and Playwright traces.
