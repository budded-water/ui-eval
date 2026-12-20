import { constants } from "node:fs"
import { open } from "node:fs/promises"

import { assessDesignAlignment, sha256 } from "../verification/design-alignment"

const usage = "Usage: bun run design:assess <contract.json> <reference.json> <reference.png> <candidate.json> <candidate.png> <candidate-source-sha256>"
const utf8 = new TextDecoder("utf-8", { fatal: true })

async function bounded(path: string, maximum: number): Promise<Buffer> {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const info = await file.stat()
    if (!info.isFile() || info.size === 0 || info.size > maximum) {
      throw new Error("Missing, empty or oversized comparison input.")
    }
    const bytes = Buffer.alloc(info.size)
    const { bytesRead } = await file.read(bytes, 0, bytes.length)
    if (bytesRead !== info.size || (await file.stat()).size !== info.size) {
      throw new Error("Comparison input changed while being read.")
    }
    return bytes
  } finally {
    await file.close()
  }
}

async function main() {
  const args = process.argv.slice(2)
  if (args.length === 1 && args[0] === "--help") {
    console.log(usage)
    return
  }
  if (args.length !== 6 || !/^[a-f0-9]{64}$/.test(args[5]!)) throw new Error(usage)
  const [contractPath, referencePath, referenceImage, candidatePath, candidateImage, candidateSource] = args as
    [string, string, string, string, string, string]
  const [contract, reference, referencePng, candidate, candidatePng] = await Promise.all([
    bounded(contractPath, 256 * 1024), bounded(referencePath, 1024 * 1024), bounded(referenceImage, 24 * 1024 * 1024),
    bounded(candidatePath, 1024 * 1024), bounded(candidateImage, 24 * 1024 * 1024),
  ])
  const verdict = assessDesignAlignment(JSON.parse(utf8.decode(contract)), JSON.parse(utf8.decode(reference)),
    JSON.parse(utf8.decode(candidate)), referencePng, candidatePng, candidateSource)
  console.log(JSON.stringify({
    format: "design-alignment-receipt/1",
    contractSha256: sha256(contract), referenceEvidenceSha256: sha256(reference),
    candidateEvidenceSha256: sha256(candidate), candidateSourceSha256: candidateSource,
    ...verdict,
  }, null, 2))
  process.exitCode = verdict.status === "passed" ? 0 : verdict.status === "failed" ? 1 : 2
}

try {
  await main()
} catch (error) {
  process.stderr.write(`design-assess: ${error instanceof SyntaxError ? "Invalid JSON comparison input." : (error as Error).message}\n`)
  process.exitCode = 2
}
