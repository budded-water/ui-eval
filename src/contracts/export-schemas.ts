import { mkdir, writeFile } from "node:fs/promises"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"
import type { TSchema } from "@sinclair/typebox"
import { AgentSuiteSchema } from "../agent/config"
import { AgentRunResultSchema } from "../agent/model"
import { NativePilotProjectSchema, NativePilotScenarioSchema } from "../native-pilot/config"
import { NativePilotResultSchema } from "../native-pilot/report"
import { NativeSerialExecutionSchema } from "../native-pilot/serial-capture"
import { NativeReviewResultSchema } from "../native-pilot/review"
import { NativeProgressScopeSchema, NativeProgressResultSchema } from "../native-pilot/progress"
import { WechatPilotProjectSchema, WechatPilotScenarioSchema } from "../wechat-pilot/config"
import { WechatPilotResultSchema } from "../wechat-pilot/report"
import { WechatProbeResultSchema } from "../wechat-pilot/probe"
import { WechatReviewResultSchema } from "../wechat-pilot/review"
import { WechatAssessmentScopeSchema } from "../wechat-pilot/assess"
import { EnginePinSchema, IntegrationSuiteSchema } from "../integration/config"
import { IntegrationResultSchema } from "../integration/model"
import { DesignAlignmentContractSchema, DesignAlignmentEvidenceSchema } from "../verification/design-alignment"
import { VerificationPlanSchema, VerificationEvidenceSchema, VerificationAssessmentSchema, VerificationRecordSchema } from "./verification"
import {
  IntegrationSessionSchema, IntegrationSessionStartSchema, IntegrationSessionReadySchema,
  IntegrationSessionStopSchema, IntegrationSessionStoppedSchema,
} from "../integration/session-protocol"

import {
  ProjectConfigSchema,
  ScenarioSourceSchema as AuthoringScenarioSourceSchema,
  WebPolicySourceSchema,
} from "../project/config"
import {
  CaptureBundleSchema,
  DesignContractSchema,
  DeploymentIdentitySchema,
  GeometryEvaluatorConfigSchema,
  MockServerFixtureConfigSchema,
  EvaluationPlanSchema,
  EvaluationPolicySchema,
  EvaluationReportSchema,
  ResolvedScenarioPlanSchema,
  ScenarioManifestSchema,
  SealedRunManifestSchema,
} from "./schemas"

const DRAFT = "https://json-schema.org/draft/2020-12/schema"

const schemaFiles: ReadonlyArray<readonly [string, TSchema]> = [
  ["verification-plan.schema.json", VerificationPlanSchema],
  ["verification-evidence.schema.json", VerificationEvidenceSchema],
  ["verification-assessment.schema.json", VerificationAssessmentSchema],
  ["verification-record.schema.json", VerificationRecordSchema],
  ["engine-pin.schema.json", EnginePinSchema],
  ["integration-suite.schema.json", IntegrationSuiteSchema],
  ["integration-result.schema.json", IntegrationResultSchema],
  ["integration-session.schema.json", IntegrationSessionSchema],
  ["integration-session-start.schema.json", IntegrationSessionStartSchema],
  ["integration-session-ready.schema.json", IntegrationSessionReadySchema],
  ["integration-session-stop.schema.json", IntegrationSessionStopSchema],
  ["integration-session-stopped.schema.json", IntegrationSessionStoppedSchema],
  ["native-pilot-project.schema.json", NativePilotProjectSchema],
  ["native-pilot-scenario.schema.json", NativePilotScenarioSchema],
  ["native-pilot-result.schema.json", NativePilotResultSchema],
  ["native-serial-execution.schema.json", NativeSerialExecutionSchema],
  ["native-review-result.schema.json", NativeReviewResultSchema],
  ["native-progress-scope.schema.json", NativeProgressScopeSchema],
  ["native-progress-result.schema.json", NativeProgressResultSchema],
  ["wechat-pilot-project.schema.json", WechatPilotProjectSchema],
  ["wechat-pilot-scenario.schema.json", WechatPilotScenarioSchema],
  ["wechat-pilot-result.schema.json", WechatPilotResultSchema],
  ["wechat-probe-result.schema.json", WechatProbeResultSchema],
  ["wechat-review-result.schema.json", WechatReviewResultSchema],
  ["wechat-assessment-scope.schema.json", WechatAssessmentScopeSchema],
  ["deployment-identity.schema.json", DeploymentIdentitySchema],
  ["agent-suite.schema.json", AgentSuiteSchema],
  ["agent-summary.schema.json", AgentRunResultSchema],
  ["project.schema.json", ProjectConfigSchema],
  ["scenario-source.schema.json", AuthoringScenarioSourceSchema],
  ["policy-source.schema.json", WebPolicySourceSchema],
  ["scenario-manifest.schema.json", ScenarioManifestSchema],
  ["resolved-scenario-plan.schema.json", ResolvedScenarioPlanSchema],
  ["sealed-run-manifest.schema.json", SealedRunManifestSchema],
  ["design-contract.schema.json", DesignContractSchema],
  ["design-alignment-contract.schema.json", DesignAlignmentContractSchema],
  ["design-alignment-evidence.schema.json", DesignAlignmentEvidenceSchema],
  ["geometry-evaluator-config.schema.json", GeometryEvaluatorConfigSchema],
  ["mock-server-fixture-config.schema.json", MockServerFixtureConfigSchema],
  ["capture-bundle.schema.json", CaptureBundleSchema],
  ["evaluation-plan.schema.json", EvaluationPlanSchema],
  ["evaluation-policy.schema.json", EvaluationPolicySchema],
  ["evaluation-report.schema.json", EvaluationReportSchema],
]

export async function exportContractSchemas(outputDirectory: string) {
  await mkdir(outputDirectory, { recursive: true })
  for (const [name, schema] of schemaFiles) {
    const output = {
      $schema: DRAFT,
      ...schema,
    }
    await writeFile(
      resolve(outputDirectory, name),
      `${JSON.stringify(output, null, 2)}\n`,
      "utf8",
    )
  }
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : ""
if (invokedPath === fileURLToPath(import.meta.url)) {
  const outputDirectory = resolve(
    process.cwd(),
    process.argv[2] ?? "schemas",
  )
  void exportContractSchemas(outputDirectory).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error)
    process.stderr.write(`Failed to export UI Eval schemas: ${message}\n`)
    process.exitCode = 1
  })
}
