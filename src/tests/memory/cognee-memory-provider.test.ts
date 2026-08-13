import Database from 'better-sqlite3';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryAssetStore } from '../../main/memory/memory-asset-store';
import {
  MemoryGraphGateway,
  type MemoryGraphProvider,
} from '../../main/memory/providers/memory-graph-provider';
import { CogneeMemoryProvider } from '../../main/memory/providers/cognee-memory-provider';

describe('CogneeMemoryProvider', () => {
  let database: Database.Database | null = null;
  afterEach(() => database?.close());

  it('stays disabled without making network requests', async () => {
    const fetchImpl = vi.fn();
    const provider = new CogneeMemoryProvider({
      enabled: false,
      baseUrl: 'http://localhost:8000',
      fetchImpl,
    });

    await expect(provider.health()).resolves.toEqual({
      available: false,
      provider: 'cognee',
      reason: 'disabled',
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('uses current Cognee v1 health, remember, search, and configurable delete endpoints', async () => {
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/health')) return new Response('{}', { status: 200 });
      if (url.endsWith('/api/v1/remember')) {
        expect(init?.body).toBeInstanceOf(FormData);
        return new Response('{"id":"remote-1"}', { status: 200 });
      }
      if (url.endsWith('/api/v1/search')) {
        return new Response(
          JSON.stringify([
            {
              search_result: { text: 'Offline delivery evidence', score: 0.91 },
              dataset_name: 'memory-center',
            },
          ]),
          { status: 200 }
        );
      }
      if (url.includes('/api/v1/memory-assets/')) return new Response('{}', { status: 200 });
      return new Response('{}', { status: 404 });
    });
    const provider = new CogneeMemoryProvider({
      enabled: true,
      baseUrl: 'http://localhost:8000/',
      apiKey: 'secret-key',
      datasetName: 'memory-center',
      deletePath: (id) => `/api/v1/memory-assets/${encodeURIComponent(id)}`,
      fetchImpl: fetchImpl as typeof fetch,
    });

    expect(await provider.health()).toMatchObject({ available: true, provider: 'cognee' });
    await provider.upsert({
      id: 'asset-1',
      title: 'Delivery',
      content: 'Offline delivery evidence',
      metadata: { level: 'L2' },
    });
    await expect(provider.query({ query: 'delivery', limit: 5 })).resolves.toEqual([
      expect.objectContaining({ text: 'Offline delivery evidence', score: 0.91 }),
    ]);
    await provider.delete('asset-1');

    expect(fetchImpl).toHaveBeenCalledTimes(4);
    for (const [, init] of fetchImpl.mock.calls) {
      expect((init?.headers as Record<string, string>)['x-api-key']).toBe('secret-key');
    }
  });

  it('falls back to local SQLite search when the optional provider is unhealthy', async () => {
    database = new Database(':memory:');
    const assets = new MemoryAssetStore(database);
    assets.create({
      type: 'scenario',
      level: 'L2',
      title: 'Offline customer delivery',
      content: 'The customer package must run offline.',
    });
    const provider: MemoryGraphProvider = {
      name: 'broken-provider',
      health: vi.fn().mockResolvedValue({
        available: false,
        provider: 'broken-provider',
        reason: 'unreachable',
      }),
      upsert: vi.fn(),
      query: vi.fn(),
      delete: vi.fn(),
    };
    const gateway = new MemoryGraphGateway(assets, provider);

    const result = await gateway.query({ query: 'offline', limit: 5 });
    expect(result).toEqual([
      expect.objectContaining({
        provider: 'sqlite',
        assetId: expect.any(String),
        text: 'The customer package must run offline.',
      }),
    ]);
    expect(provider.query).not.toHaveBeenCalled();
  });

  it('rechecks external graph hits against the authoritative local ACL', async () => {
    database = new Database(':memory:');
    const assets = new MemoryAssetStore(database);
    const privateAsset = assets.create({
      id: 'private-asset',
      type: 'persona',
      level: 'L3',
      scope: 'private',
      ownerId: 'owner',
      title: 'Private preference',
      content: 'Never expose this preference to outsiders.',
    });
    const provider: MemoryGraphProvider = {
      name: 'external-graph',
      health: vi.fn().mockResolvedValue({ available: true, provider: 'external-graph' }),
      upsert: vi.fn(),
      query: vi.fn().mockResolvedValue([
        {
          provider: 'external-graph',
          assetId: privateAsset.id,
          text: privateAsset.content,
          score: 0.99,
          metadata: {},
        },
        {
          provider: 'external-graph',
          assetId: null,
          text: 'Untraceable external result',
          score: 0.9,
          metadata: {},
        },
      ]),
      delete: vi.fn(),
    };
    const gateway = new MemoryGraphGateway(assets, provider);

    await expect(gateway.query({ query: 'preference' }, () => false)).resolves.toEqual([]);
    await expect(gateway.query({ query: 'preference' }, () => true)).resolves.toEqual([
      expect.objectContaining({ provider: 'external-graph', assetId: privateAsset.id }),
    ]);
  });
});
