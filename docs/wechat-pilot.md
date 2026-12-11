# WeChat DevTools pilot

This experimental adapter runs declared UI interactions and captures raw PNGs
in WeChat DevTools through its installed official `wechatide` CLI. It is a
separate `wechat-pilot` command and result contract, not the Web `evaluate`
pipeline or a real-device release gate.

Candidate repositories own `ui-eval/wechat.json`, referenced scenarios, a
synthetic API fixture and a dedicated compiled runtime project. The engine
does not build the candidate, install DevTools, log in, approve authorization,
submit payments or publish a mini program. No new driver dependency is needed.

The CLI must be authorized for the configured client, logged in and compatible
with the declared skill version. Pending authorization and unavailable evidence
are inconclusive, never passes. Commands use bounded argv subprocesses and
operate only on the declared runtime project.

Evaluation opens that dedicated project in `fullMode`. In a controlled DevTools
run, switching an initialized window to `liteMode` left the first storage API
call waiting for an automator response; the same scenario completed in
`fullMode`. The editor/debugger may therefore be visible during evaluation.
This does not change the declared project, readiness checks, deadlines, state
restoration or evidence requirements. It is not a guarantee that every DevTools
transport failure is resolved.

Compiled files must stay inside the dedicated runtime. Private DevTools
configuration overrides are rejected. Missing action acknowledgements cannot
pass. If process or state cleanup is incomplete, the runtime lock remains:
inspect owned processes, close the pilot window and regenerate the dedicated
runtime before removing its lock and retrying. Signal cleanup has a bounded
35-second CLI budget, including the 30-second state-restoration budget.

Run from an authorized, pinned engine checkout:

```sh
bun run ui-eval wechat-pilot doctor --project-root /path/to/candidate
bun run ui-eval wechat-pilot probe --project-root /path/to/candidate
bun run ui-eval wechat-pilot evaluate login-controls --project-root /path/to/candidate
```

Use `--driver /absolute/path/to/wechatide` when the bundled CLI is not on PATH.
`--format json` emits one machine payload. Evaluation publishes validated
`report.json` and `report.html` with declared assertions and PNG screenshots in
`.ui-eval/wechat-runs/`. Generated output is private local evidence, ignored by
Git. The candidate integration owns backend and account isolation.

An integration that owns a dedicated window for a batch can pass
`evaluate <scenario> --reuse-runtime <prior-runtime-digest>` after a successful
scenario with completed cleanup. The compiled runtime must still have the same
fingerprint. A bounded current-page call scoped to the dedicated project
confirms the window before the adapter skips opening it. If a settled probe
cannot find the connection or page, the adapter opens the dedicated window
normally. Response-binding errors, pending authorization and unsettled
processes stop evaluation. The integration still owns opening the first
window and closing it at batch end. Every scenario keeps its storage, mock,
assertion, screenshot and fingerprint checks.

The first pilot supports navigation, tap, input, explicit text/page assertions
and screenshots. It does not certify Web DOM/CSSOM geometry, crash/network
coverage, accessibility, design conformance, backend compatibility, payment,
phone-number authorization or actual mobile-WeChat rendering. Source and
compiled runtime digests are recorded and checked around capture; they do not
prove that DevTools executed exactly those bytes throughout the run.

Schema sources, generated schemas and this document describe the same pilot.
Scenario JSON is canonical for acceptance scope; the report records actual
coverage, including missing steps. Runtime project configuration and candidate
build output are a second source of state: the integration must regenerate
them from the reviewed candidate inputs before running evaluation.

For a DevTools base library that provides synchronous batch storage APIs, a
scenario can set `batchStorage: true`. The adapter first validates backups of
all declared keys, uses native batch reads and writes when there are multiple
values, and removes keys individually before writes to free storage capacity.
Cleanup removes initially absent keys and restores previous values, including
after a partially applied write. An unacknowledged restore invalidates the run
and retains the runtime lock. The scenario continues to declare storage keys
and values as JSON.

Use `restartAppAfterStorage: ["session"]` when a scenario needs the App's launch
lifecycle to read its declared storage. List the declared storage keys that
must retain their staged values or absence after launch. Startup may update
other declared keys, such as caches. The adapter stages storage, requests an
official simulator refresh, and checks the new App generation and selected
storage in the same runtime call before the scenario's mocks and steps. Missing
restart or storage evidence stops capture. Pending confirmation, cancellation,
or a refresh that remains unconfirmed after the deadline leaves the runtime
locked for recovery. The adapter has a separate, 30-second budget to restore
declared storage and mocks. Integration checks for a retained lock before
preparation and each check. The `ui-eval/wechat.json` manifest must be readable
before integration begins so the runner can locate the dedicated runtime.

## Diagnose before accepting

`doctor` checks CLI readiness only. `probe` reads the current page and storage-key
count from an already-open synthetic runtime. It uses the runtime lock and
integrity checks, writes no application storage, and never opens or restarts a
window. Its JSON/text response is transport evidence, not an acceptance report.

Failed calls record bounded diagnostics: phase, tool, failure code, elapsed and
budget milliseconds, exit code. Phases separate readiness, open, state, action,
evidence and cleanup. Raw output, identities, arguments, storage contents and
pending task IDs are excluded. The known automator timeout has its own code.
Diagnostics never change acceptance or authorize an automatic retry.

Each evaluation report also includes cumulative driver timings grouped by
phase and tool, with call counts, failed-call counts and elapsed milliseconds.
The report times source and compiled-runtime identity checks before and after
capture separately. Total evaluation time stops before report publication and
includes work between commands, such as assertion polling delays. Driver timings
describe command round trips and cannot split internal driver wait time from
other driver work. Timings contain no command arguments, output or storage data.
They are diagnostic only. Older reports without timings remain readable.

Attempted steps also record elapsed milliseconds by step index and action in
the original JSON and HTML report. Step time includes the operation, waiting
inside the driver, and any assertion polling in the adapter. An infrastructure
failure can leave a step without a usable result even when a duration exists.
Later steps that were never attempted have no duration. Timing cannot separate
the driver's internal selector wait from its transport or execution time.

## Record a visual observation

Before capture, declare `reviews` in `ui-eval/wechat.json`, each with `id`,
`scenarioId`, `checkpointId` and a concrete visual `criterion`. After inspecting
the original PNG, run:

```sh
bun run ui-eval wechat-pilot review --project-root /path/to/candidate \
  --report .ui-eval/wechat-runs/EXECUTION/report.json --review spacing \
  --decision pass --reviewer operator --note 'Inspected the original checkpoint image'
```

The private JSON/HTML pair under `.ui-eval/wechat-reviews/` binds source, original
report, checkpoint PNG and declared criterion. Recording revalidates original
evidence and unchanged source. Failed/inconclusive runs cannot receive a review.
The original human report must exactly render the validated JSON and its image
references; unrelated or modified original HTML is rejected. Available visual
failures remain failures when another applicable run lacks its observation.
The automated result is unchanged. Aliases are self-reported, not authenticated
identity or approval. Review exits are pass 0, fail 1 and inconclusive 2.

## Reconcile a declared scope

For a focused run, use the shared [screenshot scope preflight](verification-plans.md#check-screenshot-scope-before-capture)
before building or opening DevTools.

Track a `VerificationPlan` under `ui-eval/` before capture. A visual requirement
names its criterion with `visualReview: true` and `visualReviewId`. Write a private
scope containing `apiVersion: uieval.io/wechat-assessment-v1`,
`kind: WechatAssessmentScope`, `verificationPlan`, `reports` and `reviews` paths.
Run `wechat-pilot assess --scope .ui-eval/scope.json --project-root <root>`.
It revalidates original reports, PNGs and review pairs, then writes a verification
record and human report under `.ui-eval/wechat-assessments/`.

Code, UI and release conclusions remain separate. This supplies L4 DevTools
evidence only. Real GPS, system permission prompts, mobile networks, overseas
tile coverage and experience-version selection need separate evidence. Missing
L5 requirements remain pending even when simulator UI passes. Conflicting
observations require an explicit scope choice; no newest-win rule is used.
Assessment uses verification exit codes 0/1/2/3. Captured runtime digests remain
provenance; later review validates original artifacts, not a subsequent build.
