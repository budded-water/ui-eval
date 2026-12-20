import { execFileSync, spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { PNG } from "pngjs"
import { describe, expect, it } from "vitest"

import { assessDesignAlignment, sha256 } from "./design-alignment"

const screen = { x: 0, y: 0, width: 1, height: 1 }
const action = { x: 0.2, y: 0.7, width: 0.6, height: 0.15 }
const heading = { x: 0.2, y: 0.2, width: 0.48, height: 0.06 }
const sourceReference = "a".repeat(64)
const sourceCandidate = "b".repeat(64)
const verifyMacOSNormalizer = process.platform === "darwin" && process.env.UI_EVAL_VERIFY_MACOS_VISUAL === "1"

function screenshot(width = 100, red = 53) {
  const image = new PNG({ width, height: width })
  for (let y = 0; y < width; y++) {
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 4
      const primary = x / width >= 0.15 && x / width < 0.85 && y / width >= 0.65 && y / width < 0.9
      image.data.set(primary ? [red, 152, 88, 255] : [245, 247, 246, 255], offset)
    }
  }
  return PNG.sync.write(image)
}

const base = screenshot()
const candidateImage = screenshot(150)
const reference = {
  state: "entry", mode: "portrait", sourceSha256: sourceReference, pngSha256: sha256(base),
  text: [{ value: "Sample heading", confidence: 0.99, bounds: heading }],
}
const candidate = {
  ...reference, sourceSha256: sourceCandidate, pngSha256: sha256(candidateImage),
  interactions: [{ action: "continue", status: "passed", receiptSha256: "c".repeat(64) }],
}

const contract = {
  format: "design-alignment/1", screen: "sample", state: "entry", mode: "portrait",
  referenceSha256: sourceReference, referenceFrame: screen, candidateFrame: screen,
  required: ["copy", "layout", "style", "asset", "interaction"],
  checks: [
    { id: "heading-copy", kind: "text", basis: "Reference heading", label: "Sample heading" },
    { id: "heading-position", kind: "layout", basis: "Reference heading bounds", referenceLabel: "Sample heading",
      candidateLabel: "Sample heading", maxDelta: { x: 0.05, y: 0.05, width: 0.05, height: 0.05 } },
    { id: "action-fill", kind: "fill", basis: "Reference button color", referenceRegion: action,
      candidateRegion: action, maxChannelDelta: 3, minDominantShare: 0.9 },
    { id: "action-shape", kind: "region", basis: "Reference button region", referenceRegion: action,
      candidateRegion: action, maxChangedRatio: 0.01, maxAspectDelta: 0.1 },
    { id: "continue", kind: "interaction", basis: "Primary action advances to the next step", action: "continue" },
  ],
}

describe("same-state design alignment", () => {
  it.skipIf(!verifyMacOSNormalizer)("accepts the output of the macOS normalizer", () => {
    const directory = mkdtempSync(join(tmpdir(), "ui-eval-macos-roundtrip-"))
    try {
      const source = fileURLToPath(new URL("../../scripts/inspect-macos-visual.swift", import.meta.url))
      const executable = join(directory, "inspect")
      const input = join(directory, "original.png")
      const output = join(directory, "normalized.png")
      const receipt = join(directory, "inspection.json")
      execFileSync("swiftc", ["-module-cache-path", join(directory, "module-cache"), source, "-o", executable], {
        timeout: 55_000, stdio: "pipe",
      })
      writeFileSync(input, candidateImage)
      execFileSync(executable, [input, output, receipt, "--pixels-only"], { timeout: 15_000, stdio: "pipe" })
      const bytes = readFileSync(output)
      const observation = JSON.parse(readFileSync(receipt, "utf8"))
      expect(observation).toMatchObject({ sourceSha256: sha256(candidateImage), pngSha256: sha256(bytes), text: [] })
      const measured = { state: reference.state, mode: reference.mode, pngSha256: observation.pngSha256 }
      const colorContract = { ...contract, required: ["style"], checks: [contract.checks[2]] }
      const verdict = assessDesignAlignment(colorContract, { ...measured, sourceSha256: sourceReference },
        { ...measured, sourceSha256: sourceCandidate }, bytes, bytes, sourceCandidate)
      expect(verdict).toMatchObject({ status: "passed", checks: [{ id: "action-fill", status: "passed" }] })

      const animated = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAACGFjVEwAAAABAAAAALQt6aAAAAAMSURBVHicY2BgYAAAAAQAAfYXOFUAAAAaZmNUTAAAAAAAAAABAAAAAQAAAAAAAAAAAAEACgAAWn8w0AAAABBmZEFUAAAAAXicY/jPwAAAAwEBABQC0TkAAAAASUVORK5CYII=", "base64")
      writeFileSync(input, animated)
      const unsupported = spawnSync(executable, [input, output, receipt, "--pixels-only"], {
        encoding: "utf8", timeout: 15_000,
      })
      expect(unsupported.status).toBe(2)
      expect(unsupported.stderr).toContain("single-frame")
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  }, 75_000)

  it("rejects malformed UTF-8 in the CLI inputs", () => {
    const directory = mkdtempSync(join(tmpdir(), "ui-eval-alignment-cli-"))
    try {
      const entry = fileURLToPath(new URL("../design-adapters/align-entry.ts", import.meta.url))
      const argumentsForCli = ["contract.json", "reference.json", "reference.png", "candidate.json", "candidate.png"]
        .map((file) => join(directory, file))
      const jsonFiles = [
        [argumentsForCli[0]!, contract],
        [argumentsForCli[1]!, reference],
        [argumentsForCli[3]!, { ...candidate, text: [...candidate.text,
          { value: "unrelated", confidence: 0.95, bounds: action }] }],
      ] as const
      writeFileSync(argumentsForCli[2]!, base)
      writeFileSync(argumentsForCli[4]!, candidateImage)
      for (const [path, value] of jsonFiles) writeFileSync(path, JSON.stringify(value))

      const run = () => spawnSync("bun", [entry, ...argumentsForCli, sourceCandidate], {
        encoding: "utf8", timeout: 5_000,
      })
      const valid = run()
      expect(valid.status).toBe(0)
      expect(JSON.parse(valid.stdout).status).toBe("passed")

      const path = argumentsForCli[3]!
      const malformed = readFileSync(path)
      const offset = malformed.indexOf("unrelated")
      expect(offset).toBeGreaterThan(0)
      malformed[offset] = 0xff
      writeFileSync(path, malformed)
      const invalid = run()
      expect(invalid.status).toBe(2)
      expect(invalid.stdout).toBe("")
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it("accepts matching evidence across resolutions with an explicit contract", () => {
    const verdict = assessDesignAlignment(contract, reference, candidate, base, candidateImage, sourceCandidate)
    expect(verdict.status).toBe("passed")
    expect(verdict.checks.map(({ status }) => status)).toEqual(Array.from({ length: 5 }, () => "passed"))
  })

  it("fails the wrong color and moved heading even when the interaction passed", () => {
    const wrong = screenshot(150, 102)
    const moved = { ...candidate, pngSha256: sha256(wrong),
      text: [{ value: "Sample heading", confidence: 0.99, bounds: { ...heading, y: 0.4 } }] }
    const verdict = assessDesignAlignment(contract, reference, moved, base, wrong, sourceCandidate)
    expect(verdict.status).toBe("failed")
    expect(verdict.checks.filter(({ status }) => status === "failed").map(({ id }) => id))
      .toEqual(["heading-position", "action-fill", "action-shape"])
    expect(verdict.checks.find(({ id }) => id === "continue")?.status).toBe("passed")
  })

  it("rejects stale screenshot bindings and mismatched screen states", () => {
    const stale = assessDesignAlignment(contract, reference, candidate, base, screenshot(150, 10), sourceCandidate)
    expect(stale).toMatchObject({ status: "inconclusive", checks: [] })
    const different = assessDesignAlignment(contract, reference, { ...candidate, state: "submitted" },
      base, candidateImage, sourceCandidate)
    expect(different.reason).toContain("state")
    const wrongSource = assessDesignAlignment(contract, reference, candidate, base, candidateImage, sourceReference)
    expect(wrongSource.reason).toContain("evidence")
  })

  it("keeps an unsupported measurement and a missing dimension pending", () => {
    const withoutText = { ...candidate }
    Reflect.deleteProperty(withoutText, "text")
    const withoutAsset = { ...contract, checks: contract.checks.filter(({ kind }) => kind !== "region") }
    const verdict = assessDesignAlignment(withoutAsset, reference, withoutText, base, candidateImage, sourceCandidate)
    expect(verdict.status).toBe("inconclusive")
    expect(verdict.reason).toBe("Missing dimensions: asset")
    expect(verdict.checks.find(({ id }) => id === "heading-copy")?.status).toBe("inconclusive")
  })

  it("fails a blank surface and retired wording even if the route action works", () => {
    const mapContract = { ...contract, checks: [...contract.checks,
      { id: "surface", kind: "texture", basis: "Tiles occupy the page body",
        candidateRegion: { x: 0.1, y: 0.1, width: 0.8, height: 0.4 }, maxDominantShare: 0.85 },
      { id: "retired-copy", kind: "text", basis: "Estimates are provider independent",
        label: "Retired wording", absentWhenVisible: "Sample heading" },
    ] }
    const copy = { ...candidate, text: [...candidate.text,
      { value: "Retired wording", confidence: 0.99, bounds: { ...heading, y: 0.4 } }] }
    const verdict = assessDesignAlignment(mapContract, reference, copy, base, candidateImage, sourceCandidate)
    expect(verdict.status).toBe("failed")
    expect(verdict.checks.filter(({ status }) => status === "failed").map(({ id }) => id))
      .toEqual(["surface", "retired-copy"])
  })

  it("detects a nearly uniform surface without merging distinct fill colors", () => {
    const image = new PNG({ width: 24, height: 24 })
    for (let pixel = 0; pixel < 24 * 24; pixel++) {
      const gray = 245 + pixel % 2
      image.data.set([gray, gray, gray, 255], pixel * 4)
    }
    const dithered = PNG.sync.write(image)
    const box = { x: 0, y: 0, width: 1, height: 1 }
    const spec = { ...contract, required: ["style", "asset"], checks: [{
      id: "surface", kind: "texture", basis: "A visually blank surface must fail even if lightly dithered",
      candidateRegion: box, maxDominantShare: 0.9,
    }, {
      id: "fill", kind: "fill", basis: "Use exact sRGB matching when comparing a button fill",
      referenceRegion: box, candidateRegion: box, minDominantShare: 0.9, maxChannelDelta: 0,
    }] }
    const evidence = { ...candidate, pngSha256: sha256(dithered) }
    const verdict = assessDesignAlignment(spec, { ...reference, pngSha256: evidence.pngSha256 }, evidence,
      dithered, dithered, sourceCandidate)
    expect(verdict.checks.map((check) => check.status)).toEqual(["failed", "inconclusive"])
  })

  it("does not count a small translucent portion as color variation", () => {
    const image = new PNG({ width: 25, height: 25 })
    image.data.fill(255)
    for (let row = 0; row < 25; row++) image.data[row * 25 * 4 + 3] = 254
    const bytes = PNG.sync.write(image)
    const spec = { ...contract, required: ["asset"], checks: [{
      id: "blank", kind: "texture", basis: "An almost fully opaque white surface is still blank",
      candidateRegion: screen, maxDominantShare: 0.98,
    }] }
    expect(assessDesignAlignment(spec, reference, { ...candidate, pngSha256: sha256(bytes) },
      base, bytes, sourceCandidate).status).toBe("failed")
  })

  it("does not reuse one label across adjacent comparison regions", () => {
    const left = { x: 0, y: 0, width: 0.5, height: 1 }
    const right = { ...left, x: 0.5 }
    const spec = { ...contract, required: ["copy"], checks: [left, right].map((region, side) => ({
      id: `side-${side}`, kind: "text", basis: "Two separate controls must have their own label", label: "Continue", region,
    })) }
    const nearBoundary = { ...candidate, textCoverage: [screen], text: [{ value: "Continue", confidence: 1,
      bounds: { x: 0.45, y: 0.2, width: 0.1, height: 0.1 } }] }
    const verdict = assessDesignAlignment(spec, reference, nearBoundary, base, candidateImage, sourceCandidate)
    expect(verdict.checks.map((check) => check.status)).toEqual(["failed", "passed"])
  })

  it("assigns expected and alternative copies to the same side of a boundary", () => {
    const region = { x: 0, y: 0, width: 0.5, height: 1 }
    const spec = { ...contract, required: ["copy"], checks: [{
      id: "cancel", kind: "text", basis: "The left button must say Cancel", label: "Cancel",
      unexpectedLabels: ["Continue"], region,
    }] }
    const observed = { ...candidate, textCoverage: [screen], text: [
      { value: "Cancel", confidence: 1, bounds: { x: 0.25, y: 0.2, width: 0.1, height: 0.1 } },
      { value: "Continue", confidence: 1, bounds: { x: 0.48, y: 0.2, width: 0.20, height: 0.1 } },
    ] }
    const verdict = assessDesignAlignment(spec, reference, observed, base, candidateImage, sourceCandidate)
    expect(verdict.status).toBe("passed")
  })

  it("samples relative to a visible caption without ignoring bounds", () => {
    const anchored = {
      ...contract, checks: [...contract.checks.filter(({ id }) => id !== "action-fill"), {
        id: "anchored-fill", kind: "fill", basis: "Sample beside the visible caption",
        referenceRegion: action, candidateRegion: {
          label: "Sample heading", dx: -0.35, dy: 0.5, width: 0.6, height: 0.15,
        }, maxChannelDelta: 3, minDominantShare: 0.9,
      }],
    }
    const verdict = assessDesignAlignment(anchored, reference, candidate, base, candidateImage, sourceCandidate)
    expect(verdict.status).toBe("inconclusive")
    expect(verdict.checks.find(({ id }) => id === "anchored-fill")?.detail).toContain("in bounds")
  })

  it("preserves word boundaries and case and retains uncertain absence evidence", () => {
    for (const typo of ["Sampleheading", "sample heading"]) {
      const candidateWithTypo = { ...candidate, textCoverage: [screen],
        text: [{ value: typo, confidence: 1, bounds: heading }] }
      const verdict = assessDesignAlignment(contract, reference, candidateWithTypo, base, candidateImage, sourceCandidate)
      expect(verdict.checks.find(({ id }) => id === "heading-copy")?.status).toBe("failed")
    }
    const absence = { ...contract, checks: [...contract.checks, {
      id: "retired-copy", kind: "text", basis: "Old action retired",
      label: "Retired wording", absentWhenVisible: "Sample heading",
    }] }
    const uncertain = { ...candidate, text: [...candidate.text,
      { value: "Retired wording", confidence: 0.4, bounds: { ...heading, y: 0.4 } }] }
    const verdict = assessDesignAlignment(absence, reference, uncertain, base, candidateImage, sourceCandidate)
    expect(verdict.checks.find(({ id }) => id === "retired-copy")?.status).toBe("inconclusive")
  })

  it("requires a normalized color profile before reading channel values", () => {
    const incompatible = PNG.sync.read(candidateImage)
    incompatible.gamma = 0.33
    const bytes = PNG.sync.write(incompatible)
    const verdict = assessDesignAlignment(contract, reference, { ...candidate, pngSha256: sha256(bytes) },
      base, bytes, sourceCandidate)
    expect(verdict).toMatchObject({ status: "inconclusive", reason: expect.stringContaining("sRGB"), checks: [] })
  })

  it("retains uncertain text absence and rejects observations outside the frame", () => {
    const spec = { ...contract, checks: [...contract.checks, {
      id: "retired-copy", kind: "text", basis: "The new control replaces the legacy one",
      label: "Retired wording", absentWhenVisible: "Sample heading",
    }] }
    const wrapped = { ...candidate, text: [...candidate.text,
      { value: "Retired", confidence: 0.99, bounds: { ...heading, y: 0.4 } },
      { value: "wording", confidence: 0.99, bounds: { ...heading, y: 0.46 } },
    ] }
    const assess = (input: object) => assessDesignAlignment(spec, reference, input, base, candidateImage, sourceCandidate)
    expect(assess(wrapped).checks.at(-1)?.status).toBe("inconclusive")
    expect(assess({ ...candidate, textCoverage: [screen] }).checks.at(-1)?.status).toBe("passed")
    expect(assess({ ...candidate, textCoverage: [screen], text: [] }).checks[0]?.status).toBe("failed")
    expect(assess({ ...candidate, textCoverage: [screen], text: [...candidate.text,
      { value: "Retired wording", confidence: 1, bounds: { ...heading, x: 0.9 } },
    ] })).toMatchObject({ status: "inconclusive", checks: [] })
    const merged = { ...candidate, text: [{ value: "Sample heading Cancel", confidence: 0.99, bounds: heading }] }
    expect(assess(merged).checks[0]?.status).toBe("inconclusive")
    const declaredAlternative = { ...contract, checks: [
      { ...contract.checks[0], unexpectedLabels: ["Retired heading"] }, ...contract.checks.slice(1),
    ] }
    expect(assessDesignAlignment(declaredAlternative, reference, { ...candidate,
      text: [{ value: "Retired heading", confidence: 0.99, bounds: heading }],
    }, base, candidateImage, sourceCandidate).checks[0]?.status).toBe("failed")
  })

  it("retains one-pixel features in exact regions and avoids phase bias in textured surfaces", () => {
    const size = 768
    const img = new PNG({ width: size, height: size })
    for (let row = 0; row < size; row++) {
      const color = row % 2 ? 200 : 255
      for (let column = 0; column < size; column++) img.data.set([color, color, color, 255], (row * size + column) * 4)
    }
    const before = PNG.sync.write(img)
    for (let row = 0; row < size; row++) img.data.set([60, 60, 60, 255], (row * size + 2) * 4)
    const after = PNG.sync.write(img)
    const spec = { ...contract, required: ["asset"], checks: [
      { id: "thin-divider", kind: "region", basis: "Keep a visible one-pixel divider",
        referenceRegion: { ...screen, x: 2.7 / size, width: 0.2 },
        candidateRegion: { ...screen, x: 2.7 / size, width: 0.2 }, maxChangedRatio: 0, maxAspectDelta: 0 },
      { id: "surface", kind: "texture", basis: "Detect visible surface detail", candidateRegion: screen, maxDominantShare: 0.85 },
    ] }
    const verdict = assessDesignAlignment(spec, { ...reference, pngSha256: sha256(before) },
      { ...candidate, pngSha256: sha256(after) }, before, after, sourceCandidate)
    expect(verdict.checks.map(({ status }) => status)).toEqual(["failed", "passed"])
  })

  it("separates color tolerance from allowed coverage and snaps pixel-aligned edges", () => {
    const picture = new PNG({ width: 100, height: 100 })
    picture.data.fill(255)
    for (let row = 10; row < 30; row++) for (let column = 10; column < 30; column++) {
      picture.data.set([242, 242, 242, 255], (row * 100 + column) * 4)
    }
    const first = PNG.sync.write(picture)
    for (let row = 10; row < 30; row++) for (let column = 50; column < 70; column++) {
      picture.data.set([242, 242, 242, 255], (row * 100 + column) * 4)
    }
    const second = PNG.sync.write(picture)
    const changed = PNG.sync.write(picture, { colorType: 2, inputHasAlpha: true })
    const compare = (image: Buffer, colorTolerance = 0) => assessDesignAlignment({
      ...contract, required: ["asset"], checks: [{
        id: "sample", kind: "region", basis: "Two equal pixel-aligned regions",
        referenceRegion: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 },
        candidateRegion: { x: 0.5, y: 0.1, width: 0.2, height: 0.2 },
        maxChangedRatio: 0.001, maxAspectDelta: 0, colorTolerance,
      }],
    }, { ...reference, pngSha256: sha256(first) }, { ...candidate, pngSha256: sha256(image) },
    first, image, sourceCandidate)
    expect(compare(second).status).toBe("passed")
    expect(compare(changed).status).toBe("passed")
    expect(compare(first).status).toBe("failed")
    expect(compare(first, 0.1).status).toBe("passed")
  })

  it("requires complete semantic coverage of the checked region", () => {
    const footer = { x: 0, y: 0.5, width: 1, height: 0.5 }
    const stateWitness = { value: "Continue", confidence: 0.99, bounds: action }
    const spec = { ...contract, required: ["copy"], checks: [{
      id: "old-footer-label", kind: "text", basis: "Use the current footer action",
      label: "Retired wording", absentWhenVisible: stateWitness.value, region: footer,
    }] }
    const assess = (textCoverage: object[]) => assessDesignAlignment(spec, reference,
      { ...candidate, text: [...candidate.text, stateWitness], textCoverage }, base, candidateImage, sourceCandidate)
    expect(assess([{ x: 0, y: 0, width: 1, height: 0.5 }]).status).toBe("inconclusive")
    expect(assess([footer]).status).toBe("passed")
  })

  it("keeps the same fractional crop across exact resolution copies", () => {
    const stripe = (width: number) => {
      const img = new PNG({ width, height: width })
      for (let row = 0; row < width; row++) {
        for (let column = 0; column < width; column++) {
          const value = Math.floor(column * 10 / width) % 2 ? 255 : 0
          img.data.set([value, value, value, 255], (row * width + column) * 4)
        }
      }
      return PNG.sync.write(img)
    }
    const first = stripe(10)
    const second = stripe(20)
    const crop = { x: 0.08, y: 0.11, width: 0.34, height: 0.70 }
    const spec = { ...contract, required: ["asset"], checks: [{
      id: "stripe", kind: "region", basis: "Keep the registered pattern",
      referenceRegion: crop, candidateRegion: crop, maxChangedRatio: 0, maxAspectDelta: 0,
    }] }
    expect(assessDesignAlignment(spec, { ...reference, pngSha256: sha256(first) },
      { ...candidate, pngSha256: sha256(second) }, first, second, sourceCandidate).status).toBe("passed")
  })

  it("rejects visible forbidden text crossing the boundary", () => {
    const region = { x: 0, y: 0, width: 0.55, height: 0.5 }
    const observed = { ...candidate, textCoverage: [region], text: [...candidate.text,
      { value: "Old label", confidence: 0.99, bounds: { x: 0.5, y: 0.28, width: 0.3, height: 0.1 } },
    ] }
    const spec = { ...contract, required: ["copy"], checks: [{
      id: "no-old-label", kind: "text", basis: "The old label was removed",
      label: "Old label", absentWhenVisible: "Sample heading", region,
    }] }
    const verdict = assessDesignAlignment(spec, reference, observed, base, candidateImage, sourceCandidate)
    expect(verdict.status).toBe("failed")
  })

  it("keeps uncertain forbidden alternatives pending when the desired copy is also visible", () => {
    const observed = { ...candidate, text: [...candidate.text,
      { value: "Old label", confidence: 0.3, bounds: { ...heading, y: 0.4 } },
    ] }
    const spec = { ...contract, required: ["copy"], checks: [{
      ...contract.checks[0], unexpectedLabels: ["Old label"],
    }] }
    const verdict = assessDesignAlignment(spec, reference, observed, base, candidateImage, sourceCandidate)
    expect(verdict.status).toBe("inconclusive")
  })

  it("accepts inclusive pixel-share thresholds for fractional crops", () => {
    const tile = new PNG({ width: 100, height: 100 })
    tile.data.fill(255)
    for (let row = 0; row < 100; row++) {
      for (let column = 0; column < 10; column++) tile.data[(row * 100 + column) * 4] = 0
    }
    const bytes = PNG.sync.write(tile)
    const crop = { x: 0, y: 0.197, width: 0.5, height: 0.757 }
    const spec = { ...contract, required: ["style", "asset"], checks: [
      { id: "fill", kind: "fill", basis: "The dominant color occupies exactly 80 percent.",
        referenceRegion: crop, candidateRegion: crop, minDominantShare: 0.8, maxChannelDelta: 0 },
      { id: "texture", kind: "texture", basis: "The dominant color stays within 80 percent.",
        candidateRegion: crop, maxDominantShare: 0.8 },
    ] }
    expect(assessDesignAlignment(spec, { ...reference, pngSha256: sha256(bytes) },
      { ...candidate, pngSha256: sha256(bytes) }, bytes, bytes, sourceCandidate)
      .checks.map(({ status }) => status)).toEqual(["passed", "passed"])
  })

  it("accepts declared text coverage that meets the same decimal edge", () => {
    const region = { x: 0.75, y: 0.2, width: 0.05, height: 0.35 }
    const observed = { ...candidate, textCoverage: [{ ...region, x: 0.7, width: 0.1 }],
      text: [{ value: "Witness", confidence: 1, bounds: { x: 0.76, y: 0.3, width: 0.02, height: 0.1 } }] }
    const spec = { ...contract, required: ["copy"], checks: [{
      id: "retired-copy", kind: "text", basis: "The old caption does not appear",
      label: "Old label", absentWhenVisible: "Witness", region,
    }] }
    expect(assessDesignAlignment(spec, reference, observed, base, candidateImage, sourceCandidate).status).toBe("passed")
  })

  it("checks the integrity and format of color chunks before comparing", () => {
    const declaration = Buffer.from("AAAAAXNSR0IArs4c6Q==", "base64")
    const valid = Buffer.concat([base.subarray(0, 33), declaration, base.subarray(33)])
    const assess = (bytes: Buffer) => assessDesignAlignment(contract, reference,
      { ...candidate, pngSha256: sha256(bytes) }, base, bytes, sourceCandidate)
    expect(assess(valid).status).toBe("passed")
    const corrupt = Buffer.from(valid)
    corrupt[33 + declaration.length - 1] ^= 1
    expect(assess(corrupt)).toMatchObject({ status: "inconclusive", checks: [] })
    const late = Buffer.concat([base.subarray(0, -12), declaration, base.subarray(-12)])
    expect(assess(late)).toMatchObject({ status: "inconclusive", checks: [] })
  })

  it("reports the measured change when one pixel fails an exact comparison", () => {
    const image = new PNG({ width: 256, height: 256 })
    image.data.fill(255)
    const original = PNG.sync.write(image)
    image.data[0] = 0
    const changed = PNG.sync.write(image)
    const spec = { ...contract, required: ["asset"], checks: [{
      id: "exact-region", kind: "region", basis: "Every visible pixel must match in this patch",
      referenceRegion: screen, candidateRegion: screen, maxChangedRatio: 0, maxAspectDelta: 0,
    }] }
    const verdict = assessDesignAlignment(spec, { ...reference, pngSha256: sha256(original) },
      { ...candidate, pngSha256: sha256(changed) }, original, changed, sourceCandidate)
    expect(verdict.status).toBe("failed")
    expect(verdict.checks[0]?.detail).toContain(`ratio ${1 / (256 * 256)} / 0`)
  })

  it("rejects transparency declared after image data", () => {
    const valid = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAABnRSTlMAAAAAAABupgeRAAAADElEQVR4nGNgYGAAAAAEAAH2FzhVAAAAAElFTkSuQmCC", "base64")
    const invalid = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYGAAAAAEAAH2FzhVAAAABnRSTlMAAAAAAABupgeRAAAAAElFTkSuQmCC", "base64")
    const spec = { ...contract, required: ["asset"], checks: [{
      id: "transparency", kind: "region", basis: "Compare the transparent reference pixel",
      referenceRegion: screen, candidateRegion: screen, maxChangedRatio: 0, maxAspectDelta: 0,
    }] }
    const assess = (bytes: Buffer) => assessDesignAlignment(spec, { ...reference, pngSha256: sha256(valid) },
      { ...candidate, pngSha256: sha256(bytes) }, valid, bytes, sourceCandidate)
    expect(assess(valid).status).toBe("passed")
    expect(assess(invalid)).toMatchObject({ status: "inconclusive", checks: [] })
  })

  it("rejects an out-of-range transparency sample in an 8-bit PNG", () => {
    const opaque = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==", "base64")
    const malformed = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAAAnRSTlMBAG+I/HkAAAAKSURBVHicY2AAAAACAAFIr6RxAAAAAElFTkSuQmCC", "base64")
    const spec = { ...contract, required: ["asset"], checks: [{
      id: "opacity", kind: "region", basis: "The one-pixel surface matches",
      referenceRegion: screen, candidateRegion: screen, maxChangedRatio: 0, maxAspectDelta: 0,
    }] }
    const assess = (bytes: Buffer) => assessDesignAlignment(spec, { ...reference, pngSha256: sha256(opaque) },
      { ...candidate, pngSha256: sha256(bytes) }, opaque, bytes, sourceCandidate)
    expect(assess(opaque).status).toBe("passed")
    expect(assess(malformed)).toMatchObject({ status: "inconclusive", checks: [] })
  })

  it("does not let an empty text observation satisfy a blank label", () => {
    const spec = { ...contract, required: ["copy"], checks: [{
      id: "empty-label", kind: "text", basis: "A genuine label must contain visible characters",
      label: " \u00a0\t ",
    }] }
    const blank = { ...candidate, text: [{ value: "", confidence: 1, bounds: heading }] }
    expect(assessDesignAlignment(spec, reference, blank, base, candidateImage, sourceCandidate))
      .toMatchObject({ status: "inconclusive", reason: "Invalid comparison contract.", checks: [] })
  })

  it("rejects a PNG that declares four-bit RGBA", () => {
    const black = new PNG({ width: 1, height: 1 })
    black.data.set([0, 0, 0, 255])
    const valid = PNG.sync.write(black)
    const invalid = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABBAYAAADa5SmIAAAAC0lEQVR4nGNg4AcAABIAEFrqCZwAAAAASUVORK5CYII=", "base64")
    const spec = { ...contract, required: ["asset"], checks: [{
      id: "pixel", kind: "region", basis: "Compare the opaque black pixel",
      referenceRegion: screen, candidateRegion: screen, maxChangedRatio: 0, maxAspectDelta: 0,
    }] }
    const assess = (bytes: Buffer) => assessDesignAlignment(spec, { ...reference, pngSha256: sha256(valid) },
      { ...candidate, pngSha256: sha256(bytes) }, valid, bytes, sourceCandidate)
    expect(assess(valid).status).toBe("passed")
    expect(assess(invalid)).toMatchObject({ status: "inconclusive", checks: [] })
  })

  it("keeps neighboring pixels out of an exactly pixel-aligned region", () => {
    const image = new PNG({ width: 1080, height: 10 })
    image.data.fill(255)
    const original = PNG.sync.write(image)
    for (let row = 0; row < 10; row++) image.data[(1080 * row + 590) * 4] = 0
    const changedOutside = PNG.sync.write(image)
    const rect = { x: 580 / 1080, y: 0, width: 10 / 1080, height: 1 }
    const rule = { id: "ten-pixels", kind: "region", basis: "The repair leaves the selected ten columns unchanged",
      referenceRegion: rect, candidateRegion: rect, maxChangedRatio: 0, maxAspectDelta: 0 }
    const observed = { ...candidate, pngSha256: sha256(changedOutside) }
    const basis = { ...reference, pngSha256: sha256(original) }
    const spec = { ...contract, required: ["asset"], checks: [rule] }
    const assess = (value: typeof spec) => assessDesignAlignment(value, basis, observed, original, changedOutside, sourceCandidate)
    expect(assess(spec).status).toBe("passed")
    const fractional = { ...rect, width: 10.25 / 1080 }
    expect(assess({ ...spec, checks: [{ ...rule, referenceRegion: fractional, candidateRegion: fractional }] }).status).toBe("failed")
  })

  it("does not count a forbidden label that touches the selected region", () => {
    const region = { x: 0.3, y: 0.1, width: 0.6, height: 0.4 }
    const observed = { ...candidate, textCoverage: [region], text: [
      { value: "Continue", confidence: 1, bounds: { x: 0.4, y: 0.2, width: 0.3, height: 0.1 } },
      { value: "Old label", confidence: 1, bounds: { x: 0.1, y: 0.3, width: 0.2, height: 0.1 } },
    ] }
    const spec = { ...contract, required: ["copy"], checks: [{
      id: "absence", kind: "text", basis: "The label in a different region is permitted",
      label: "Old label", absentWhenVisible: "Continue", region,
    }] }
    expect(assessDesignAlignment(spec, reference, observed, base, candidateImage, sourceCandidate).status).toBe("passed")
  })

  it("rejects a PNG whose raster exceeds its declared dimensions", () => {
    const bytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADklEQVR4nGP4z8AARv8BEvcD/dmzHy0AAAAASUVORK5CYII=", "base64")
    expect(assessDesignAlignment(contract, reference, { ...candidate, pngSha256: sha256(bytes) },
      base, bytes, sourceCandidate)).toMatchObject({ status: "inconclusive", checks: [] })
  })

  it("leaves PNG orientation metadata pending", () => {
    const orientation = Buffer.from("AAAAGmVYSWZJSSoACAAAAAEAEgEDAAEAAAAGAAAAAAAAALdIESk=", "base64")
    const bytes = Buffer.concat([base.subarray(0, 33), orientation, base.subarray(33)])
    expect(assessDesignAlignment(contract, reference, { ...candidate, pngSha256: sha256(bytes) },
      base, bytes, sourceCandidate)).toMatchObject({ status: "inconclusive", reason: expect.stringContaining("orientation") })
  })

  it("does not decode a screenshot with a second image header", () => {
    const corrupt = Buffer.concat([base.subarray(0, 33), base.subarray(8, 33), base.subarray(33)])
    expect(assessDesignAlignment(contract, reference, { ...candidate, pngSha256: sha256(corrupt) },
      base, corrupt, sourceCandidate)).toMatchObject({ status: "inconclusive", checks: [] })
  })

  it("accepts a completely uniform fractional crop at a 100 percent threshold", () => {
    const image = new PNG({ width: 100, height: 100 })
    image.data.fill(255)
    const bytes = PNG.sync.write(image)
    const crop = { x: 0.23, y: 0.217, width: 0.4111, height: 0.317777 }
    const spec = { ...contract, required: ["style"], checks: [{
      id: "opaque-fill", kind: "fill", basis: "The fill is uniform throughout the sample",
      referenceRegion: crop, candidateRegion: crop, maxChannelDelta: 0, minDominantShare: 1,
    }] }
    expect(assessDesignAlignment(spec, { ...reference, pngSha256: sha256(bytes) },
      { ...candidate, pngSha256: sha256(bytes) }, bytes, bytes, sourceCandidate).status).toBe("passed")
  })

  it("rejects a flat surface with symmetrically dithered middle values", () => {
    const image = new PNG({ width: 8, height: 8 })
    for (let index = 0; index < 64; index++) {
      const gray = index % 2 === 0 ? 242 : 248
      image.data.set([gray, gray, gray, 255], index * 4)
    }
    const bytes = PNG.sync.write(image)
    const spec = { ...contract, required: ["asset"], checks: [{
      id: "map-texture", kind: "texture", basis: "A lightly dithered placeholder remains a flat map",
      candidateRegion: screen, maxDominantShare: 0.85,
    }] }
    expect(assessDesignAlignment(spec, { ...reference, pngSha256: sha256(bytes) },
      { ...candidate, pngSha256: sha256(bytes) }, bytes, bytes, sourceCandidate).status).toBe("failed")
  })

  it("rejects a perfectly uniform texture even when the cap rounds close to one", () => {
    const image = new PNG({ width: 8, height: 8 })
    image.data.fill(255)
    const bytes = PNG.sync.write(image)
    const spec = { ...contract, required: ["asset"], checks: [{
      id: "map-texture", kind: "texture", basis: "An actual map contains more than a flat fill",
      candidateRegion: screen, maxDominantShare: 0.9999999999999998,
    }] }
    expect(assessDesignAlignment(spec, { ...reference, pngSha256: sha256(bytes) },
      { ...candidate, pngSha256: sha256(bytes) }, bytes, bytes, sourceCandidate).status).toBe("failed")
  })

  it("leaves otherwise valid interlaced PNG inputs pending", () => {
    const bytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAAEFsT2yAAAAE0lEQVR4nGP4z8AARkCC4T8YAABLxwn3Qam/GAAAAABJRU5ErkJggg==", "base64")
    expect(PNG.sync.read(bytes)).toMatchObject({ width: 2, height: 2 })
    expect(assessDesignAlignment(contract, reference, { ...candidate, pngSha256: sha256(bytes) },
      base, bytes, sourceCandidate)).toMatchObject({ status: "inconclusive", reason: expect.stringContaining("non-interlaced") })
  })

  it("weights partially covered pixels when measuring fill and texture", () => {
    const bar = new PNG({ width: 3, height: 2 })
    bar.data.fill(0)
    for (let pixel = 0; pixel < 6; pixel++) bar.data[pixel * 4 + 3] = 255
    for (const pixel of [1, 4]) bar.data.set([255, 255, 255, 255], pixel * 4)
    const first = PNG.sync.write(bar)
    for (const pixel of [1, 4]) bar.data.set([20, 70, 255, 255], pixel * 4)
    const second = PNG.sync.write(bar)
    const crop = { x: 0.33, y: 0, width: 0.34, height: 1 }
    const spec = { ...contract, required: ["asset", "style"], checks: [
      { id: "fill", kind: "fill", basis: "The center swatch fills almost the whole region",
        referenceRegion: crop, candidateRegion: crop, minDominantShare: 0.90, maxChannelDelta: 0 },
      { id: "texture", kind: "texture", basis: "The cropped surface is visually uniform",
        candidateRegion: crop, maxDominantShare: 0.90 },
    ] }
    const result = assessDesignAlignment(spec, { ...reference, pngSha256: sha256(first) },
      { ...candidate, pngSha256: sha256(second) }, first, second, sourceCandidate)
    expect(result.checks.map(({ status }) => status)).toEqual(["failed", "failed"])
  })

  it("accepts measured area exactly at the declared limit", () => {
    const image = new PNG({ width: 120, height: 120 })
    image.data.fill(255)
    const first = PNG.sync.write(image)
    for (let i = 0; i < image.data.length / 2; i += 4) image.data[i] = 0
    const second = PNG.sync.write(image)
    const compare = (maxChangedRatio: number) => assessDesignAlignment({
      ...contract, required: ["asset"], checks: [{
        id: "half", kind: "region", basis: "Half the full frame changes",
        referenceRegion: screen, candidateRegion: screen, maxChangedRatio, maxAspectDelta: 0,
      }],
    }, { ...reference, pngSha256: sha256(first) }, { ...candidate, pngSha256: sha256(second) }, first, second, sourceCandidate)
    expect(compare(0.5).status).toBe("passed")
    expect(compare(0.49999).status).toBe("failed")
  })

  it("leaves higher PNG precision pending rather than downsampling differences", () => {
    const source = new PNG({ width: 1, height: 1, bitDepth: 16 })
    source.data = new Uint16Array([30000, 30000, 30000, 65534]) as unknown as Buffer
    const image = PNG.sync.write(source, { bitDepth: 16 })
    const verdict = assessDesignAlignment(contract, reference, { ...candidate, pngSha256: sha256(image) },
      base, image, sourceCandidate)
    expect(verdict).toMatchObject({ status: "inconclusive", reason: expect.stringContaining("16-bit PNG") })
  })

  it("uses JSON Schema code point limits for Unicode labels", () => {
    const spec = { ...contract, screen: "📱".repeat(81) }
    expect(assessDesignAlignment(spec, reference, candidate, base, candidateImage, sourceCandidate).status).toBe("passed")
  })

  it("counts changed opacity even when the compared RGB values match", () => {
    const tile = new PNG({ width: 12, height: 12 })
    tile.data.fill(255)
    const opaque = PNG.sync.write(tile)
    tile.data[3] = 0
    const transparent = PNG.sync.write(tile)
    const spec = { ...contract, required: ["asset"], checks: [{
      id: "opacity", kind: "region", basis: "Identify a disappearing part of an asset",
      referenceRegion: screen, candidateRegion: screen, maxChangedRatio: 0, maxAspectDelta: 0,
    }] }
    expect(assessDesignAlignment(spec, { ...reference, pngSha256: sha256(opaque) },
      { ...candidate, pngSha256: sha256(transparent) }, opaque, transparent, sourceCandidate).status).toBe("failed")
  })

  it("retains possible low-confidence matches when selecting a unique anchor", () => {
    const ambiguous = { ...candidate, text: [...candidate.text,
      { value: "Sample heading", confidence: 0.64, bounds: { ...heading, y: 0.65 } },
    ] }
    const verdict = assessDesignAlignment(contract, reference, ambiguous, base, candidateImage, sourceCandidate)
    expect(verdict.checks.find(({ id }) => id === "heading-position")?.status).toBe("inconclusive")
  })

  it("honors continuous region aspect ratios and rejects empty pixel samples", () => {
    const fractional = { x: 0.205, y: 0.2, width: 0.02, height: 0.02 }
    const regionContract = { ...contract, checks: [...contract.checks.filter(({ id }) => id !== "action-shape"), {
      id: "fractional-region", kind: "region", basis: "Same region at different pixel densities",
      referenceRegion: fractional, candidateRegion: fractional, maxChangedRatio: 0, maxAspectDelta: 0.001,
    }, {
      id: "empty-sample", kind: "texture", basis: "Require a nonempty region",
      candidateRegion: { x: 1, y: 0.2, width: Number.EPSILON / 4, height: 0.2 }, maxDominantShare: 0.9,
    }] }
    const verdict = assessDesignAlignment(regionContract, reference, candidate, base, candidateImage, sourceCandidate)
    expect(verdict.checks.find(({ id }) => id === "fractional-region")?.status).toBe("passed")
    expect(verdict.checks.find(({ id }) => id === "empty-sample")?.status).toBe("inconclusive")
  })
})
