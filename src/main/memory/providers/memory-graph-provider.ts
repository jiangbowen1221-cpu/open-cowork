import type { MemoryAsset } from '../../../shared/memory-contracts';
import type { MemoryAssetStore } from '../memory-asset-store';

export interface MemoryGraphHealth {
  available: boolean;
  provider: string;
  reason?: string;
  latencyMs?: number;
}

export interface MemoryGraphRecord {
  id: string;
  title: string;
  content: string;
  metadata?: Record<string, unknown>;
}

export interface MemoryGraphQuery {
  query: string;
  limit?: number;
  datasetIds?: string[];
}

export interface MemoryGraphHit {
  provider: string;
  assetId?: string | null;
  text: string;
  score: number;
  metadata: Record<string, unknown>;
}

export interface MemoryGraphProvider {
  name: string;
  health(): Promise<MemoryGraphHealth>;
  upsert(record: MemoryGraphRecord): Promise<void>;
  query(input: MemoryGraphQuery): Promise<MemoryGraphHit[]>;
  delete(id: string): Promise<void>;
}

export class MemoryGraphGateway {
  constructor(
    private readonly localAssets: MemoryAssetStore,
    private readonly provider: MemoryGraphProvider | null = null
  ) {}

  async health(): Promise<MemoryGraphHealth> {
    if (!this.provider) return { available: true, provider: 'sqlite' };
    try {
      return await this.provider.health();
    } catch (error) {
      return {
        available: false,
        provider: this.provider.name,
        reason: error instanceof Error ? error.message : String(error),
      };
    }
  }

  async upsert(asset: MemoryAsset): Promise<boolean> {
    if (!this.provider) return false;
    try {
      const health = await this.provider.health();
      if (!health.available) return false;
      await this.provider.upsert({
        id: asset.id,
        title: asset.title,
        content: asset.content,
        metadata: {
          type: asset.type,
          level: asset.level,
          scope: asset.scope,
          workspaceKey: asset.workspaceKey,
          agentId: asset.agentId,
          version: asset.currentVersion,
          tags: asset.tags,
          ...asset.metadata,
        },
      });
      return true;
    } catch {
      return false;
    }
  }

  async delete(id: string): Promise<boolean> {
    if (!this.provider) return false;
    try {
      const health = await this.provider.health();
      if (!health.available) return false;
      await this.provider.delete(id);
      return true;
    } catch {
      return false;
    }
  }

  async query(
    input: MemoryGraphQuery,
    canRead: (asset: MemoryAsset) => boolean = () => true
  ): Promise<MemoryGraphHit[]> {
    if (this.provider) {
      try {
        const health = await this.provider.health();
        if (health.available) {
          const external = (await this.provider.query(input)).filter((hit) => {
            if (!hit.assetId) return false;
            const asset = this.localAssets.get(hit.assetId);
            return Boolean(asset && asset.status === 'active' && canRead(asset));
          });
          if (external.length) return external.slice(0, Math.max(1, input.limit || 10));
        }
      } catch {
        // The local query below remains authoritative when an optional provider fails.
      }
    }
    const query = input.query.trim();
    if (!query) return [];
    return this.localAssets
      .list({ search: query, statuses: ['active'], limit: input.limit || 10 })
      .filter(canRead)
      .map((asset) => ({
        provider: 'sqlite',
        assetId: asset.id,
        text: asset.content,
        score: 1,
        metadata: {
          title: asset.title,
          type: asset.type,
          level: asset.level,
          scope: asset.scope,
          version: asset.currentVersion,
        },
      }));
  }
}
