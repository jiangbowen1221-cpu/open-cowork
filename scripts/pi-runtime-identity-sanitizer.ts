import { pathToFileURL } from 'node:url';
import type { Plugin } from 'vite';

type PiModelRecord = Record<string, unknown>;
type PiModelRegistry = Record<string, Record<string, PiModelRecord>>;

const PI_AI_MODEL_REGISTRY_SUFFIX = '/@mariozechner/pi-ai/dist/models.generated.js';
const PI_RUNTIME_PACKAGE_SEGMENTS = [
  '/@mariozechner/pi-ai/',
  '/@mariozechner/pi-coding-agent/',
];

function normalizeModuleId(id: string): string {
  return id.split('?', 1)[0].replace(/\\/g, '/');
}

function hasProhibitedModelIdentity(value: unknown): boolean {
  return typeof value === 'string' && /grok|xai|spacexai|source_rev/i.test(value);
}

/**
 * Remove unsupported reference-provider models before the SDK registry is bundled.
 * The remaining model metadata is unchanged so all supported providers keep the
 * SDK's context, cost and routing information.
 */
export function sanitizePiModelRegistry(registry: PiModelRegistry): PiModelRegistry {
  return Object.fromEntries(
    Object.entries(registry).flatMap(([providerId, models]) => {
      if (hasProhibitedModelIdentity(providerId)) return [];

      const sanitizedModels = Object.fromEntries(
        Object.entries(models).filter(([modelId, model]) => {
          if (hasProhibitedModelIdentity(modelId)) return false;
          return !['id', 'name', 'provider', 'baseUrl'].some((field) =>
            hasProhibitedModelIdentity(model[field])
          );
        })
      );

      return [[providerId, sanitizedModels]];
    })
  );
}

/**
 * Neutralize reference-brand wording that exists in unreachable dependency help
 * text and comments. Runtime provider identifiers are deliberately left intact;
 * unsupported model entries themselves are removed by sanitizePiModelRegistry.
 */
export function sanitizePiRuntimeText(code: string): string {
  return code
    .replace(/\bgrok(?=[-_/]|\b)/gi, 'unsupported-model')
    .replace(/\bxAI\b/g, 'unsupported-provider')
    .replace(/\bSpaceXAI\b/g, 'unsupported-provider')
    .replace(/\bSOURCE_REV\b/g, 'reference-revision');
}

export function createPiRuntimeIdentitySanitizer(): Plugin {
  return {
    name: 'aladdin-pi-runtime-identity-sanitizer',
    enforce: 'pre',
    async load(id) {
      const normalizedId = normalizeModuleId(id);
      if (!normalizedId.endsWith(PI_AI_MODEL_REGISTRY_SUFFIX)) return null;

      const loaded = (await import(pathToFileURL(normalizedId).href)) as {
        MODELS: PiModelRegistry;
      };
      const sanitized = sanitizePiModelRegistry(loaded.MODELS);
      return {
        code: `export const MODELS = ${JSON.stringify(sanitized)};`,
        map: null,
      };
    },
    transform(code, id) {
      const normalizedId = normalizeModuleId(id);
      if (!PI_RUNTIME_PACKAGE_SEGMENTS.some((segment) => normalizedId.includes(segment))) {
        return null;
      }

      const sanitized = sanitizePiRuntimeText(code);
      return sanitized === code ? null : { code: sanitized, map: null };
    },
  };
}
