import { Type } from '@sinclair/typebox';
import type {
  AgentRuntimeExtension,
  BeforeSessionRunResult,
} from '../extensions/agent-runtime-extension';
import type { KnowledgeService } from './knowledge-service';

export class KnowledgeExtension implements AgentRuntimeExtension {
  readonly name = 'enterprise-knowledge';

  constructor(private readonly knowledgeService: KnowledgeService) {}

  async beforeSessionRun(): Promise<BeforeSessionRunResult> {
    return {
      promptPrefix:
        'When answering from enterprise knowledge, use enterprise_knowledge_search first and cite the returned document name, version, source, chunk id, and line range. Never invent a citation.',
      customTools: [
        {
          name: 'enterprise_knowledge_search',
          label: '企业知识库检索',
          description:
            'Search authorized enterprise knowledge with vector and lexical retrieval. Results include exact provenance.',
          parameters: Type.Object({
            query: Type.String({ minLength: 1 }),
            knowledgeBaseIds: Type.Optional(Type.Array(Type.String())),
            limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 20 })),
          }),
          execute: async (_toolCallId, params) => {
            const input = params as { query: string; knowledgeBaseIds?: string[]; limit?: number };
            const results = this.knowledgeService.search({
              query: input.query,
              knowledgeBaseIds: input.knowledgeBaseIds,
              role: 'member',
              limit: input.limit,
            });
            return {
              content: [
                {
                  type: 'text' as const,
                  text:
                    results.length > 0
                      ? JSON.stringify(results, null, 2)
                      : 'No authorized enterprise knowledge matched the query.',
                },
              ],
              details: undefined as unknown,
            };
          },
        },
      ],
    };
  }
}

