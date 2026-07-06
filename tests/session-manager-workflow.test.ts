import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

const sessionManagerPath = path.resolve(process.cwd(), 'src/main/session/session-manager.ts');
const rendererTypesPath = path.resolve(process.cwd(), 'src/renderer/types/index.ts');

describe('SessionManager workflow integration', () => {
  it('wires task workflow classification, prompt policy, and CAD verification gates', () => {
    const source = fs.readFileSync(sessionManagerPath, 'utf8');

    expect(source).toContain("from '../workflow/task-workflow'");
    expect(source).toContain("from '../workflow/cad-workflow'");
    expect(source).toContain('classifyTaskKind');
    expect(source).toContain('buildWorkflowPromptPrefix');
    expect(source).toContain('evaluateCadWorkflow');
    expect(source).toContain('maxRepairAttempts');
  });

  it('persists task kind and workflow fields into renderer run updates', () => {
    const sessionManager = fs.readFileSync(sessionManagerPath, 'utf8');
    const rendererTypes = fs.readFileSync(rendererTypesPath, 'utf8');

    expect(sessionManager).toContain('taskKind: run.task_kind');
    expect(sessionManager).toContain('workflowPhase: run.workflow_phase');
    expect(sessionManager).toContain('workflowAttempt: run.workflow_attempt');
    expect(sessionManager).toContain('workflowSummary:');
    expect(rendererTypes).toContain('taskKind?: TaskKind');
    expect(rendererTypes).toContain('workflowPhase?: WorkflowPhase');
    expect(rendererTypes).toContain('workflowAttempt: number');
  });
});
