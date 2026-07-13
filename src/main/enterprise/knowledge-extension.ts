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
        '回答项目事实前先使用 enterprise_knowledge_search。复杂问题要拆成 2 到 4 个独立检索问题，例如总体要求、指标约束、操作规则和缺失项；逐条引用返回的文档名、版本、来源、chunk id 和行号。检索不到就明确说明，不得编造引用。',
      customTools: [
        {
          name: 'enterprise_knowledge_search',
          label: '企业知识库检索',
          description:
            '检索有权限的企业知识。复杂任务可同时提交 2 到 4 个子问题，工具会聚合、去重并限制单文档结果数量，返回可追溯证据。',
          parameters: Type.Object({
            query: Type.Optional(Type.String({ minLength: 1 })),
            queries: Type.Optional(
              Type.Array(Type.String({ minLength: 1 }), { minItems: 1, maxItems: 4 })
            ),
            knowledgeBaseIds: Type.Optional(Type.Array(Type.String())),
            limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 20 })),
          }),
          execute: async (_toolCallId, params) => {
            const input = params as {
              query?: string;
              queries?: string[];
              knowledgeBaseIds?: string[];
              limit?: number;
            };
            const queries = [...(input.queries || []), ...(input.query ? [input.query] : [])]
              .map((query) => query.trim())
              .filter(Boolean);
            if (queries.length === 0) {
              return {
                content: [{ type: 'text' as const, text: '至少需要一个非空检索问题。' }],
                details: undefined as unknown,
              };
            }
            const results = this.knowledgeService.searchMany({
              queries,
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
                      ? JSON.stringify({ queries, resultCount: results.length, results }, null, 2)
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
