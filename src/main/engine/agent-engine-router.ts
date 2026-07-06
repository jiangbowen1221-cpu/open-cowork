import type { TaskKind } from '../../renderer/types';
import type { RuntimeEngineHint } from '../extensions/agent-runtime-extension';
import type { AgentEngineName } from './agent-engine';

export interface ChooseAgentEngineInput {
  taskKind: TaskKind;
  engineHints?: RuntimeEngineHint[];
}

export function chooseAgentEngine(input: ChooseAgentEngineInput): AgentEngineName {
  const hint = input.engineHints?.find(
    (candidate) => candidate.enabled && candidate.taskKind === input.taskKind
  );
  return hint?.preferredEngine || 'pi';
}
