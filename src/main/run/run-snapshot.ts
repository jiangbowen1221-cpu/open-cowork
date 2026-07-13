import type { Message, Session, TraceStep } from '../../renderer/types';
import type { AgentRunRow } from './run-store';

export interface RunSnapshotReadModel {
  session: Session;
  run: AgentRunRow;
  messages: Message[];
  traceSteps: TraceStep[];
  capturedAt: number;
}

export function buildRunSnapshot(input: {
  session: Session;
  run: AgentRunRow;
  messages: Message[];
  traceSteps: TraceStep[];
  now?: number;
}): RunSnapshotReadModel {
  return {
    session: input.session,
    run: input.run,
    messages: input.messages,
    traceSteps: input.traceSteps,
    capturedAt: input.now ?? Date.now(),
  };
}

export function buildRecoveryPrompt(input: { run: AgentRunRow; snapshot: unknown }): string {
  const snapshot = (input.snapshot || {}) as Partial<RunSnapshotReadModel>;
  const traceSteps = Array.isArray(snapshot.traceSteps) ? snapshot.traceSteps : [];
  const completedTools = traceSteps.filter(
    (step) => step.type === 'tool_call' && step.status === 'completed'
  );
  const pendingTools = traceSteps.filter(
    (step) => step.status === 'pending' || step.status === 'running' || step.status === 'error'
  );
  const artifactPaths = new Set<string>();
  for (const step of traceSteps) {
    const inputValue = step.toolInput || {};
    for (const key of ['file_path', 'path', 'outputPath', 'output_path']) {
      const value = inputValue[key];
      if (typeof value === 'string' && value.trim()) artifactPaths.add(value.trim());
    }
  }
  const workflowSummary = (() => {
    try {
      return input.run.workflow_summary_json
        ? JSON.stringify(JSON.parse(input.run.workflow_summary_json), null, 2)
        : 'none';
    } catch {
      return input.run.workflow_summary_json || 'none';
    }
  })();

  return [
    '<run_recovery>',
    `Resume interrupted run ${input.run.id} (attempt ${input.run.attempt_number}).`,
    `Original request preview: ${input.run.prompt_preview}`,
    '',
    'Completed tools:',
    ...(completedTools.length
      ? completedTools.map(
          (step) =>
            `- ${step.title || step.toolName || step.id}${step.toolOutput ? `: ${step.toolOutput.slice(0, 300)}` : ''}`
        )
      : ['- none recorded']),
    '',
    'Existing artifacts:',
    ...(artifactPaths.size
      ? [...artifactPaths].map((filePath) => `- ${filePath}`)
      : ['- none recorded']),
    '',
    'Pending gates:',
    ...(pendingTools.length
      ? pendingTools.map((step) => `- ${step.title || step.toolName || step.id} [${step.status}]`)
      : ['- none recorded']),
    `- workflow phase: ${input.run.workflow_phase || 'unknown'}`,
    `- workflow summary: ${workflowSummary}`,
    '',
    `Prior failure: ${input.run.error_category || 'interrupted'} - ${input.run.error_message || 'application stopped before completion'}`,
    '',
    'Before taking action, re-check the filesystem and validate which artifacts actually exist.',
    'Do not blindly repeat completed tools. Continue from verified state, repair only what is incomplete, and re-run required validation.',
    '</run_recovery>',
  ].join('\n');
}
