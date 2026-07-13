# Reliable Agent Foundation Design

## Goal

Upgrade Yuma Agent from a collection of loosely connected chat, skill, knowledge,
and run-state features into one reliable desktop-agent foundation. A skill that is
installed, downloaded, bundled, or created must be visible in Settings, inspectable,
and available to the runtime. Knowledge search must reject bad extraction instead of
indexing binary noise. Long tasks must expose durable progress and recoverable state.
Structured artifacts must be machine validated before a run can claim success.

This design applies to the Aisheng operational-planning scenario and to future CAD,
coding, academic-writing, operations-reporting, and customer-specific workflows.

## Chosen Approach

Keep Electron, the existing Pi agent engine, SQLite session data, and current settings
surfaces. Add deterministic services around them instead of replacing the engine.

Alternatives considered:

1. Patch only the Aisheng skill. This is fast but leaves skill visibility, knowledge
   corruption, and long-task recovery broken for every other project.
2. Replace the whole runtime with OpenCode/OpenWork. This has a high migration risk for
   existing chat history, providers, permissions, packaging, licensing, and tools.
3. Build a shared reliability layer around the current runtime. This is selected because
   it fixes the general failure modes while preserving working product behavior.

## Product Requirements

### Skill Center

- Use one canonical registry for built-in, global, project, imported, generated, and
  plugin-provided skills.
- A skill appears in Settings immediately after installation or creation without an app
  restart.
- Runtime availability is calculated with the same validation rules used by the UI.
- Directory name and runtime `name` follow the Agent Skills lowercase identifier rule.
  Chinese customer-facing names are stored separately as `displayName`.
- Each skill detail shows its `SKILL.md`, source, runtime status, validation warnings,
  and an inventory of supporting files.
- Text support files can be previewed. Binary files show type, size, and purpose instead
  of being silently hidden.
- A deterministic agent tool can list, inspect, create, and refresh skills. Conversational
  SOP creation therefore writes through the same manager used by the Settings page.
- Exact requested skill names and aliases are resolved before the model starts work.
  Missing requested skills produce an explicit error and never fall back to knowledge
  search.

### Knowledge Reliability

- PDF extraction uses the package library entry that works in Electron/Node and never
  falls back to raw compressed PDF bytes.
- Every import receives extraction health metadata: `ready`, `limited`, or `rejected`,
  together with warnings and character/chunk counts.
- Control-character ratio, replacement-character ratio, useful-text ratio, maximum
  chunks, and maximum extracted characters form an import quality gate.
- Rejected documents remain visible to administrators but are excluded from retrieval.
- Existing indexes can be audited and repaired from their stored source assets.
- Search is scoped to selected knowledge bases when supplied, requires lexical evidence,
  and returns citations only from healthy documents.
- Skill procedural instructions and knowledge assets remain separate runtime concepts.

### Structured Artifact Validation

- A skill may declare an artifact contract in `skill.json`: output file patterns, JSON
  Schema paths, and optional validation commands.
- After file-producing tools complete, the runtime validates matching artifacts.
- Validation errors become structured workflow evidence and trigger at most two focused
  repair turns.
- The UI distinguishes model claims from machine validation. Only machine validation can
  mark an artifact as verified.
- The Aisheng skill uses this contract for its four JSON Schemas.

### Durable Long Tasks

- Runs persist their task kind, workflow phase, attempt, failure category, and last
  checkpoint throughout execution, not only at the end.
- Snapshots are created at run start, phase changes, tool completion/failure, repair, and
  terminal states.
- On startup, abandoned `running`, `queued`, or `awaiting_permission` runs are marked
  interrupted and offered as resumable work using their latest snapshot.
- Resume creates a new attempt linked to the interrupted run and continues from an
  explicit recovery prompt containing completed work, pending gates, artifacts, and
  previous failure evidence.
- Renderer state hydrates persisted run and snapshot data before applying live events.
  Live events merge by run id and timestamp so reconnects do not duplicate or regress UI
  state.
- Tool failures retain categories such as configuration, authentication, protocol,
  transient network, permission, validation, missing dependency, and cancellation.

## Architecture

### Canonical Skill Registry

`SkillsManager` remains the owner of storage and installation. It produces a rich
`SkillRecord` containing identity, display metadata, source, root path, resources,
validation, and runtime readiness. `AgentRunner` receives runtime paths only from this
registry through `SessionManager`; it no longer independently guesses skill folders.

A new `SkillsRuntimeExtension` exposes deterministic `skill_list`, `skill_inspect`, and
`skill_create` tools. It also injects selected-skill instructions when the user names an
exact skill or alias.

### Knowledge Ingestion and Retrieval

`KnowledgeService` owns extraction health and index repair. Extractors return text plus a
diagnostic report. The chunker accepts only healthy or intentionally limited text and
enforces bounded output. Search first filters document health and permissions, then uses
lexical coverage plus the existing local vector signal. A vector collision without a
matched query token cannot produce a result.

### Artifact Contracts

`ArtifactValidationService` loads a selected skill's `skill.json`, locates generated
artifacts under the workspace, and validates JSON with the bundled Ajv implementation.
The result is stored in workflow summary and snapshot data. The service is generic; CAD
and code checks may add contract adapters later without changing session orchestration.

### Run Recovery

`AgentRunStore` adds parent-attempt and interruption metadata plus list/recovery queries.
`SessionManager` checkpoints around meaningful events and exposes get/resume IPC methods.
The renderer keeps persisted and live run data in one merge function.

## Error Handling

- Invalid skills remain visible with a clear `不可调用` status and actionable warnings.
- Failed imports never disappear; rejected knowledge documents remain auditable and can
  be reindexed after the extractor is fixed.
- Artifact validation failure cannot be converted into success by assistant prose.
- Recovery never blindly reruns destructive tools. The resume prompt identifies completed
  steps and requires rechecking current filesystem state.
- Existing user conversations, model profiles, and customer data remain in their current
  stores and are not reset by this upgrade.

## Compatibility and Packaging

- Existing valid `SKILL.md` directories continue to work without `skill.json`.
- Packaged `.claude/skills` remain built-in skills; customer-created skills remain under
  user data and survive upgrades.
- Internal and customer installers share the same feature code. Licensing differences do
  not create separate skill or knowledge implementations.
- No database or index migration deletes customer data. Schema extensions use additive
  defaults and index repair is explicit.

## Verification Gates

The upgrade is complete only when all of the following pass:

1. Built-in, GitHub-imported, folder-installed, and text-created skills appear in Settings
   and expose their support-file inventory.
2. The runtime lists the same skill ids and paths shown by Settings.
3. A conversational SOP request creates a skill through the runtime tool and the open
   Settings page refreshes automatically.
4. A malformed skill remains visible but cannot be selected by the runtime.
5. A valid PDF produces readable chunks; a binary/corrupt extraction is rejected and
   excluded from search.
6. The existing poisoned knowledge index can be audited and repaired.
7. A valid Aisheng sample passes four schemas; an invalid output fails and a repair turn
   receives exact validation errors.
8. An interrupted long run is persisted, shown after restart, and resumed as a linked
   attempt without losing completed artifacts.
9. Focused tests, full typecheck, full Vitest suite, renderer build, packaged skill
   preflight, and a real Electron smoke test pass.

## Scope Boundaries

This phase does not replace the Pi engine, add cloud synchronization, or claim general
multimodal transcription for audio/video. Those assets remain visible and can later be
connected to OCR/ASR/video-analysis providers through the same extraction contract.
The Aisheng 13-stage MQTT transport remains a separate protocol phase; this upgrade makes
its JSON generation and validation dependable first.
