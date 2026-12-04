// Default imports describe executable web behavior. Forward multi-platform,
// design-binding and governance contracts require an explicit namespace.
export * as forwardContracts from "./contracts/index"
// Experimental native evidence is a separate contract, not a Web policy pass.
export * as nativePilot from "./native-pilot/index"
export {
  VerificationPlanSchema, VerificationEvidenceSchema, VerificationAssessmentSchema, VerificationRecordSchema,
  assertVerificationPlan, type VerificationPlan, type VerificationEvidence, type VerificationAssessment, type VerificationRecord,
} from "./contracts/verification"
export { assessVerification, assertVerificationRecord } from "./verification/assess"
export { canonicalJson, canonicalDigest, canonicalSpecDigest, DigestExclusionProfiles } from "./contracts/canonical-json"
export {
  ArtifactRefSchema, CaptureBundleSchema, EvaluationPlanSchema,
  DeploymentIdentitySchema, DeploymentVerificationSchema, ExecutionTargetSchema,
  EvaluationPolicySchema, EvaluationReportSchema, GeometryEvaluatorConfigSchema,
  SealedRunManifestSchema, WebResolvedScenarioPlanSchema,
} from "./contracts/schemas"
export {
  ContractValidationError, validateArtifactRef, validateCaptureBundle,
  validateEvaluationPlan, validateEvaluationPolicy, validateEvaluationReport,
  validateGeometryEvaluatorConfig, validateSealedRunManifest,
  validateLayoutEvidencePayload, validateStylesEvidencePayload,
} from "./contracts/validation"
export type {
  ArtifactRef, CaptureBundle, CaptureBundleSpec, CaptureCapability,
  Digest, CoverageCounts, EvaluationPlan, EvaluationPolicy, EvaluationPolicySpec,
  EvaluationReport, EvaluationReportSpec, Finding, GateExpression,
  GeometryEvaluatorConfig, DesignTokenSet, LayoutEvidencePayload, StylesEvidencePayload,
  PolicySource, SealedRunManifest, SourceRevision, WebResolvedScenarioPlan,
  WebRuntimeLocator, WebScenarioStep, WebCheckpointSpec,
  DeploymentIdentity, DeploymentVerification, ExecutionTarget,
} from "./contracts/model"
export {
  ProjectConfigSchema,
  ProjectConfigError,
  WebScenarioSourceSchema,
  WebPolicySourceSchema,
  assertProjectConfig,
  assertWebScenarioSource,
  assertWebPolicySource,
  validateProjectConfig,
  validateWebScenarioSource,
  validateWebPolicySource,
  type ProjectConfig,
  type WebScenarioSource,
  type WebPolicySource,
} from "./project/config"
export {
  evaluateScenario,
  type EvaluateScenarioOptions,
  type EvaluateScenarioResult,
  type EvaluationRunResult,
} from "./orchestrator/evaluate"
export {
  initUiEvalProject,
  type InitUiEvalProjectOptions,
  type InitUiEvalProjectResult,
} from "./cli/init"
export { runDoctor, type DoctorOptions, type DoctorResult } from "./cli/doctor"
export {
  runAgentSuite,
  type AgentRunResult,
  type RunAgentOptions,
} from "./agent/run"
export {
  renderAgentSummaryHtml,
  writeAgentSummaryArtifacts,
} from "./agent/report"
export { AgentSuiteSchema, type AgentSuite } from "./agent/config"
export { AgentRunResultSchema } from "./agent/model"
export { IncompleteCleanupError } from "./runtime/cleanup"
export { ExecutionProfileSchema, resolveExecutionProfile, type ExecutionProfile } from "./project/execution-profile"
export { selectAgentScenarios } from "./agent/selection"
export * as wechatPilot from "./wechat-pilot/index"
export { IntegrationInterruptedError, runIntegrationSuite, type IntegrationOptions } from "./integration/run"
export { EnginePinSchema, IntegrationSuiteSchema, type EnginePin, type IntegrationSuite } from "./integration/config"
export {
  prepareIntegrationHandoff,
  verifyIntegrationHandoff,
  type IntegrationHandoffExpectation,
  type IntegrationHandoffScope,
} from "./integration/handoff"
export { verifyEnginePin } from "./integration/engine"
export { IntegrationResultSchema, assertIntegrationResult, type IntegrationResult } from "./integration/model"
export {
  IntegrationSessionSchema, IntegrationSessionStartSchema, IntegrationSessionReadySchema,
  IntegrationSessionStopSchema, IntegrationSessionStoppedSchema,
  type IntegrationSession, type IntegrationSessionStart, type IntegrationSessionReady,
  type IntegrationSessionStop, type IntegrationSessionStopped,
} from "./integration/session-protocol"
export {
  LocalArtifactStore,
  RunStore,
  type ArtifactRef as LocalArtifactRef,
} from "./storage-local/index"
