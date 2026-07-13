import { describe, expect, it } from 'vitest';
import { buildRecoveryPrompt } from '../src/main/run/run-snapshot';
import type { AgentRunRow } from '../src/main/run/run-store';

describe('session run resume prompt', () => {
  it('includes completed tools, artifacts, pending gates, prior failure, and filesystem recheck', () => {
    const run = {
      id: 'run-1',
      session_id: 'session-1',
      status: 'interrupted',
      phase: 'tool:Write',
      prompt_preview: '生成管理层周报',
      error_category: 'network',
      error_message: 'connection reset',
      retryable: 1,
      task_kind: 'code',
      workflow_phase: 'execute',
      workflow_attempt: 1,
      workflow_summary_json: JSON.stringify({ pending: ['validate report'] }),
      parent_run_id: null,
      attempt_number: 1,
      checkpoint_reason: 'tool_completed',
    } as AgentRunRow;
    const snapshot = {
      session: { id: 'session-1', cwd: 'C:/workspace' },
      traceSteps: [
        {
          id: 'tool-1',
          type: 'tool_call',
          status: 'completed',
          title: 'Write report',
          toolName: 'Write',
          toolInput: { file_path: 'C:/workspace/report.md' },
          toolOutput: 'written',
        },
        {
          id: 'tool-2',
          type: 'tool_call',
          status: 'running',
          title: 'Validate report',
          toolName: 'Bash',
        },
      ],
      messages: [],
    };

    const prompt = buildRecoveryPrompt({ run, snapshot });

    expect(prompt).toContain('Completed tools');
    expect(prompt).toContain('Write report');
    expect(prompt).toContain('Existing artifacts');
    expect(prompt).toContain('report.md');
    expect(prompt).toContain('Pending gates');
    expect(prompt).toContain('Validate report');
    expect(prompt).toContain('connection reset');
    expect(prompt).toContain('re-check the filesystem');
    expect(prompt).toContain('Do not blindly repeat');
  });
});
