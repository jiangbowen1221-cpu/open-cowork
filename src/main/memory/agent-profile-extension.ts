import type {
  AgentRuntimeExtension,
  BeforeSessionRunContext,
} from '../extensions/agent-runtime-extension';

interface AgentProfileRuntimeService {
  buildRuntimeAgentMd(input: { workspaceKey?: string | null; agentId?: string | null }): string;
}

export class AgentProfileExtension implements AgentRuntimeExtension {
  readonly name = 'agent-profile';

  constructor(private readonly profiles: AgentProfileRuntimeService) {}

  async beforeSessionRun(context: BeforeSessionRunContext) {
    const agentMd = this.profiles.buildRuntimeAgentMd({
      workspaceKey: context.session.cwd || null,
      agentId: null,
    });
    if (!agentMd.trim()) return undefined;
    return { systemPromptSections: [agentMd] };
  }
}
