# Reliable Agent Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make every installed or generated skill visible and runtime-usable, keep knowledge retrieval free of corrupt extraction, validate structured artifacts with machines, and make long agent runs observable and recoverable.

**Architecture:** Preserve Electron, Pi, SQLite, and the current Settings surfaces. Introduce focused inspection, extraction-quality, artifact-validation, and run-recovery modules, then wire them through existing managers and IPC so UI and runtime consume the same authoritative state.

**Tech Stack:** Electron 41, TypeScript, React 18, Zustand, better-sqlite3, Pi coding agent, TypeBox, Ajv 8, Vitest.

## Global Constraints

- Preserve existing conversations, provider profiles, licenses, user-created skills, and knowledge assets.
- Existing valid `SKILL.md` directories work without `skill.json`.
- Customer and internal builds use the same feature implementation.
- Invalid skills remain visible with actionable warnings but cannot enter runtime skill paths.
- Rejected knowledge documents remain visible but never participate in retrieval.
- Only machine validation may mark a structured artifact verified.
- Resume must not blindly repeat completed or destructive tool actions.

---

## File Structure

- Create `src/main/skills/skill-inspector.ts`: parse runtime identity, optional manifest, aliases, validation, and support-file inventory.
- Create `src/main/skills/skills-runtime-extension.ts`: deterministic agent tools for skill list, inspect, create, and refresh.
- Modify `src/main/skills/skills-manager.ts`: make inspector output canonical for UI, installation, and runtime paths.
- Modify `src/renderer/components/settings/SettingsSkills.tsx`: show valid Chinese UI, runtime status, source path, warnings, and support files.
- Create `src/main/enterprise/knowledge-extraction.ts`: safe extractors and extraction-quality diagnostics.
- Modify `src/main/enterprise/knowledge-service.ts`: health-aware bounded indexing, audit/reindex, and lexical-gated search.
- Modify `src/renderer/components/settings/SettingsKnowledge.tsx`: show health and run index repair.
- Create `src/main/workflow/artifact-validation.ts`: load skill artifact contracts and validate JSON artifacts with Ajv.
- Modify `src/main/session/session-manager.ts`: exact skill routing, validation/repair loop, checkpoints, and resume.
- Modify `src/main/run/run-store.ts`: interrupted state, parent attempt, recovery queries, and checkpoint metadata.
- Create `src/renderer/components/RunStatusPanel.tsx`: durable progress, validation evidence, failure category, and resume action.
- Modify `src/renderer/store/index.ts` and `src/renderer/hooks/useIPC.ts`: timestamp-aware persisted/live state merge.
- Modify `.claude/skills/aisheng-operational-plan-json`: valid runtime identity and four-schema artifact contract.

### Task 1: Canonical Skill Inspection

**Files:**
- Create: `src/main/skills/skill-inspector.ts`
- Modify: `src/renderer/types/index.ts`
- Test: `tests/skill-inspector.test.ts`

**Interfaces:**
- Produces `inspectSkillDirectory(rootPath, source): SkillInspection`.
- Produces `SkillResource`, `SkillValidation`, `SkillManifest`, and rich optional fields on `Skill`.

- [ ] **Step 1: Write failing inspector tests**

```ts
it('keeps an invalid skill visible but marks it unavailable', () => {
  const result = inspectSkillDirectory(skillRoot, 'global');
  expect(result.runtimeStatus).toBe('invalid');
  expect(result.validation.errors).toContain('name must use lowercase letters, numbers, and hyphens');
});

it('lists markdown, schema, script, and binary support resources', () => {
  const result = inspectSkillDirectory(skillRoot, 'builtin');
  expect(result.resources.map((item) => item.kind)).toEqual(
    expect.arrayContaining(['prompt', 'schema', 'script', 'binary'])
  );
});
```

- [ ] **Step 2: Run `npx vitest run tests/skill-inspector.test.ts` and verify module-not-found failure**
- [ ] **Step 3: Implement inspector with runtime name `/^[a-z0-9]+(?:-[a-z0-9]+)*$/`, optional `skill.json`, path containment, text/binary classification, byte size, and warnings**
- [ ] **Step 4: Run the test and verify all inspector cases pass**
- [ ] **Step 5: Commit with `feat: add canonical skill inspection`**

### Task 2: SkillsManager and Runtime Use One Registry

**Files:**
- Modify: `src/main/skills/skills-manager.ts`
- Create: `src/main/skills/skills-runtime-extension.ts`
- Modify: `src/main/index.ts`
- Modify: `src/main/session/session-manager.ts`
- Modify: `src/main/claude/agent-runner.ts`
- Test: `tests/skills-runtime-registry.test.ts`
- Test: `tests/skills-runtime-extension.test.ts`

**Interfaces:**
- `SkillsManager.listSkills()` returns rich canonical records.
- `SkillsManager.getRuntimeSkillPaths(sessionId, projectPath)` returns only ready roots.
- `SkillsRuntimeExtension.beforeSessionRun()` supplies `skill_list`, `skill_inspect`, `skill_create`, and `skill_refresh`.

- [ ] **Step 1: Write a failing registry parity test**

```ts
const listed = await manager.listSkills();
const runtimePaths = await manager.getRuntimeSkillPaths('session-1');
expect(runtimePaths).toEqual(
  listed.filter((skill) => skill.runtimeStatus === 'ready' && skill.enabled).map((skill) => skill.rootPath)
);
```

- [ ] **Step 2: Write failing runtime-tool tests that create an SOP skill and observe a storage change event**
- [ ] **Step 3: Run both tests and verify missing methods/tools fail**
- [ ] **Step 4: Replace ad-hoc metadata parsing in `SkillsManager` with `inspectSkillDirectory`, slug generated names, and preserve customer-facing `displayName` in `skill.json`**
- [ ] **Step 5: Implement runtime tools; `skill_create` must call `createSkillFromText` rather than writing files directly**
- [ ] **Step 6: Pass registry paths from `SessionManager` to `AgentRunner`; remove independent fallback path guessing for managed skills**
- [ ] **Step 7: Run `npx vitest run tests/skills-runtime-registry.test.ts tests/skills-runtime-extension.test.ts tests/agent-runner-pi.test.ts`**
- [ ] **Step 8: Commit with `feat: unify skill ui and runtime registry`**

### Task 3: Skill Center Resource Detail and Chinese UI

**Files:**
- Modify: `src/main/skills/skills-manager.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/main/index.ts`
- Modify: `src/renderer/components/settings/SettingsSkills.tsx`
- Modify: `src/renderer/i18n/locales/zh.json`
- Test: `tests/settings-skills-resource-ui.test.ts`
- Test: `tests/skills-manager-resource.test.ts`

**Interfaces:**
- `readSkillResource(skillId, relativePath)` returns `{ relativePath, content?, size, kind, editable }`.
- `updateSkillResource` accepts editable UTF-8 text resources only.

- [ ] **Step 1: Write failing tests for path-contained resource read, binary metadata, and traversal rejection**
- [ ] **Step 2: Write a failing UI test requiring `资源文件`, `运行状态`, `调用标识`, and warning rendering**
- [ ] **Step 3: Run focused tests and verify failures**
- [ ] **Step 4: Add resource IPC with root containment and a 1 MB text-preview limit**
- [ ] **Step 5: Replace mojibake literals in `SettingsSkills.tsx` with i18n keys and add a tabbed detail modal for `SKILL.md` and support files**
- [ ] **Step 6: Keep the open page hot-refreshed through the existing storage watcher event**
- [ ] **Step 7: Run `npx vitest run tests/settings-skills-resource-ui.test.ts tests/skills-manager-resource.test.ts tests/settings-skills-category-ui.test.ts`**
- [ ] **Step 8: Commit with `feat: expose complete skill resources in settings`**

### Task 4: Safe Knowledge Extraction and Index Health

**Files:**
- Create: `src/main/enterprise/knowledge-extraction.ts`
- Modify: `src/shared/enterprise-types.ts`
- Modify: `src/main/enterprise/knowledge-service.ts`
- Modify: `src/main/enterprise/report-template-service.ts`
- Test: `tests/knowledge-extraction.test.ts`
- Test: `tests/enterprise-knowledge-service.test.ts`

**Interfaces:**
- `extractKnowledgeText(filePath): Promise<ExtractionResult>` returns text, MIME type, health, warnings, and metrics.
- `assessExtractedText(text, sourceBytes): ExtractionAssessment` applies bounded quality rules.

- [ ] **Step 1: Add a valid generated PDF fixture test and a binary-garbage rejection test**
- [ ] **Step 2: Add a test proving one document cannot exceed 2 MB extracted text or 2,500 chunks**
- [ ] **Step 3: Run tests and verify current raw-PDF fallback fails the garbage case**
- [ ] **Step 4: Load `pdf-parse/lib/pdf-parse.js` through `createRequire`, remove raw-byte parenthesis extraction, and return `rejected` when parsing fails**
- [ ] **Step 5: Add health fields to documents, bounded chunking, and exclusion of non-ready documents from search**
- [ ] **Step 6: Require at least one lexical token match before vector scoring can admit a result; weight lexical score at 0.65**
- [ ] **Step 7: Reuse safe PDF extraction for report templates**
- [ ] **Step 8: Run knowledge and report-template tests**
- [ ] **Step 9: Commit with `fix: reject corrupt enterprise knowledge extraction`**

### Task 5: Knowledge Audit, Repair, and UI

**Files:**
- Modify: `src/main/enterprise/knowledge-service.ts`
- Modify: `src/main/index.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/renderer/components/settings/SettingsKnowledge.tsx`
- Test: `tests/knowledge-index-repair.test.ts`
- Test: `tests/settings-knowledge-health-ui.test.ts`

**Interfaces:**
- `auditIndex()` returns totals and unhealthy document ids without mutation.
- `repairIndex()` re-extracts stored assets, atomically replaces chunks, and preserves document identity/permissions/tags.

- [ ] **Step 1: Write a failing migration test with a legacy document containing control-heavy chunks**
- [ ] **Step 2: Write a failing UI test for health badges and `检查并修复索引`**
- [ ] **Step 3: Run tests and verify missing audit APIs**
- [ ] **Step 4: Implement atomic audit/repair with per-document error isolation and backup of the pre-repair index**
- [ ] **Step 5: Add IPC and Settings progress/result UI**
- [ ] **Step 6: Run focused tests and an audit-only command against the current 175 MB index**
- [ ] **Step 7: Run repair, verify corrupt chunks are removed, and verify source assets remain**
- [ ] **Step 8: Commit with `feat: add knowledge index health repair`**

### Task 6: Generic Structured Artifact Contracts

**Files:**
- Add dependency: `ajv@8.18.0`
- Create: `src/main/workflow/artifact-validation.ts`
- Modify: `src/renderer/types/index.ts`
- Modify: `src/main/session/session-manager.ts`
- Test: `tests/artifact-validation.test.ts`
- Test: `tests/session-manager-artifact-repair.test.ts`

**Interfaces:**
- `validateArtifacts({ workspacePath, skillRoot, contract }): ArtifactValidationReport`.
- `ArtifactValidationReport` contains matched files, schema results, errors, and `passed`.

- [ ] **Step 1: Write failing tests for four-schema success, invalid nested fields, path escape rejection, and missing artifact patterns**
- [ ] **Step 2: Run tests and verify module-not-found failure**
- [ ] **Step 3: Install Ajv as a direct production dependency**
- [ ] **Step 4: Implement contract loading from `skill.json`, schema compilation, file matching, and concise validation errors**
- [ ] **Step 5: Wire validation after agent execution; persist report and perform at most two repair turns with exact errors**
- [ ] **Step 6: Run artifact and session repair tests**
- [ ] **Step 7: Commit with `feat: validate structured agent artifacts`**

### Task 7: Durable Checkpoints and Recovery

**Files:**
- Modify: `src/main/run/run-store.ts`
- Modify: `src/main/run/run-snapshot.ts`
- Modify: `src/main/session/session-manager.ts`
- Modify: `src/main/index.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/renderer/types/index.ts`
- Test: `tests/run-recovery.test.ts`
- Test: `tests/session-manager-run-resume.test.ts`

**Interfaces:**
- Add status `interrupted` and fields `parent_run_id`, `attempt_number`, `checkpoint_reason`.
- `recoverInterruptedRuns()` atomically marks abandoned active runs interrupted.
- `resumeRun(runId)` starts a linked attempt from the latest snapshot.

- [ ] **Step 1: Write failing store tests for interruption migration, linked attempt creation, and snapshot retrieval by run**
- [ ] **Step 2: Write a failing session test requiring recovery prompt sections for completed tools, artifacts, pending gates, and prior failure**
- [ ] **Step 3: Run tests and verify failures**
- [ ] **Step 4: Add additive columns, recovery queries, and checkpoints at start, phase, tool completion/failure, repair, and terminal state**
- [ ] **Step 5: Implement resume IPC; require filesystem recheck and prohibit blind repetition in the recovery prompt**
- [ ] **Step 6: Run recovery, run-store, failure-classifier, and session workflow tests**
- [ ] **Step 7: Commit with `feat: resume interrupted agent runs`**

### Task 8: Renderer Run Merge and Status Panel

**Files:**
- Create: `src/renderer/utils/run-state.ts`
- Create: `src/renderer/components/RunStatusPanel.tsx`
- Modify: `src/renderer/store/index.ts`
- Modify: `src/renderer/hooks/useIPC.ts`
- Modify: `src/renderer/components/ChatView.tsx`
- Test: `tests/run-state-merge.test.ts`
- Test: `tests/run-status-panel.test.ts`

**Interfaces:**
- `mergeAgentRun(current, incoming)` rejects older timestamps and different stale run ids.
- `RunStatusPanel` renders phase, attempt, validation, failure category, retryability, and resume.

- [ ] **Step 1: Write failing merge tests for duplicate, out-of-order, persisted-then-live, and new-attempt events**
- [ ] **Step 2: Write a failing panel test for interrupted/resume and validation-failed states**
- [ ] **Step 3: Run tests and verify missing utility/component**
- [ ] **Step 4: Implement one merge function used by hydration and IPC**
- [ ] **Step 5: Add the compact status panel above the message composer and connect resume IPC**
- [ ] **Step 6: Run renderer store, IPC, merge, and panel tests**
- [ ] **Step 7: Commit with `feat: show durable agent run progress`**

### Task 9: Aisheng Skill Contract and Cross-Project Regression

**Files:**
- Modify: `.claude/skills/aisheng-operational-plan-json/SKILL.md`
- Create: `.claude/skills/aisheng-operational-plan-json/skill.json`
- Test: `tests/aisheng-skill-contract.test.ts`
- Test: `tests/reliable-agent-foundation-e2e.test.ts`

**Interfaces:**
- Runtime id is `aisheng-operational-plan-json`.
- Display name is `西安爱生作战计划 JSON 生成`.
- Contract validates the top-level output plus plan, every task, and every template.

- [ ] **Step 1: Write a failing test asserting valid identity, visible resources, aliases, and four-schema sample validation**
- [ ] **Step 2: Write a failing cross-project test covering imported skill, generated SOP skill, healthy knowledge result, invalid artifact rejection, and interrupted-run recovery**
- [ ] **Step 3: Run tests and verify failures**
- [ ] **Step 4: Add manifest and strengthen `SKILL.md` to require reading rules/schemas/sample and running machine validation**
- [ ] **Step 5: Run Aisheng and foundation end-to-end tests**
- [ ] **Step 6: Commit with `feat: harden aisheng operational planning skill`**

### Task 10: Full Verification, Desktop Smoke Test, and Packaging

**Files:**
- Modify only files required by discovered verification failures.
- Verify: `electron-builder.yml`, `.claude/skills`, internal/customer package scripts.

- [ ] **Step 1: Run `npm run typecheck`**
- [ ] **Step 2: Run `npm test -- --run`**
- [ ] **Step 3: Run `npm run lint` and classify pre-existing versus introduced findings**
- [ ] **Step 4: Run `npx vite build` and packaged-skill preflight tests**
- [ ] **Step 5: Start Electron development mode and verify Skills, Knowledge, and Run Status visually**
- [ ] **Step 6: In the real app, create an SOP skill conversationally and verify it appears without restart**
- [ ] **Step 7: In the real app, run Aisheng generation and verify machine validation evidence**
- [ ] **Step 8: Interrupt a long task, restart the app, resume it, and verify linked-attempt continuity**
- [ ] **Step 9: Build internal and customer Windows packages and inspect packaged skill manifests/resources**
- [ ] **Step 10: Run `git diff --check`, review the complete diff, and commit verification fixes**

## Self-Review

- Spec coverage: all Skill Center, knowledge reliability, artifact validation, durable-run, compatibility, packaging, and nine verification gates map to Tasks 1-10.
- Placeholder scan: no deferred implementation steps or unspecified tests remain.
- Type consistency: skill inspection flows from Task 1 into Tasks 2-3; extraction health flows from Task 4 into Task 5; artifact reports flow from Task 6 into Tasks 8-9; linked runs flow from Task 7 into Task 8.
