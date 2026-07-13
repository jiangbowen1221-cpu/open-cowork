import { describe, expect, it } from 'vitest';
import { AgentRunStore, ensureAgentRunSchema } from '../src/main/run/run-store';

type Row = Record<string, unknown>;

function createFakeDatabase() {
  const runs = new Map<string, Row>();
  const snapshots: Row[] = [];
  const executed: string[] = [];
  return {
    executed,
    exec(sql: string) {
      executed.push(sql);
    },
    prepare(sql: string) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      return {
        run(...args: unknown[]) {
          if (normalized.startsWith('INSERT INTO agent_runs')) {
            const names = [
              'id',
              'session_id',
              'user_message_id',
              'status',
              'phase',
              'model',
              'prompt_preview',
              'error_category',
              'error_message',
              'retryable',
              'started_at',
              'updated_at',
              'ended_at',
              'task_kind',
              'workflow_phase',
              'workflow_attempt',
              'workflow_summary_json',
              'parent_run_id',
              'attempt_number',
              'checkpoint_reason',
            ];
            runs.set(
              String(args[0]),
              Object.fromEntries(names.map((name, index) => [name, args[index]]))
            );
          } else if (normalized.startsWith("UPDATE agent_runs SET status = 'interrupted'")) {
            const [updatedAt, endedAt, id] = args;
            Object.assign(runs.get(String(id)) || {}, {
              status: 'interrupted',
              phase: 'interrupted',
              error_message: 'Application stopped before the run completed',
              retryable: 1,
              checkpoint_reason: 'startup_recovery',
              updated_at: updatedAt,
              ended_at: endedAt,
            });
          } else if (normalized.startsWith('INSERT INTO run_snapshots')) {
            const [id, run_id, session_id, status, snapshot_json, created_at] = args;
            snapshots.push({ id, run_id, session_id, status, snapshot_json, created_at });
          }
        },
        get(...args: unknown[]) {
          if (normalized === 'SELECT * FROM agent_runs WHERE id = ?') {
            return runs.get(String(args[0]));
          }
          if (normalized.startsWith('SELECT * FROM run_snapshots WHERE run_id = ?')) {
            return snapshots.filter((snapshot) => snapshot.run_id === args[0]).at(-1);
          }
        },
        all() {
          if (normalized.startsWith('SELECT * FROM agent_runs WHERE status IN')) {
            return [...runs.values()].filter((run) =>
              ['queued', 'running', 'awaiting_permission', 'cancelling'].includes(
                String(run.status)
              )
            );
          }
          return [];
        },
      };
    },
  } as never;
}

describe('durable run recovery', () => {
  function createStore(): AgentRunStore {
    const raw = createFakeDatabase();
    ensureAgentRunSchema(raw);
    return new AgentRunStore(raw);
  }

  it('marks abandoned active runs interrupted during startup recovery', () => {
    const store = createStore();
    const active = store.start({ sessionId: 'session-1', prompt: 'long task' });

    const recovered = store.recoverInterruptedRuns();

    expect(recovered.map((run) => run.id)).toContain(active.id);
    expect(store.get(active.id)).toMatchObject({
      status: 'interrupted',
      phase: 'interrupted',
      checkpoint_reason: 'startup_recovery',
      retryable: 1,
    });
  });

  it('creates linked attempts and retrieves the latest snapshot by run', () => {
    const store = createStore();
    const parent = store.start({ sessionId: 'session-1', prompt: 'make a report' });
    store.saveSnapshot({
      runId: parent.id,
      sessionId: parent.session_id,
      status: parent.status,
      snapshot: { marker: 'first' },
    });
    store.saveSnapshot({
      runId: parent.id,
      sessionId: parent.session_id,
      status: parent.status,
      snapshot: { marker: 'latest' },
    });

    const attempt = store.startLinkedAttempt(parent.id, {
      sessionId: parent.session_id,
      prompt: 'resume safely',
      taskKind: 'code',
    });

    expect(attempt).toMatchObject({ parent_run_id: parent.id, attempt_number: 2 });
    expect(store.getLatestSnapshotByRun(parent.id)?.snapshot).toEqual({ marker: 'latest' });
  });

  it('adds recovery columns to an existing agent_runs table', () => {
    const database = createFakeDatabase() as unknown as { executed: string[] };

    ensureAgentRunSchema(database as never);
    const schemaSql = database.executed.join('\n');

    expect(schemaSql).toContain('ADD COLUMN parent_run_id');
    expect(schemaSql).toContain('ADD COLUMN attempt_number');
    expect(schemaSql).toContain('ADD COLUMN checkpoint_reason');
  });
});
