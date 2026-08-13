import type { MemoryAsset } from '../../shared/memory-contracts';
import { logWarn } from '../utils/logger';
import type { MemoryLLMClientLike } from './memory-llm-client';
import type { MemoryDreamProposalGenerator } from './memory-dream-service';

function stringMetadata(asset: MemoryAsset, key: string): string | null {
  const value = asset.metadata[key];
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function selectSignals(assets: MemoryAsset[]): MemoryAsset[] {
  const safe = assets.filter(
    (asset) =>
      asset.status === 'active' &&
      !asset.locked &&
      asset.sensitivity !== 'confidential' &&
      asset.sensitivity !== 'restricted'
  );
  const personas = safe.filter((asset) => asset.type === 'persona' && asset.level === 'L3');
  const failureGroups = new Map<string, MemoryAsset[]>();
  for (const asset of safe) {
    const skillId = stringMetadata(asset, 'skillId');
    const outcome = stringMetadata(asset, 'outcome');
    if (!skillId || !['failure', 'partial'].includes(outcome || '')) continue;
    failureGroups.set(skillId, [...(failureGroups.get(skillId) || []), asset]);
  }
  const repeatedFailures = [...failureGroups.values()].filter((group) => group.length >= 2).flat();
  return [...personas, ...repeatedFailures]
    .sort((left, right) => right.updatedAt - left.updatedAt)
    .slice(0, 30);
}

function parseJsonArray(text: string): unknown[] | null {
  const trimmed = text.trim();
  const withoutFence = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  try {
    const value = JSON.parse(withoutFence);
    return Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

export function createMemoryDreamProposalGenerator(
  llmClient: MemoryLLMClientLike
): MemoryDreamProposalGenerator {
  return async ({ assets, workspaceKey, now }) => {
    const signals = selectSignals(assets);
    if (!signals.length) return [];

    const payload = signals.map((asset) => ({
      id: asset.id,
      type: asset.type,
      level: asset.level,
      title: asset.title.slice(0, 300),
      content: asset.content.slice(0, 2_000),
      confidence: asset.confidence,
      workspaceKey: asset.workspaceKey,
      agentId: asset.agentId,
      skillId: stringMetadata(asset, 'skillId'),
      outcome: stringMetadata(asset, 'outcome'),
      updatedAt: asset.updatedAt,
    }));

    try {
      const response = await llmClient.complete({
        systemPrompt: [
          'You are the guarded Auto Dream proposal generator.',
          'Return only a JSON array. Generate only agent_update or skill_update candidates.',
          'Agent updates may change only the adaptive profile; never modify protected constitutions or protected tool policy.',
          'Skill updates are reviewable improvement briefs or complete SKILL.md drafts; never promote or execute them.',
          'Every proposal must include kind, title, content, reason, confidence, sourceAssetIds, and metadata.',
          'For skill_update, metadata.skillId is mandatory. Reuse only source IDs present in the input.',
          'Do not repeat secrets or invent observations. An empty array is valid.',
        ].join('\n'),
        userPrompt: JSON.stringify({ workspaceKey, now, signals: payload }),
        temperature: 0,
        maxTokens: 6_000,
      });
      const parsed = parseJsonArray(response.text);
      if (!parsed) {
        logWarn('[AutoDream] Ignored invalid guarded proposal response');
        return [];
      }
      return parsed;
    } catch (error) {
      logWarn(
        '[AutoDream] Guarded proposal generation failed; deterministic memory maintenance continues:',
        error
      );
      return [];
    }
  };
}
