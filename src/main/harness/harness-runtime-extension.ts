import type { AppConfig } from '../config/config-store';
import type { TaskKind } from '../../renderer/types';
import type {
  AgentRuntimeExtension,
  RuntimeEngineHint,
} from '../extensions/agent-runtime-extension';

export class HarnessRuntimeExtension implements AgentRuntimeExtension {
  readonly name = 'deepseek-harness-routing';

  constructor(private readonly getConfig: () => AppConfig) {}

  get engineHints(): RuntimeEngineHint[] {
    const runtime = this.getConfig().harnessRuntime;
    if (!runtime.enabled) {
      return [];
    }
    const taskKinds: readonly TaskKind[] =
      runtime.routing === 'all' ? ['general', 'code', 'cad'] : ['code'];
    return taskKinds.map((taskKind) => ({
      taskKind,
      preferredEngine: 'harness' as const,
      enabled: true,
    }));
  }
}
