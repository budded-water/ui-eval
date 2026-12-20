import { createHash } from "node:crypto"
import { inflateSync } from "node:zlib"

import { Type, type Static } from "@sinclair/typebox"
import pixelmatch from "pixelmatch"
import { PNG } from "pngjs"

import { inspectPngHeader } from "../runtime/binary-evidence"
import { isSchema } from "../contracts/validation"

const identifier = Type.String({ minLength: 1, maxLength: 160 })
const digest = Type.String({ pattern: "^[a-f0-9]{64}$" })
const unit = Type.Number({ minimum: 0, maximum: 1 })
const box = Type.Object({ x: unit, y: unit, width: unit, height: unit }, { additionalProperties: false })
const dimension = Type.Union([
  Type.Literal("copy"), Type.Literal("layout"), Type.Literal("style"),
  Type.Literal("asset"), Type.Literal("interaction"),
])
const statement = { id: identifier, basis: Type.String({ minLength: 1, maxLength: 1000 }) }
const clue = Type.String({ minLength: 1, maxLength: 256, pattern: "\\S" })
const offset = Type.Number({ minimum: -1, maximum: 1 })
const anchoredRegion = Type.Object({
  label: clue, dx: offset, dy: offset, width: unit, height: unit,
}, { additionalProperties: false })
const region = Type.Union([box, anchoredRegion])
const regions = { referenceRegion: region, candidateRegion: region }
const textCheck = Type.Object({
  ...statement, kind: Type.Literal("text"), label: clue, region: Type.Optional(box),
  absentWhenVisible: Type.Optional(clue),
  unexpectedLabels: Type.Optional(Type.Array(clue, { minItems: 1, maxItems: 12 })),
}, { additionalProperties: false })
const layoutCheck = Type.Object({
  ...statement, kind: Type.Literal("layout"), referenceLabel: clue, candidateLabel: clue,
  maxDelta: box,
}, { additionalProperties: false })
const fillCheck = Type.Object({
  ...statement, kind: Type.Literal("fill"), ...regions,
  maxChannelDelta: Type.Integer({ minimum: 0, maximum: 255 }),
  minDominantShare: Type.Number({ exclusiveMinimum: 0.5, maximum: 1 }),
}, { additionalProperties: false })
const regionCheck = Type.Object({
  ...statement, kind: Type.Literal("region"), ...regions,
  maxChangedRatio: unit, maxAspectDelta: Type.Number({ minimum: 0, maximum: 0.25 }),
  colorTolerance: Type.Optional(unit),
}, { additionalProperties: false })
const textureCheck = Type.Object({
  ...statement, kind: Type.Literal("texture"), candidateRegion: region,
  maxDominantShare: Type.Number({ minimum: 0.5, exclusiveMaximum: 1 }),
}, { additionalProperties: false })
const interactionCheck = Type.Object({
  ...statement, kind: Type.Literal("interaction"), action: identifier,
}, { additionalProperties: false })

export const DesignAlignmentContractSchema = Type.Object({
  format: Type.Literal("design-alignment/1"),
  screen: identifier,
  state: identifier,
  mode: identifier,
  referenceSha256: digest,
  referenceFrame: box,
  candidateFrame: box,
  required: Type.Array(dimension, { minItems: 1, maxItems: 5, uniqueItems: true }),
  checks: Type.Array(Type.Union([textCheck, layoutCheck, fillCheck, regionCheck, textureCheck, interactionCheck]), {
    minItems: 1, maxItems: 100,
  }),
}, { additionalProperties: false })

export const DesignAlignmentEvidenceSchema = Type.Object({
  state: identifier,
  mode: identifier,
  sourceSha256: digest,
  pngSha256: digest,
  text: Type.Optional(Type.Array(Type.Object({
    value: Type.String({ maxLength: 2000 }),
    confidence: unit,
    bounds: box,
  }, { additionalProperties: false }), { maxItems: 2000 })),
  textCoverage: Type.Optional(Type.Array(box, { minItems: 1, maxItems: 100 })),
  interactions: Type.Optional(Type.Array(Type.Object({
    action: identifier,
    status: Type.Union([Type.Literal("passed"), Type.Literal("failed")]),
    receiptSha256: digest,
  }, { additionalProperties: false }), { maxItems: 100 })),
}, { additionalProperties: false })

type Contract = Static<typeof DesignAlignmentContractSchema>
type Evidence = Static<typeof DesignAlignmentEvidenceSchema>
type Rect = Static<typeof box>
type Region = Static<typeof region>
type Check = Contract["checks"][number]
type Dimension = Static<typeof dimension>
type Finding = {
  id: string
  dimension: Dimension
  basis: string
  status: "passed" | "failed" | "inconclusive"
  detail: string
}

export const sha256 = (data: Uint8Array): string => createHash("sha256").update(data).digest("hex")

const dimensions: Record<Check["kind"], Dimension> = {
  text: "copy", layout: "layout", fill: "style", region: "asset", texture: "asset", interaction: "interaction",
}

function validFrame(rectangle: Rect): boolean {
  return rectangle.x >= 0 && rectangle.x < 1 && rectangle.y >= 0 && rectangle.y < 1 &&
    rectangle.width > 0 && rectangle.height > 0 &&
    rectangle.x + rectangle.width <= 1 + Number.EPSILON &&
    rectangle.y + rectangle.height <= 1 + Number.EPSILON
}

// Normalized boundaries use decimals and may round differently after addition.
const roundingTolerance = 1e-12

function contains(frame: Rect, rect: Rect): boolean {
  const x = rect.x + rect.width / 2
  const y = rect.y + rect.height / 2
  // Assign a shared edge to the region that starts there.
  return x >= frame.x - roundingTolerance && x < frame.x + frame.width - roundingTolerance &&
    y >= frame.y - roundingTolerance && y < frame.y + frame.height - roundingTolerance
}

function hasCompleteText(evidence: Evidence, frame: Rect): boolean {
  return evidence.textCoverage?.some((region) =>
    region.x <= frame.x + roundingTolerance && region.y <= frame.y + roundingTolerance &&
    region.x + region.width + roundingTolerance >= frame.x + frame.width &&
    region.y + region.height + roundingTolerance >= frame.y + frame.height
  ) ?? false
}

function relative(rect: Rect, frame: Rect): Rect {
  return {
    x: (rect.x - frame.x) / frame.width, y: (rect.y - frame.y) / frame.height,
    width: rect.width / frame.width, height: rect.height / frame.height,
  }
}

function textKey(value: string): string {
  return value.normalize("NFC").replace(/\s+/gu, " ").trim()
}

function textMatches(evidence: Evidence, label: string, frame: Rect, minimumConfidence = 0.65) {
  const key = textKey(label)
  if (!key) return []
  return evidence.text?.filter((line) => line.confidence >= minimumConfidence &&
    contains(frame, line.bounds) && textKey(line.value) === key)
}

function overlaps(frame: Rect, rect: Rect): boolean {
  const width = Math.min(rect.x + rect.width, frame.x + frame.width) - Math.max(rect.x, frame.x)
  const height = Math.min(rect.y + rect.height, frame.y + frame.height) - Math.max(rect.y, frame.y)
  return width > roundingTolerance && height > roundingTolerance
}

function uniqueAnchor(evidence: Evidence, label: string, frame: Rect): Rect | undefined {
  const matches = textMatches(evidence, label, frame, 0)
  const anchor = matches?.length === 1 ? matches[0] : undefined
  return anchor && anchor.confidence >= 0.65 ? anchor.bounds : undefined
}

function locate(selection: Region, evidence: Evidence, frame: Rect): Rect | undefined {
  if (!("label" in selection)) return validFrame(selection) ? selection : undefined
  const anchor = uniqueAnchor(evidence, selection.label, frame)
  if (!anchor) return undefined
  const rect = {
    x: anchor.x + selection.dx, y: anchor.y + selection.dy,
    width: selection.width, height: selection.height,
  }
  return validFrame(rect) ? rect : undefined
}

const pngCrcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let remainder = index
  for (let bit = 0; bit < 8; bit++) {
    remainder = (remainder >>> 1) ^ (remainder & 1 ? 0xedb88320 : 0)
  }
  return remainder >>> 0
})

function validPngChunkChecksum(buffer: Buffer, start: number, end: number): boolean {
  let crc = 0xffffffff
  for (let index = start; index < end; index++) {
    crc = pngCrcTable[(crc ^ buffer[index]!) & 0xff]! ^ (crc >>> 8)
  }
  return ((crc ^ 0xffffffff) >>> 0) === buffer.readUInt32BE(end)
}

type ImageIssue = "normalize-color" | "normalize-orientation" | "unsupported-precision"
const pngFormats: Record<number, { channels: number; depths: number[] }> = {
  0: { channels: 1, depths: [1, 2, 4, 8, 16] },
  2: { channels: 3, depths: [8, 16] },
  3: { channels: 1, depths: [1, 2, 4, 8] },
  4: { channels: 2, depths: [8, 16] },
  6: { channels: 4, depths: [8, 16] },
}

function validScanlines(data: Buffer, width: number, height: number, channels: number, depth: number): boolean {
  const row = Math.ceil(width * channels * depth / 8) + 1
  const expected = row * height
  // With info: true, Node exposes how many compressed bytes it consumed.
  const inflated = inflateSync(data, { maxOutputLength: expected, info: true }) as unknown as {
    buffer: Buffer
    engine: { bytesWritten: number }
  }
  if (inflated.buffer.length !== expected || inflated.engine.bytesWritten !== data.length) return false
  for (let index = 0; index < expected; index += row) {
    if (inflated.buffer[index]! > 4) return false
  }
  return true
}

function image(bytes: Uint8Array, side: "reference" | "candidate"): PNG | ImageIssue | undefined {
  try {
    const header = inspectPngHeader(bytes, side === "reference" ? "reference-png" : "screenshot")
    const buffer = Buffer.from(bytes)
    // pngjs does not bound the decompression output of interlaced inputs.
    if (buffer.length < 33 || buffer[28] !== 0) return undefined
    const depth = buffer[24]!
    const colorType = buffer[25]!
    const format = pngFormats[colorType]
    if (!format?.depths.includes(depth)) return undefined
    const colorChunks = new Set<string>()
    const imageData: Buffer[] = []
    let imageDataClosed = false
    let paletteSize: number | undefined
    let transparency = false
    let orientationMetadata = false
    let ended = false
    for (let start = 8; start + 12 <= buffer.length;) {
      const size = buffer.readUInt32BE(start)
      const tag = buffer.toString("ascii", start + 4, start + 8)
      if (size > buffer.length - start - 12 || ["acTL", "fcTL", "fdAT"].includes(tag) ||
          (tag === "IHDR" && start !== 8) || !validPngChunkChecksum(buffer, start + 4, start + 8 + size)) return undefined
      if (tag === "sRGB" && (size !== 1 || buffer[start + 8]! > 3 || colorChunks.has(tag) ||
          paletteSize !== undefined || imageData.length)) return undefined
      if (tag === "PLTE") {
        if (paletteSize !== undefined || transparency || imageData.length || !size || size > 768 || size % 3 ||
            colorType === 0 || colorType === 4 || (colorType === 3 && size / 3 > 2 ** depth)) return undefined
        paletteSize = size / 3
      }
      if (tag === "tRNS") {
        const valid = (colorType === 0 && size === 2) || (colorType === 2 && size === 6) ||
          (colorType === 3 && paletteSize !== undefined && size > 0 && size <= paletteSize)
        if (!valid || transparency || imageData.length) return undefined
        if (colorType === 0 || colorType === 2) {
          const maximumSample = 2 ** depth - 1
          for (let sample = 0; sample < size; sample += 2) {
            if (buffer.readUInt16BE(start + 8 + sample) > maximumSample) return undefined
          }
        }
        transparency = true
      }
      if (["iCCP", "cICP", "mDCV", "cLLI", "sRGB", "cHRM", "gAMA"].includes(tag)) colorChunks.add(tag)
      if (tag === "eXIf") orientationMetadata = true
      if (tag === "IDAT") {
        if (imageDataClosed) return undefined
        imageData.push(buffer.subarray(start + 8, start + 8 + size))
      } else if (imageData.length) imageDataClosed = true
      if (tag === "IEND") {
        ended = size === 0 && start + 12 === buffer.length
        break
      }
      start += size + 12
    }
    if (!ended || !imageData.length || (colorType === 3 && paletteSize === undefined)) return undefined
    if (orientationMetadata) return "normalize-orientation"
    if ([...colorChunks].some(tag => tag !== "sRGB")) return "normalize-color"
    if (depth === 16) return "unsupported-precision"
    if (!validScanlines(Buffer.concat(imageData), header.width, header.height, format.channels, depth)) return undefined
    const decoded = PNG.sync.read(buffer)
    return decoded.width === header.width && decoded.height === header.height ? decoded : undefined
  } catch {
    return undefined
  }
}

function pixelBounds(png: PNG, rect: Rect) {
  function snap(value: number): number {
    const integer = Math.round(value)
    return Math.abs(value - integer) <= Number.EPSILON * 8 * Math.max(1, Math.abs(value)) ? integer : value
  }
  return {
    x0: snap(rect.x * png.width), x1: snap((rect.x + rect.width) * png.width),
    y0: snap(rect.y * png.height), y1: snap((rect.y + rect.height) * png.height),
  }
}

function pixelSample(png: PNG, rect: Rect) {
  const { x0, x1, y0, y1 } = pixelBounds(png, rect)
  const left = Math.floor(x0)
  const top = Math.floor(y0)
  const width = Math.min(png.width, Math.ceil(x1)) - left
  const height = Math.min(png.height, Math.ceil(y1)) - top
  if (x1 <= x0 || y1 <= y0 || width <= 0 || height <= 0) return undefined
  const overlap = (pixel: number, start: number, end: number) =>
    Math.max(0, Math.min(pixel + 1, end) - Math.max(pixel, start))
  const columns = Array.from({ length: width }, (_, index) => overlap(left + index, x0, x1))
  const rows = Array.from({ length: height }, (_, index) => overlap(top + index, y0, y1))
  return {
    area: (x1 - x0) * (y1 - y0),
    forEachOpaque(visit: (pixel: number, area: number) => void) {
      for (const [row, vertical] of rows.entries()) {
        for (const [column, horizontal] of columns.entries()) {
          const pixel = ((top + row) * png.width + left + column) * 4
          const area = vertical * horizontal
          if (area > 0 && png.data[pixel + 3] === 255) visit(pixel, area)
        }
      }
    },
  }
}

function dominant(png: PNG, rect: Rect) {
  const sampled = pixelSample(png, rect)
  if (!sampled) return undefined
  let balance = 0
  let color = 0
  // Weighted cancellation identifies the only possible majority without
  // allocating a histogram for every rendered color.
  sampled.forEachOpaque((pixel, area) => {
    const value = png.data.readUIntBE(pixel, 3)
    if (color === value) balance += area
    else if (balance >= area) balance -= area
    else {
      color = value
      balance = area - balance
    }
  })
  let count = 0
  sampled.forEachOpaque((pixel, area) => {
    if (png.data.readUIntBE(pixel, 3) === color) count += area
  })
  return {
    rgb: [(color >> 16) & 255, (color >> 8) & 255, color & 255],
    majorityShare: count > sampled.area / 2 ? Math.min(1, count / sampled.area) : undefined,
  }
}

function similarSurfaceShare(png: PNG, rect: Rect) {
  const sample = pixelSample(png, rect)
  if (!sample) return undefined
  const channels = [new Float64Array(256), new Float64Array(256), new Float64Array(256)] as const
  let opaque = 0
  sample.forEachOpaque((pixel, area) => {
    opaque += area
    for (const [offset, weights] of channels.entries()) {
      const value = png.data[pixel + offset]!
      weights[value] = weights[value]! + area
    }
  })
  if (opaque / sample.area + roundingTolerance < 0.95) return undefined
  const midpoint = opaque / 2
  const tieTolerance = opaque * roundingTolerance
  const medians = channels.map((weights) => {
    let cumulative = 0
    for (const [value, weight] of weights.entries()) {
      if (weight === 0) continue
      cumulative += weight
      if (cumulative > midpoint + tieTolerance) return value
      if (Math.abs(cumulative - midpoint) <= tieTolerance) {
        const upper = weights.findIndex((nextWeight, index) => index > value && nextWeight > 0)
        return upper === -1 ? value : (value + upper) / 2
      }
    }
    return 255
  })
  const noiseTolerance = 3
  let nearMedian = 0
  sample.forEachOpaque((pixel, area) => {
    if (medians.every((median, offset) => Math.abs(png.data[pixel + offset]! - median) <= noiseTolerance)) {
      nearMedian += area
    }
  })
  return Math.min(1, nearMedian / opaque)
}

// Compare the piecewise-constant images over both grids' pixel intervals. The
// declared fraction remains the crop origin, including pixels cut at the edge.
function commonAxis(firstStart: number, firstSize: number, secondStart: number, secondSize: number) {
  const edges = [0, 1]
  for (const [start, size] of [[firstStart, firstSize], [secondStart, secondSize]] as const) {
    for (let edge = Math.floor(start) + 1; edge < start + size; edge++) {
      edges.push((edge - start) / size)
    }
  }
  edges.sort((left, right) => left - right)
  const intervals = []
  let start = 0
  for (const end of edges) {
    const share = end - start
    if (share <= Number.EPSILON * 8) continue
    const midpoint = start + share / 2
    intervals.push({
      first: Math.floor(firstStart + firstSize * midpoint),
      second: Math.floor(secondStart + secondSize * midpoint),
      share,
    })
    start = end
  }
  return intervals
}

function changedArea(before: PNG, after: PNG, first: Rect, second: Rect, sensitivity: number) {
  const a = pixelBounds(before, first)
  const b = pixelBounds(after, second)
  if (a.x1 <= a.x0 || a.y1 <= a.y0 || b.x1 <= b.x0 || b.y1 <= b.y0) return undefined
  const columns = commonAxis(a.x0, a.x1 - a.x0, b.x0, b.x1 - b.x0)
  const rows = commonAxis(a.y0, a.y1 - a.y0, b.y0, b.y1 - b.y0)
  if (columns.length * rows.length > 4_194_304) return undefined
  const beforePatch = Buffer.alloc(columns.length * rows.length * 4)
  const afterPatch = Buffer.alloc(beforePatch.length)
  let index = 0
  for (const row of rows) {
    for (const column of columns) {
      const firstPixel = (row.first * before.width + column.first) * 4
      const secondPixel = (row.second * after.width + column.second) * 4
      before.data.copy(beforePatch, index, firstPixel, firstPixel + 4)
      after.data.copy(afterPatch, index, secondPixel, secondPixel + 4)
      index += 4
    }
  }
  const changesMask = Buffer.alloc(beforePatch.length)
  pixelmatch(beforePatch, afterPatch, changesMask, columns.length, rows.length,
    { threshold: sensitivity, includeAA: true, diffMask: true })
  let changedShare = 0
  let roundingError = 0
  let alpha = 3
  for (const row of rows) {
    for (const column of columns) {
      if (changesMask[alpha] !== 0 || beforePatch[alpha] !== afterPatch[alpha]) {
        const area = row.share * column.share - roundingError
        const next = changedShare + area
        roundingError = (next - changedShare) - area
        changedShare = next
      }
      alpha += 4
    }
  }
  return changedShare
}

function checkOne(
  rule: Check, spec: Contract, reference: Evidence, candidate: Evidence, before: PNG, after: PNG,
): Finding {
  const finding = (status: Finding["status"], detail: string): Finding => ({
    id: rule.id, dimension: dimensions[rule.kind], basis: rule.basis, status, detail,
  })
  if (rule.kind === "interaction") {
    const matching = candidate.interactions?.filter((entry) => entry.action === rule.action)
    if (matching?.length !== 1) return finding("inconclusive", "A unique interaction receipt is required.")
    return finding(matching[0]!.status, "Candidate interaction receipt recorded.")
  }
  if (rule.kind === "text") {
    const frame = rule.region ?? spec.candidateFrame
    if (!validFrame(frame)) return finding("inconclusive", "Invalid inspection region.")
    const complete = hasCompleteText(candidate, frame)
    const forbidden = new Set((rule.unexpectedLabels ?? []).map(textKey))
    if (rule.absentWhenVisible) forbidden.add(textKey(rule.label))
    const forbiddenMatches = candidate.text?.filter((line) => forbidden.has(textKey(line.value)) &&
      (rule.absentWhenVisible ? overlaps(frame, line.bounds) : contains(frame, line.bounds)))
    const unexpected = forbiddenMatches?.find((line) => line.confidence >= 0.65)
    if (unexpected) return finding("failed", `Unexpected visible text was found: ${unexpected.value}`)
    if (forbiddenMatches?.length) {
      return finding("inconclusive", "Possible forbidden text was observed below the confidence threshold.")
    }
    if (!complete &&
        !candidate.text?.some((line) => line.confidence >= 0.65 && contains(frame, line.bounds))) {
      return finding("inconclusive", "The selected region has no confident text observation.")
    }
    const visible = Boolean(textMatches(candidate, rule.label, frame)?.length)
    if (!visible && textMatches(candidate, rule.label, frame, 0)?.length) {
      return finding("inconclusive", "A possible text match was observed below the confidence threshold.")
    }
    if (rule.absentWhenVisible) {
      if (!complete) return finding("inconclusive", "Text extraction alone cannot establish absence. A complete visible semantic inventory must cover the checked region.")
      return textMatches(candidate, rule.absentWhenVisible, frame)?.length
        ? finding("passed", "Unexpected text was absent in the observed state.")
        : finding("inconclusive", "The expected state witness was not observed.")
    }
    if (visible) return finding("passed", "Expected visible text was found.")
    return complete
      ? finding("failed", `Expected visible text was not found: ${rule.label}`)
      : finding("inconclusive", `Text extraction could not match the expected label: ${rule.label}`)
  }
  if (rule.kind === "layout") {
    const first = uniqueAnchor(reference, rule.referenceLabel, spec.referenceFrame)
    const second = uniqueAnchor(candidate, rule.candidateLabel, spec.candidateFrame)
    if (!first || !second) {
      return finding("inconclusive", "Both frames require one unambiguous anchor for this element.")
    }
    const left = relative(first, spec.referenceFrame)
    const right = relative(second, spec.candidateFrame)
    const properties = ["x", "y", "width", "height"] as const
    const deltas = properties.map((key) => ({
      key, delta: Math.abs(left[key] - right[key]), limit: rule.maxDelta[key],
    }))
    return finding(deltas.every(({ delta, limit }) => delta <= limit + Number.EPSILON * 8) ? "passed" : "failed",
      deltas.map(({ key, delta, limit }) => `${key} ${delta.toFixed(3)} / ${limit}`).join(", "))
  }
  const candidateRegion = locate(rule.candidateRegion, candidate, spec.candidateFrame)
  if (rule.kind === "texture") {
    if (!candidateRegion) return finding("inconclusive", "The content region is out of bounds or ambiguous.")
    const share = similarSurfaceShare(after, candidateRegion)
    if (share === undefined) return finding("inconclusive", "The content sample is not an opaque rendered surface.")
    return finding(share === 1 || share > rule.maxDominantShare + roundingTolerance ? "failed" : "passed",
      `Near-uniform color share ${share} / ${rule.maxDominantShare} in the content region.`)
  }
  const referenceRegion = locate(rule.referenceRegion, reference, spec.referenceFrame)
  if (!referenceRegion || !candidateRegion) return finding("inconclusive", "Both visual regions must be in bounds and unambiguous.")
  if (rule.kind === "fill") {
    const left = dominant(before, referenceRegion)
    const right = dominant(after, candidateRegion)
    if (!left || !right || (left.majorityShare ?? 0) + roundingTolerance < rule.minDominantShare ||
        (right.majorityShare ?? 0) + roundingTolerance < rule.minDominantShare) {
      return finding("inconclusive", "The sample is not dominated by one opaque color.")
    }
    const maxDelta = Math.max(...left.rgb.map((component, index) => Math.abs(component - right.rgb[index]!)))
    return finding(maxDelta <= rule.maxChannelDelta ? "passed" : "failed",
      `sRGB (${left.rgb.join(",")}) vs (${right.rgb.join(",")}); maximum channel delta ${maxDelta}.`)
  }
  const aspect = (rect: Rect, png: PNG) => (rect.width * png.width) / (rect.height * png.height)
  const aspectDelta = Math.abs(aspect(candidateRegion, after) / aspect(referenceRegion, before) - 1)
  if (aspectDelta > rule.maxAspectDelta + Number.EPSILON * 8) {
    return finding("failed", "The region aspect ratio differs beyond the declared tolerance.")
  }
  const sensitivity = rule.colorTolerance ?? 0
  const ratio = changedArea(before, after, referenceRegion, candidateRegion, sensitivity)
  if (ratio === undefined) return finding("inconclusive", "The region exceeds the full-resolution comparison budget. Declare smaller regions.")
  return finding(ratio <= rule.maxChangedRatio + Number.EPSILON * 8 ? "passed" : "failed",
    `Changed-pixel area ratio ${ratio} / ${rule.maxChangedRatio} with color tolerance ${sensitivity}.`)
}

export type AlignmentResult = {
  status: "passed" | "failed" | "inconclusive"
  screen?: string
  checks: Finding[]
  reason?: string
}

export function assessDesignAlignment(
  spec: unknown, reference: unknown, candidate: unknown,
  referencePng: Uint8Array, candidatePng: Uint8Array, candidateSourceSha256: string,
): AlignmentResult {
  const inconclusive = (reason: string, screen?: string): AlignmentResult => ({
    status: "inconclusive", checks: [], reason, ...(screen ? { screen } : {}),
  })
  if (!isSchema(DesignAlignmentContractSchema, spec)) return inconclusive("Invalid comparison contract.")
  if (!isSchema(DesignAlignmentEvidenceSchema, reference) || reference.text?.some(({ bounds }) => !validFrame(bounds)) ||
      (reference.textCoverage && (!reference.text || !reference.textCoverage.every(validFrame)))) {
    return inconclusive("Invalid reference measurements.", spec.screen)
  }
  if (!isSchema(DesignAlignmentEvidenceSchema, candidate) || candidate.text?.some(({ bounds }) => !validFrame(bounds)) ||
      (candidate.textCoverage && (!candidate.text || !candidate.textCoverage.every(validFrame)))) {
    return inconclusive("Invalid candidate measurements.", spec.screen)
  }
  const { screen, checks } = spec
  if (new Set(checks.map(({ id }) => id)).size !== checks.length ||
      !validFrame(spec.referenceFrame) || !validFrame(spec.candidateFrame)) {
    return inconclusive("Check IDs must be unique and content frames must be valid.", screen)
  }
  if (reference.state !== spec.state || candidate.state !== spec.state ||
      reference.mode !== spec.mode || candidate.mode !== spec.mode) {
    return inconclusive("Reference and candidate must have the declared state and mode.", screen)
  }
  if (reference.sourceSha256 !== spec.referenceSha256 ||
      candidate.sourceSha256 !== candidateSourceSha256 ||
      reference.pngSha256 !== sha256(referencePng) || candidate.pngSha256 !== sha256(candidatePng)) {
    return inconclusive("Reference or candidate image no longer matches its evidence.", screen)
  }
  const before = image(referencePng, "reference")
  const after = image(candidatePng, "candidate")
  if (before === "normalize-color" || after === "normalize-color") {
    return inconclusive("Normalize the color profiles to sRGB before comparing the captures.", screen)
  }
  if (before === "normalize-orientation" || after === "normalize-orientation") {
    return inconclusive("Supply upright PNG captures without EXIF orientation metadata.", screen)
  }
  if (before === "unsupported-precision" || after === "unsupported-precision") {
    return inconclusive("16-bit PNG comparison is unsupported. Capture the baseline and candidate in 8-bit sRGB mode.", screen)
  }
  if (!before || !after) return inconclusive("A bounded, non-interlaced, decodable PNG is required for both sides.", screen)
  const results = checks.map((rule) => checkOne(rule, spec, reference, candidate, before, after))
  const missing = spec.required.filter((required) => !results.some(({ dimension }) => dimension === required))
  const status = results.some((result) => result.status === "failed") ? "failed"
    : missing.length || results.some((result) => result.status === "inconclusive") ? "inconclusive" : "passed"
  return { status, screen, checks: results, ...(missing.length ? { reason: `Missing dimensions: ${missing.join(", ")}` } : {}) }
}
