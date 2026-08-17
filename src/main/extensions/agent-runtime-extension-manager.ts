import type {
  AgentRuntimeCustomTool,
  AgentRuntimeExtension,
  AfterSessionRunContext,
  BeforeSessionRunContext,
  BeforeSessionRunResult,
  RuntimeEngineHint,
  RuntimeProviderPatch,
  SessionDeletedContext,
} from './agent-runtime-extension';
import type { MemoryCitation } from '../../renderer/types';
import { logError, logWarn } from '../utils/logger';

function mergeCustomTools(tools: AgentRuntimeCustomTool[]): AgentRuntimeCustomTool[] {
  const merged = new Map<string, AgentRuntimeCustomTool>();
  for (const tool of tools) {
    if (!tool?.name) {
      continue;
    }
    if (merged.has(tool.name)) {
      logWarn(`[AgentRuntimeExtensionManager] Duplicate custom tool overridden: ${tool.name}`);
    }
    merged.set(tool.name, tool);
  }
  return Array.from(merged.values());
}

export class AgentRuntimeExtensionManager {
  private readonly extensions: AgentRuntimeExtension[];

  constructor(extensions: AgentRuntimeExtension[] = []) {
    this.extensions = [...extensions];
  }

  register(extension: AgentRuntimeExtension): void {
    this.extensions.push(extension);
  }

  getEngineHints(): RuntimeEngineHint[] {
    return this.extensions.flatMap((extension) => extension.engineHints || []);
  }

  async beforeSessionRun(
    context: BeforeSessionRunContext,
    options?: { only?: readonly string[] }
  ): Promise<BeforeSessionRunResult> {
    const promptPrefixes: string[] = [];
    const memoryCitations: MemoryCitation[] = [];
    const customTools: AgentRuntimeCustomTool[] = [];
    const systemPromptSections: string[] = [];
    const providerPatches: RuntimeProviderPatch[] = [];
    const engineHints: RuntimeEngineHint[] = [];

    for (const extension of this.extensions) {
      if (options?.only && !options.only.includes(extension.name)) {
        continue;
      }
      if (!extension.beforeSessionRun) {
        continue;
      }
      try {
        const result = await extension.beforeSessionRun(context);
        if (!result) {
          continue;
        }
        if (result.promptPrefix?.trim()) {
          promptPrefixes.push(result.promptPrefix.trim());
        }
        if (result.memoryCitations?.length) {
          memoryCitations.push(...result.memoryCitations);
        }
        if (result.customTools?.length) {
          customTools.push(...result.customTools);
        }
        if (result.systemPromptSections?.length) {
          systemPromptSections.push(
            ...result.systemPromptSections.filter((section) => section.trim())
          );
        }
        if (result.providerPatches?.length) {
          providerPatches.push(...result.providerPatches);
        }
        if (result.engineHints?.length) {
          engineHints.push(...result.engineHints);
        }
      } catch (error) {
        logError(
          `[AgentRuntimeExtensionManager] beforeSessionRun failed for ${extension.name}:`,
          error
        );
      }
    }

    return {
      promptPrefix: promptPrefixes.join('\n\n').trim() || undefined,
      memoryCitations,
      customTools: mergeCustomTools(customTools),
      systemPromptSections,
      providerPatches,
      engineHints,
    };
  }

  async afterSessionRun(context: AfterSessionRunContext): Promise<void> {
    await Promise.allSettled(
      this.extensions.map(async (extension) => {
        if (!extension.afterSessionRun) {
          return;
        }
        try {
          await extension.afterSessionRun(context);
        } catch (error) {
          logError(
            `[AgentRuntimeExtensionManager] afterSessionRun failed for ${extension.name}:`,
            error
          );
        }
      })
    );
  }

  async onSessionDeleted(context: SessionDeletedContext): Promise<void> {
    await Promise.allSettled(
      this.extensions.map(async (extension) => {
        if (!extension.onSessionDeleted) {
          return;
        }
        try {
          await extension.onSessionDeleted(context);
        } catch (error) {
          logError(
            `[AgentRuntimeExtensionManager] onSessionDeleted failed for ${extension.name}:`,
            error
          );
        }
      })
    );
  }
}
