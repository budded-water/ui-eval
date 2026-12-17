import { describe, expect, it } from "vitest"

import type { GeometryEvaluatorConfig } from "../../contracts/model"
import { GeometryEvaluatorConfigSchema } from "../../contracts/schemas"
import { ContractValidationError, validateGeometryEvaluatorConfig, validateLayoutEvidencePayload, validateSchema, validateStylesEvidencePayload } from "../../contracts/validation"

import { evaluateGeometryEvidence } from "./evaluator"

const config: GeometryEvaluatorConfig = {
  tokenSet: {
    valueSets: [
      {
        id: "palette",
        valueKind: "color",
        values: [{ r: 255, g: 255, b: 255, alpha: 1 }],
      },
    ],
  },
  constraints: [
    {
      id: "fill-in-palette",
      kind: "value-in-set",
      property: "fill.color",
      valueSetRef: "palette",
    },
  ],
}

const checkpoint = (checkpointId: string, backgroundColor: string, exactTargets = false) => ({
  checkpointId,
  layout: validateLayoutEvidencePayload({
    schemaVersion: exactTargets ? "uieval.layout/v1alpha2" : "uieval.layout/v1alpha1",
    renderSpace: {
      logicalWidth: 800,
      logicalHeight: 600,
      logicalUnit: "css-px",
      orientation: "landscape",
      deviceScaleFactor: 1,
      screenshotWidthPx: 800,
      screenshotHeightPx: 600,
    },
    nodes: [
      {
        nodeId: "1",
        rect: { x: 0, y: 0, width: 10, height: 10 },
        visible: true,
      },
    ],
  }),
  styles: validateStylesEvidencePayload({
    schemaVersion: "uieval.styles/v1alpha1" as const,
    nodes: [{ nodeId: "1", computedStyle: { backgroundColor } }],
  }),
})

describe("geometry evaluator", () => {
  it.each(["rgb(255junk 255 255)", "rgb(255 255 255 / 1 / 0)"])("retains invalid coverage for malformed color %s", (color) => {
    const result = evaluateGeometryEvidence(config, [checkpoint("ready", color)])
    expect(result.coverage).toMatchObject({ expected: 1, evaluated: 0, passed: 0, invalid: 1 })
    expect(result.metrics["geometry.indecisiveConstraints"]).toBe(1)
    expect(result.findings).toEqual([])
  })

  it.each(["400junk", "400px", "0x190", "0", "1001", "400 700", "\u00a0400"])("retains invalid coverage for unusable font weight %s", (fontWeight) => {
    const evidence = checkpoint("ready", "#ffffff")
    evidence.styles = validateStylesEvidencePayload({ schemaVersion: "uieval.styles/v1alpha1", nodes: [{ nodeId: "1", computedStyle: { fontWeight } }] })
    const result = evaluateGeometryEvidence({
      tokenSet: { ranges: [{ id: "weights", unit: "unitless", min: 0, max: 2000 }] },
      constraints: [{ id: "weight", kind: "value-in-range", property: "text.weight", rangeRef: "weights" }],
    }, [evidence])
    expect(result.coverage).toMatchObject({ expected: 1, evaluated: 0, passed: 0, invalid: 1 })
    expect(result.results[0]).toMatchObject({ comparedNodes: 0, unnormalizableNodes: 1 })
  })

  it.each(["normal", "bold", "1", "1000", "+400.5", "4e2"])("preserves usable font weight %s", (fontWeight) => {
    const evidence = checkpoint("ready", "#ffffff")
    evidence.styles = validateStylesEvidencePayload({ schemaVersion: "uieval.styles/v1alpha1", nodes: [{ nodeId: "1", computedStyle: { fontWeight } }] })
    const result = evaluateGeometryEvidence({
      tokenSet: { ranges: [{ id: "weights", unit: "unitless", min: 1, max: 1000 }] },
      constraints: [{ id: "weight", kind: "value-in-range", property: "text.weight", rangeRef: "weights" }],
    }, [evidence])
    expect(result.coverage).toMatchObject({ passed: 1, invalid: 0 })
  })

  it("keeps a zero-denominator ratio out of passing coverage and metrics", () => {
    const evidence = checkpoint("ready", "#ffffff")
    evidence.layout.nodes[0].rect.height = 0
    const result = evaluateGeometryEvidence({
      tokenSet: { ranges: [{ id: "aspect", unit: "ratio", min: 1, max: 2 }] },
      constraints: [{ id: "aspect", kind: "ratio", numerator: "box.width", denominator: "box.height", rangeRef: "aspect" }],
    }, [evidence])
    expect(result.coverage).toMatchObject({ expected: 1, evaluated: 0, passed: 0, invalid: 1 })
    expect(result.metrics["geometry.indecisiveConstraints"]).toBe(1)
    expect(result.findings).toEqual([])
  })
  it("reports metrics, coverage, and findings per checkpoint", () => {
    const result = evaluateGeometryEvidence(config, [
      checkpoint("ready", "#ffffff"),
      checkpoint("after-scroll", "rgb(1, 2, 3)"),
    ])

    expect(result.metrics).toEqual({
      "geometry.violations": 1,
      "geometry.failedConstraints": 1,
      "geometry.indecisiveConstraints": 0,
    })
    // One constraint per checkpoint is one unit of coverage.
    expect(result.coverage).toEqual({
      expected: 2,
      evaluated: 2,
      passed: 1,
      failed: 1,
      unsupported: 0,
      invalid: 0,
    })
    expect(result.findings).toHaveLength(1)
    expect(result.findings[0].checkpointId).toBe("after-scroll")
  })

  it("checks only the bound control at the bound checkpoint", () => {
    const expected = checkpoint("quote-ready", "#ffffff", true)
    Object.assign(expected.layout.nodes[0], { uiId: "primary-action", exactUiId: "primary-action", targetable: true })
    // A longer ID can share a legacy prefix without sharing the exact identity.
    expected.layout.nodes.push({ nodeId: "2", uiId: "primary-action", rect: { x: 0, y: 0, width: 10, height: 10 }, visible: true })
    expected.styles.nodes.push({ nodeId: "2", computedStyle: { backgroundColor: "#000000" } })
    const otherState = checkpoint("before-quote", "#000000")
    otherState.layout.nodes[0].uiId = "primary-action"

    const scoped = { ...config, constraints: config.constraints.map((constraint) => ({
      ...constraint, target: { checkpointId: "quote-ready", uiId: "primary-action" },
    })) }

    const evaluate = () => evaluateGeometryEvidence(scoped, [otherState, expected])
    expect(evaluate().results).toEqual([expect.objectContaining({ status: "passed", checkpointId: "quote-ready", matchedNodes: 1 })])

    expected.styles.nodes[0].computedStyle.backgroundColor = "#000000"
    expect(evaluate().findings).toEqual([expect.objectContaining({ checkpointId: "quote-ready", explanation: expect.stringContaining("primary-action") })])
    expected.styles.nodes[0].computedStyle.backgroundColor = "#ffffff"
    expect(evaluate().coverage).toMatchObject({ expected: 1, passed: 1 })
  })

  it("keeps missing, unplanned and ambiguous target evidence out of passing coverage", () => {
    const evidence = checkpoint("quote-ready", "#ffffff", true)
    const scoped = { ...config, constraints: config.constraints.map((constraint) => ({
      ...constraint, requireMatch: false, target: { checkpointId: "quote-ready", uiId: "primary-action" },
    })) }
    const evaluate = () => evaluateGeometryEvidence(scoped, [evidence]).results[0]
    expect(evaluate()).toMatchObject({ status: "invalid", invalidReason: "no-match" })
    Object.assign(evidence.layout.nodes[0], { uiId: "primary-action", exactUiId: "primary-action" })
    expect(evaluate()).toMatchObject({ status: "invalid", invalidReason: "missing-evidence" })
    Object.assign(evidence.layout.nodes[0], { targetable: true })
    expect(evaluateGeometryEvidence(scoped, [evidence], ["before-quote"]).results[0]).toMatchObject({ status: "invalid", invalidReason: "missing-evidence" })
    expect(evaluateGeometryEvidence(scoped, [], ["quote-ready"]).results[0]).toMatchObject({ status: "invalid", invalidReason: "missing-evidence" })
    evidence.styles.nodes[0].computedStyle.backgroundColor = "#000000"
    evidence.layout.truncated = true
    expect(evaluate()).toMatchObject({ status: "invalid", invalidReason: "truncated-evidence", violations: [] })
    evidence.layout.truncated = false
    evidence.layout.nodes.push({ ...evidence.layout.nodes[0], nodeId: "2", visible: false })
    expect(evaluate()).toMatchObject({ status: "invalid", invalidReason: "ambiguous-target" })
  })

  it("rejects a bad token reference even when a targeted checkpoint has no evidence", () => {
    expect(() => evaluateGeometryEvidence({ tokenSet: {}, constraints: [{
      id: "fill", kind: "value-in-set", property: "fill.color", valueSetRef: "unknown",
      target: { checkpointId: "quote-ready", uiId: "primary-action" },
    }] }, [], ["quote-ready"])).toThrow("unknown value set 'unknown'")
  })

  it("rejects a target ID that cannot fit in the UTF-8 capture budget", () => {
    const oversized = { ...config, constraints: config.constraints.map((constraint) => ({
      ...constraint, target: { checkpointId: "quote-ready", uiId: "界".repeat(86) },
    })) }
    expect(validateSchema(GeometryEvaluatorConfigSchema, oversized)).toMatchObject({ success: false })
    expect(() => validateGeometryEvaluatorConfig(oversized)).toThrow(ContractValidationError)
  })

  it("counts an undecidable constraint without letting it pass", () => {
    const result = evaluateGeometryEvidence(config, [
      checkpoint("ready", "color-mix(in srgb, red, blue)"),
    ])
    expect(result.metrics["geometry.violations"]).toBe(0)
    expect(result.metrics["geometry.indecisiveConstraints"]).toBe(1)
    expect(result.coverage.passed).toBe(0)
    expect(result.coverage.invalid).toBe(1)
  })

  it.each([["#ffffff", "invalid"], ["#000000", "failed"]])("retains %s observations from a truncated snapshot as %s", (color, status) => {
    const partial = checkpoint("ready", color)
    partial.layout.truncated = true
    expect(evaluateGeometryEvidence(config, [partial]).results[0].status).toBe(status)
  })

  it("requires an explicit completeness flag on legacy layout evidence at the cap", () => {
    const evidence = checkpoint("ready", "#ffffff")
    evidence.layout.nodes = Array.from({ length: 5_000 }, (_, i) => ({ ...evidence.layout.nodes[0], nodeId: String(i) }))
    evidence.styles.nodes = evidence.layout.nodes.map(({ nodeId }) => ({ ...evidence.styles.nodes[0], nodeId }))
    const [result] = evaluateGeometryEvidence(config, [evidence]).results
    expect(result).toMatchObject({ status: "invalid", invalidReason: "truncated-evidence", matchedNodes: 5_000 })
    evidence.layout.truncated = evidence.styles.truncated = false
    expect(evaluateGeometryEvidence(config, [evidence]).coverage.passed).toBe(1)
  })

  it("marks a partial cross-checkpoint comparison invalid", () => {
    const items = [checkpoint("early", "#ffffff"), checkpoint("late", "#ffffff")]
    for (const item of items) item.layout.nodes[0].testId = "button"
    items[1].styles.truncated = true
    const result = evaluateGeometryEvidence({ tokenSet: {}, constraints: [
      { id: "width", kind: "cross-node-equal", property: "box.width", tolerance: 0 },
    ] }, items)
    expect(result.coverage).toMatchObject({ passed: 0, invalid: 1 })
  })

  it("retains missing planned checkpoints as invalid coverage", () => {
    const result = evaluateGeometryEvidence(config, [], ["ready", "after-scroll"])
    expect(result.coverage.expected).toBe(2)
    expect(result.coverage.invalid).toBe(2)
    expect(result.metrics["geometry.indecisiveConstraints"]).toBe(2)
    expect(result.findings).toEqual([])
  })

  it("does not report zero indecisive constraints for an empty input", () => {
    expect(evaluateGeometryEvidence(config, []).metrics["geometry.indecisiveConstraints"]).toBe(1)
  })

  it("compares the same identity across checkpoints once and attributes its finding", () => {
    const first = checkpoint("ready", "#ffffff")
    const second = checkpoint("after-scroll", "#ffffff")
    first.layout.nodes[0].testId = second.layout.nodes[0].testId = "button"
    second.layout.nodes[0].rect.width = 20
    const result = evaluateGeometryEvidence({
      tokenSet: {},
      constraints: [{ id: "consistent-width", kind: "cross-node-equal", property: "box.width", tolerance: 0 }],
    }, [first, second])
    expect(result.coverage).toMatchObject({ expected: 1, failed: 1 })
    expect(result.findings).toHaveLength(1)
    expect(result.findings[0].checkpointId).toBe("ready")
  })

  it("keeps a missing checkpoint unknown during an equality comparison", () => {
    const first = checkpoint("ready", "#ffffff")
    first.layout.nodes[0].testId = "button"
    const result = evaluateGeometryEvidence({
      tokenSet: {},
      constraints: [{ id: "consistent-width", kind: "cross-node-equal", property: "box.width", tolerance: 0 }],
    }, [first], ["ready", "after-scroll"])
    expect(result.coverage).toMatchObject({ expected: 1, invalid: 1, passed: 0 })
  })

  it("does not accept equal overflow values derived from finite layout evidence", () => {
    const evidence = ["ready", "after-scroll"].map((id) => {
      const item = checkpoint(id, "#ffffff")
      item.layout = validateLayoutEvidencePayload({
        ...item.layout,
        nodes: [
          { nodeId: "parent", rect: { x: 0, y: 0, width: 800, height: 600 }, visible: true },
          { nodeId: "child", parentNodeId: "parent", uiId: "cta", rect: { x: 1e308, y: 0, width: 1e308, height: 10 }, visible: true },
        ],
      })
      return item
    })
    const result = evaluateGeometryEvidence({
      tokenSet: {},
      constraints: [{ id: "consistent-overflow", kind: "cross-node-equal", property: "box.overflowRight", tolerance: 0 }],
    }, evidence)
    expect(result.coverage).toMatchObject({ expected: 1, evaluated: 0, passed: 0, invalid: 1 })
    expect(result.results[0]).toMatchObject({ unnormalizableNodes: 2, comparedNodes: 0 })
    expect(result.metrics["geometry.indecisiveConstraints"]).toBe(1)
    expect(result.findings).toEqual([])
  })
})
