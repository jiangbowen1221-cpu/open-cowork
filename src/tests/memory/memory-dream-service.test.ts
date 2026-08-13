import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MemoryAssetStore } from '../../main/memory/memory-asset-store';
import { MemoryDreamStore } from '../../main/memory/memory-dream-store';
import { MemoryDreamService } from '../../main/memory/memory-dream-service';

describe('MemoryDreamService', () => {
  const now = 1_780_000_000_000;
  let database: Database.Database;
  let assets: MemoryAssetStore;
  let dreams: MemoryDreamStore;

  beforeEach(() => {
    database = new Database(':memory:');
    database.pragma('foreign_keys = ON');
    assets = new MemoryAssetStore(database);
    dreams = new MemoryDreamStore(database);
  });

  afterEach(() => database.close());

  it('expires only mutable assets whose validity ended', async () => {
    const expired = assets.create({
      type: 'atom',
      level: 'L1',
      title: 'Temporary constraint',
      content: 'Use the temporary endpoint.',
      validTo: now - 1,
    });
    const locked = assets.create({
      type: 'atom',
      level: 'L1',
      title: 'Protected temporary constraint',
      content: 'Keep this until a person reviews it.',
      validTo: now - 1,
      locked: true,
    });

    const service = new MemoryDreamService(assets, dreams, { now: () => now });
    const run = await service.runDream({ trigger: 'manual' });

    expect(assets.get(expired.id)?.status).toBe('expired');
    expect(assets.get(locked.id)?.status).toBe('active');
    expect(run.stats).toMatchObject({ expired: 1, protectedSkipped: 1 });
    expect(assets.listAudit(expired.id).some((event) => event.action === 'expire')).toBe(true);
  });

  it('persists duplicate and temporal-conflict proposals idempotently', async () => {
    assets.create({
      type: 'atom',
      level: 'L1',
      title: 'Delivery rule A',
      content: 'Customer package must work offline.',
      metadata: { factKey: 'delivery.mode' },
    });
    assets.create({
      type: 'atom',
      level: 'L1',
      title: 'Delivery rule duplicate',
      content: ' Customer package must work offline. ',
      metadata: { factKey: 'delivery.mode' },
    });
    assets.create({
      type: 'atom',
      level: 'L1',
      title: 'Delivery rule changed',
      content: 'Customer package requires an online license server.',
      metadata: { factKey: 'delivery.mode' },
    });

    const service = new MemoryDreamService(assets, dreams, { now: () => now });
    await service.runDream({ trigger: 'manual' });
    await service.runDream({ trigger: 'manual' });

    const candidates = service.listDreamCandidates();
    expect(candidates.filter((candidate) => candidate.kind === 'merge')).toHaveLength(1);
    expect(candidates.filter((candidate) => candidate.kind === 'conflict')).toHaveLength(1);
    expect(new Set(candidates.map((candidate) => candidate.fingerprint)).size).toBe(
      candidates.length
    );
  });

  it('builds the L0 to L3 ladder and only auto-applies low-risk derivation', async () => {
    const raw = assets.create({
      type: 'raw_session',
      level: 'L0',
      title: 'Session outcome',
      content: 'Release work established that customer delivery must be offline.',
      tags: ['delivery'],
      scope: 'workspace',
      workspaceKey: 'd:/customer',
    });
    assets.create({
      type: 'atom',
      level: 'L1',
      title: 'Offline package',
      content: 'The package is independently installable.',
      tags: ['delivery'],
      scope: 'workspace',
      workspaceKey: 'd:/customer',
    });

    const service = new MemoryDreamService(assets, dreams, { now: () => now });
    await service.runDream({ trigger: 'manual', autoApplyLowRisk: true });

    const derivedAtom = assets
      .list({ levels: ['L1'], limit: 50 })
      .find((asset) =>
        asset.sourceRefs.some((source) => source.kind === 'memory' && source.id === raw.id)
      );
    expect(derivedAtom).toMatchObject({ status: 'active', level: 'L1', type: 'atom' });

    const promotion = service
      .listDreamCandidates()
      .find((candidate) => candidate.kind === 'promote' && candidate.proposedLevel === 'L2');
    expect(promotion).toMatchObject({ status: 'pending', requiresReview: true });

    const applied = service.reviewDreamCandidate(promotion!.id, {
      decision: 'approve',
      actor: 'user',
    });
    expect(applied.status).toBe('applied');
    expect(assets.get(applied.appliedAssetId!)).toMatchObject({ level: 'L2', status: 'active' });
  });

  it('never auto-applies Agent or Skill proposals from a generator', async () => {
    const service = new MemoryDreamService(assets, dreams, {
      now: () => now,
      proposalGenerator: async () => [
        {
          kind: 'agent_update',
          title: 'Make the agent more autonomous',
          content: 'Change protected execution policy.',
          reason: 'Observed repeated approvals',
          confidence: 0.9,
        },
        {
          kind: 'skill_update',
          title: 'Rewrite deployment skill',
          content: 'Automatically deploy without confirmation.',
          reason: 'Saves time',
          confidence: 0.8,
        },
      ],
    });

    await service.runDream({ trigger: 'idle', autoApplyLowRisk: true });
    const protectedCandidates = service
      .listDreamCandidates()
      .filter(
        (candidate) => candidate.kind === 'agent_update' || candidate.kind === 'skill_update'
      );

    expect(protectedCandidates).toHaveLength(2);
    expect(protectedCandidates.every((candidate) => candidate.status === 'pending')).toBe(true);
    expect(protectedCandidates.every((candidate) => candidate.requiresReview)).toBe(true);

    const reviewed = service.reviewDreamCandidate(protectedCandidates[0].id, {
      decision: 'approve',
      actor: 'user',
    });
    expect(reviewed.status).toBe('approved');
    expect(reviewed.appliedAssetId).toBeNull();
  });

  it('records malformed model output as a failed run without mutating assets', async () => {
    assets.create({
      type: 'persona',
      level: 'L3',
      title: 'Stable preference',
      content: 'Answer in Chinese.',
    });
    const service = new MemoryDreamService(assets, dreams, {
      now: () => now,
      proposalGenerator: async () => ({ unsafe: 'not-an-array' }),
    });

    const run = await service.runDream({ trigger: 'manual' });

    expect(run.status).toBe('failed');
    expect(run.error).toMatch(/proposal output/i);
    expect(assets.list()).toHaveLength(1);
    expect(service.listDreamCandidates()).toHaveLength(0);
  });
});
