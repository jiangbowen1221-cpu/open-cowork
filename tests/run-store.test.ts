import { describe, expect, it } from 'vitest';

import { AgentRunStore, ensureAgentRunSchema } from '../src/main/run/run-store';

describe('AgentRunStore', () => {
  function createStore() {
    const raw = createFakeDatabase();
    ensureAgentRunSchema(raw);
    return new AgentRunStore(raw);
  }

  it('persists a run lifecycle and exposes the latest active run', () => {
    const store = createStore();

    const run = store.start({
      sessionId: 's1',
      userMessageId: 'u1',
      prompt: 'generate a long CAD report',
      model: 'kimi-k2.5',
    });

    expect(run.status).toBe('running');
    expect(store.getActiveBySession('s1')?.id).toBe(run.id);

    store.update(run.id, { phase: 'tool_execution' });
    expect(store.get(run.id)?.phase).toBe('tool_execution');

    store.complete(run.id);
    expect(store.get(run.id)?.status).toBe('completed');
    expect(store.getActiveBySession('s1')).toBeUndefined();
  });

  it('stores failure classification and snapshot for later recovery', () => {
    const store = createStore();
    const run = store.start({ sessionId: 's1', prompt: 'search current news' });

    store.fail(run.id, {
      category: 'network',
      message: 'fetch failed',
      retryable: true,
    });
    store.saveSnapshot({
      runId: run.id,
      sessionId: 's1',
      status: 'failed',
      snapshot: {
        sessionId: 's1',
        runId: run.id,
        messages: [{ id: 'm1', role: 'user', text: 'hello' }],
        traceSteps: [{ id: 't1', status: 'error' }],
      },
    });

    const failed = store.get(run.id);
    expect(failed?.status).toBe('failed');
    expect(failed?.error_category).toBe('network');
    expect(failed?.error_message).toBe('fetch failed');

    const snapshot = store.getLatestSnapshot('s1');
    expect(snapshot?.runId).toBe(run.id);
    expect(snapshot?.status).toBe('failed');
    expect(snapshot?.snapshot).toMatchObject({
      sessionId: 's1',
      runId: run.id,
    });
  });

  it('persists task workflow metadata on a run', () => {
    const store = createStore();
    const run = store.start({
      sessionId: 's1',
      prompt: '画一个 CAD 安装板',
      taskKind: 'cad',
    });

    expect(store.get(run.id)).toMatchObject({
      task_kind: 'cad',
      workflow_phase: 'plan',
      workflow_attempt: 0,
    });

    store.updateWorkflow(run.id, {
      workflowPhase: 'verify',
      workflowAttempt: 1,
      workflowSummary: {
        generatedFiles: ['plate.step'],
        previewFiles: ['plate.png'],
        missing: [],
      },
    });

    expect(store.get(run.id)).toMatchObject({
      task_kind: 'cad',
      workflow_phase: 'verify',
      workflow_attempt: 1,
    });
    expect(JSON.parse(String(store.get(run.id)?.workflow_summary_json))).toMatchObject({
      generatedFiles: ['plate.step'],
      previewFiles: ['plate.png'],
      missing: [],
    });
  });
});

type RunRow = Record<string, unknown>;
type SnapshotRow = Record<string, unknown>;

function createFakeDatabase() {
  const runs = new Map<string, RunRow>();
  const snapshots: SnapshotRow[] = [];

  return {
    exec: () => undefined,
    prepare(sql: string) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      return {
        run(...args: unknown[]) {
          if (normalized.startsWith('INSERT INTO agent_runs')) {
            const [
              id,
              session_id,
              user_message_id,
              status,
              phase,
              model,
              prompt_preview,
              error_category,
              error_message,
              retryable,
              started_at,
              updated_at,
              ended_at,
              task_kind,
              workflow_phase,
              workflow_attempt,
              workflow_summary_json,
            ] = args;
            runs.set(String(id), {
              id,
              session_id,
              user_message_id,
              status,
              phase,
              model,
              prompt_preview,
              error_category,
              error_message,
              retryable,
              started_at,
              updated_at,
              ended_at,
              task_kind,
              workflow_phase,
              workflow_attempt,
              workflow_summary_json,
            });
            return;
          }

          if (normalized.startsWith('UPDATE agent_runs SET status = ?, phase = ?')) {
            const [status, phase, model, updated_at, id] = args;
            Object.assign(runs.get(String(id)) ?? {}, { status, phase, model, updated_at });
            return;
          }

          if (normalized.startsWith("UPDATE agent_runs SET status = 'completed'")) {
            const [updated_at, ended_at, id] = args;
            Object.assign(runs.get(String(id)) ?? {}, {
              status: 'completed',
              phase: 'completed',
              updated_at,
              ended_at,
            });
            return;
          }

          if (normalized.startsWith("UPDATE agent_runs SET status = 'failed'")) {
            const [error_category, error_message, retryable, updated_at, ended_at, id] = args;
            Object.assign(runs.get(String(id)) ?? {}, {
              status: 'failed',
              phase: 'failed',
              error_category,
              error_message,
              retryable,
              updated_at,
              ended_at,
            });
            return;
          }

          if (normalized.startsWith("UPDATE agent_runs SET status = 'cancelled'")) {
            const [error_message, updated_at, ended_at, id] = args;
            Object.assign(runs.get(String(id)) ?? {}, {
              status: 'cancelled',
              phase: 'cancelled',
              error_category: 'cancelled',
              error_message,
              retryable: 0,
              updated_at,
              ended_at,
            });
            return;
          }

          if (normalized.startsWith('UPDATE agent_runs SET task_kind = ?')) {
            const [
              task_kind,
              workflow_phase,
              workflow_attempt,
              workflow_summary_json,
              updated_at,
              id,
            ] = args;
            Object.assign(runs.get(String(id)) ?? {}, {
              task_kind,
              workflow_phase,
              workflow_attempt,
              workflow_summary_json,
              updated_at,
            });
            return;
          }

          if (normalized.startsWith('INSERT INTO run_snapshots')) {
            const [id, run_id, session_id, status, snapshot_json, created_at] = args;
            snapshots.push({ id, run_id, session_id, status, snapshot_json, created_at });
          }
        },
        get(...args: unknown[]) {
          if (normalized === 'SELECT * FROM agent_runs WHERE id = ?') {
            return runs.get(String(args[0]));
          }

          if (normalized.startsWith('SELECT * FROM agent_runs WHERE session_id = ?')) {
            const sessionId = String(args[0]);
            return [...runs.values()]
              .filter(
                (row) =>
                  row.session_id === sessionId &&
                  ['queued', 'running', 'awaiting_permission', 'cancelling'].includes(
                    String(row.status)
                  )
              )
              .sort((a, b) => Number(b.updated_at) - Number(a.updated_at))[0];
          }

          if (normalized.startsWith('SELECT * FROM run_snapshots WHERE session_id = ?')) {
            const sessionId = String(args[0]);
            return snapshots
              .filter((row) => row.session_id === sessionId)
              .sort((a, b) => Number(b.created_at) - Number(a.created_at))[0];
          }
        },
      };
    },
  } as never;
}
