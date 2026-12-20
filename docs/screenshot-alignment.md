# Screenshot alignment

`bun run design:assess` runs declared visual checks on two already captured
screens. Use it alongside a browser or native pilot. It consumes local data and
does not start a browser, change application source, or promote a visual result
to a release verdict.

## Define the comparison

Identify the user-visible state first. Record the host, viewport family, theme,
locale and the stable fixture facts that distinguish this state. Record whether a control
is idle, hovered, pressed or focused. For an idle mobile reference captured
in a browser, move the pointer away from the panel and wait for finite
transitions before reading computed styles or saving pixels. A screenshot
of the empty form and one with an uploaded document need separate comparisons.
Use recognized state evidence from the owning UI run to attach a capture to its
assigned case. The assessor checks agreement of the declared state and mode.
It cannot determine independently that two arbitrary captures depict the same
business state.

Pin the original design image by SHA-256. Pin the candidate original image
digest from its execution artifact. Record separate content frames when one
host has a system toolbar or an image includes a device frame. Establish a
reference before examining the candidate's failures, and record any deliberate
product or platform difference in the applicable check's rationale.

## Collect the evidence

Use the existing Web or native capture workflow, including the steps that
reach the state and exercise material actions. Compare captures from stable
fixtures. Keep variable fields and system UI scoped to explicit regions that
are relevant to each check.

For Web checkpoints, use [targeted geometry constraints](integration.md#84-author-the-config-and-register-the-evaluator)
when a named control exposes layout and computed style. Assert its text and
actions through the scenario. Use screenshot checks for painted content, native
regions and any other criterion that requires pixels.

The optional `scripts/inspect-macos-visual.swift` can inspect a PNG locally on
macOS. It produces an sRGB PNG and a JSON observation of text, position and
recognition confidence. It does not access a hosted model. Use the full native
image as the source, retain both digests, and keep screenshots with customer
information out of tracked files and public PRs.
Normalize color-managed captures before assessment. The command accepts PNGs
tagged sRGB or untagged PNGs from an sRGB pipeline. Embedded profiles and
additional gamma or chromaticity metadata require normalization first.

```sh
swiftc scripts/inspect-macos-visual.swift -o /tmp/inspect-macos-visual
/tmp/inspect-macos-visual screenshot.png normalized.png inspection.json zh-Hans
```

Use `--pixels-only` in place of the language when measuring surfaces and
assets without text recognition. It emits no text observations and cannot
establish a text check by itself.

On a Mac with the Swift command-line tools, verify the normalization round
trip with `UI_EVAL_VERIFY_MACOS_VISUAL=1 bun run test src/verification/design-alignment.test.ts`.

Either normalizer mode produces a measurement receipt. Keep it alongside the
comparison, and project only the evidence schema fields when preparing an
input for `design:assess`. Choose the actual state and rendering mode of the
captured fixture.

    jq --arg state entry --arg mode portrait \
      '{state:$state,mode:$mode,sourceSha256,pngSha256,text}' inspection.json > evidence.json

Use the optional `scripts/inspect-macos-focused-text.py` when a small label
falls below full-frame OCR confidence. Declare a workflow state, mode, scale
from one to four, and known regions in original screenshot pixels. Run the
same crop plan for prior and current candidates. The original text stays in
evidence. A crop that matches exactly one full-frame observation can
upgrade that observation's confidence while retaining the original bounds. Additional
crop observations are reconciled in a stable order. An overlapping fragment
of a possible longer line cannot upgrade the copy evidence. Crop-only text
stays below the confidence required for exact-copy or anchor checks. The tool
records the image and crop digests. It adds observations without claiming complete text
coverage.

    python3 scripts/inspect-macos-focused-text.py /tmp/inspect-macos-visual \
      normalized.png inspection.json crop-plan.json new-focused-output

A crop plan has this shape. Its coordinates must fit the declared viewport.

    {"state":"entry","mode":"portrait","scale":3,
     "regions":[{"id":"field-label","x":100,"y":200,"width":160,"height":30}]}

Use the generated `evidence.json` with the original `normalized.png` in
`design:assess`. Store the generated `receipt.json` beside the result.

The consumer binds measurements to the declared case and extracts interaction
status from the run that owns the candidate screenshot. A consumer should
check the run's plan, source, screenshot identity and cleanup before using its
measurements. The assessor verifies declared image digests and prerequisites
but does not attest the trustworthiness or freshness of a supplied receipt.

## Evaluate and investigate

```sh
bun run design:assess contract.json reference.json reference.png \
  candidate.json candidate.png "$ORIGINAL_CANDIDATE_SHA256"
```

The [contract schema](../schemas/design-alignment-contract.schema.json) and
[evidence schema](../schemas/design-alignment-evidence.schema.json) are generated
from the same definitions the evaluator validates.

The contract format is `design-alignment/1`. It declares `screen`, `state`,
`mode`, `referenceSha256`, a `referenceFrame` and `candidateFrame`, the
`required` dimensions, and an array of checks with distinct IDs and a
`basis`. Position and rectangle coordinates are top-left normalized units.

| Check | What it observes |
| --- | --- |
| `text` | An exact visible label after Unicode and whitespace normalization. A confidently recognized alternative from `unexpectedLabels` establishes a mismatch. Passing an absence check requires both a visible state witness and a complete inventory of visible semantic labels covering the checked region. Unmatched OCR remains pending. |
| `layout` | The normalized bounds of one clearly recognized text anchor in each declared content frame. A second possible match leaves the result pending. |
| `fill` | The dominant opaque sRGB color in two regions. A region may follow a visible text anchor so a moved control does not redirect its color sample to the background. |
| `region` | The aspect ratio and changed-pixel ratio of an icon or other explicitly declared region. The default counts visible color differences, including anti-aliased pixels. Changes in opacity count independently. A declared `colorTolerance` can ignore smaller color deltas independently of the allowed changed-pixel fraction. Fractional crops use their declared origins and weight changed pixels by covered area. Very large patches remain pending. |
| `texture` | The share of an opaque surface within three sRGB levels per channel of the region's median color. Useful for detecting a blank or lightly dithered surface. It cannot prove a live map provider rendered correctly. |
| `interaction` | The observed result of an identified action from the consumer's candidate-bound execution receipt. |

Both evidence inputs provide `state`, `mode`, `sourceSha256` and
`pngSha256`. They can include `text` records containing `value`,
`confidence` and `bounds`. The candidate can include `interactions` with
`action`, `status` and `receiptSha256`. Only a capture adapter that verifies
the rendered semantic controls and their complete labels should supply their
normalized bounds in `textCoverage`. A check may use a covered rectangle
or any rectangle contained by it. Use upright, still, non-interlaced 8-bit sRGB
PNGs without EXIF orientation metadata.
Higher-precision evidence remains pending. The macOS normalizer
requires opaque input because its drawing surface premultiplies color channels.
The comparison command can read already-normalized translucent 8-bit PNGs.

Exit 0 means all declared checks and dimensions passed. Exit 1 means one or
more failed. Exit 2 means the inputs could not establish a decision. Obscured
text, ambiguous anchors, missing dimensions and mismatched image digests do
not count as passes. Keep visual criteria and required device or service tests
in the project's acceptance record.

Before scaling a new comparison, run one known incorrect screenshot or
controlled mutation against the same contract. Confirm the intended check
fails, then run the corrected frame without widening the threshold. Keep
unclear screenshot pairs and missing reference states pending. A single
pixel score can hide a missing button or a wrong caption, while exact full-page
diffs can flag renderer differences. Match each rule to the evidence it can
actually establish.
