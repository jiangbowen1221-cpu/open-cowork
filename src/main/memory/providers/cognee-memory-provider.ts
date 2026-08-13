import type {
  MemoryGraphHealth,
  MemoryGraphHit,
  MemoryGraphProvider,
  MemoryGraphQuery,
  MemoryGraphRecord,
} from './memory-graph-provider';

export interface CogneeMemoryProviderOptions {
  enabled: boolean;
  baseUrl: string;
  apiKey?: string;
  bearerToken?: string;
  datasetName?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  healthPath?: string;
  rememberPath?: string;
  searchPath?: string;
  deletePath?: (id: string) => string;
}

export class CogneeMemoryProvider implements MemoryGraphProvider {
  readonly name = 'cognee';
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(private readonly options: CogneeMemoryProviderOptions) {
    this.fetchImpl = options.fetchImpl || fetch;
    this.timeoutMs = Math.max(1_000, options.timeoutMs || 20_000);
  }

  async health(): Promise<MemoryGraphHealth> {
    if (!this.options.enabled) {
      return { available: false, provider: this.name, reason: 'disabled' };
    }
    if (!this.options.baseUrl.trim()) {
      return { available: false, provider: this.name, reason: 'base_url_missing' };
    }
    const started = Date.now();
    try {
      await this.request(this.options.healthPath || '/health', { method: 'GET' });
      return {
        available: true,
        provider: this.name,
        latencyMs: Date.now() - started,
      };
    } catch (error) {
      return {
        available: false,
        provider: this.name,
        reason: error instanceof Error ? error.message : String(error),
        latencyMs: Date.now() - started,
      };
    }
  }

  async upsert(record: MemoryGraphRecord): Promise<void> {
    this.assertEnabled();
    const form = new FormData();
    const payload = JSON.stringify({
      id: record.id,
      title: record.title,
      content: record.content,
      metadata: record.metadata || {},
    });
    form.append('data', new Blob([payload], { type: 'application/json' }), `${record.id}.json`);
    form.append('datasetName', this.options.datasetName || 'memory-center');
    form.append('session_id', record.id);
    await this.request(this.options.rememberPath || '/api/v1/remember', {
      method: 'POST',
      body: form,
    });
  }

  async query(input: MemoryGraphQuery): Promise<MemoryGraphHit[]> {
    this.assertEnabled();
    const response = await this.request(this.options.searchPath || '/api/v1/search', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        query: input.query,
        search_type: 'CHUNKS',
        datasets: input.datasetIds?.length
          ? undefined
          : [this.options.datasetName || 'memory-center'],
        dataset_ids: input.datasetIds,
        top_k: Math.max(1, Math.min(100, input.limit || 10)),
        only_context: true,
      }),
    });
    const value = (await response.json()) as unknown;
    if (!Array.isArray(value)) return [];
    return value.map((item, index) => {
      const row = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
      const result = row.search_result;
      const resultRecord =
        result && typeof result === 'object' ? (result as Record<string, unknown>) : null;
      const text =
        (resultRecord && typeof resultRecord.text === 'string' && resultRecord.text) ||
        (typeof result === 'string' ? result : JSON.stringify(result ?? ''));
      let remembered: Record<string, unknown> | null = null;
      try {
        const parsed = JSON.parse(text) as unknown;
        if (parsed && typeof parsed === 'object') remembered = parsed as Record<string, unknown>;
      } catch {
        remembered = null;
      }
      const score =
        resultRecord && typeof resultRecord.score === 'number'
          ? resultRecord.score
          : Math.max(0, 1 - index * 0.05);
      return {
        provider: this.name,
        assetId:
          (remembered && typeof remembered.id === 'string' && remembered.id) ||
          (resultRecord && typeof resultRecord.id === 'string' ? resultRecord.id : null),
        text: remembered && typeof remembered.content === 'string' ? remembered.content : text,
        score,
        metadata: {
          datasetId: row.dataset_id ?? null,
          datasetName: row.dataset_name ?? null,
          raw: resultRecord || result,
          remembered: remembered?.metadata || null,
        },
      };
    });
  }

  async delete(id: string): Promise<void> {
    this.assertEnabled();
    const path = this.options.deletePath?.(id);
    if (!path) throw new Error('Cognee deletePath is not configured');
    await this.request(path, { method: 'DELETE' });
  }

  private assertEnabled(): void {
    if (!this.options.enabled) throw new Error('Cognee provider is disabled');
    if (!this.options.baseUrl.trim()) throw new Error('Cognee base URL is missing');
  }

  private async request(pathname: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    timeout.unref?.();
    const headers: Record<string, string> = {
      ...(init.headers as Record<string, string> | undefined),
    };
    if (this.options.apiKey) headers['x-api-key'] = this.options.apiKey;
    if (this.options.bearerToken) headers.authorization = `Bearer ${this.options.bearerToken}`;
    try {
      const response = await this.fetchImpl(
        `${this.options.baseUrl.replace(/\/$/, '')}${pathname}`,
        { ...init, headers, signal: controller.signal }
      );
      if (!response.ok) throw new Error(`Cognee HTTP ${response.status}`);
      return response;
    } finally {
      clearTimeout(timeout);
    }
  }
}
