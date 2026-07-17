export type AgentFailureCategory =
  | 'provider_config'
  | 'auth'
  | 'rate_limit'
  | 'network'
  | 'timeout'
  | 'permission_denied'
  | 'mcp'
  | 'sandbox'
  | 'tool_runtime'
  | 'command_not_found'
  | 'invalid_arguments'
  | 'file_conflict'
  | 'model_format'
  | 'loop_guard'
  | 'cancelled'
  | 'unknown';

export interface ClassifiedAgentFailure {
  category: AgentFailureCategory;
  message: string;
  retryable: boolean;
  raw: string;
}

function errorToText(error: unknown): string {
  if (error instanceof Error) {
    return error.message || error.name;
  }
  if (typeof error === 'string') {
    return error;
  }
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

export function classifyAgentFailure(error: unknown): ClassifiedAgentFailure {
  const raw = errorToText(error);
  const text = raw.toLowerCase();

  const result = (category: AgentFailureCategory, retryable: boolean): ClassifiedAgentFailure => ({
    category,
    message: raw || category,
    retryable,
    raw,
  });

  if (
    text.includes('invalid structured json') ||
    text.includes('invalid verifier verdict') ||
    text.includes('invalid strategy response') ||
    text.includes('model returned malformed')
  ) {
    return result('model_format', true);
  }

  if (
    text.includes('enoent') ||
    text.includes('command not found') ||
    text.includes('is not recognized as an internal or external command')
  ) {
    return result('command_not_found', false);
  }

  if (
    text.includes('invalid argument') ||
    text.includes('unknown option') ||
    text.includes('missing required argument') ||
    text.includes('usage error')
  ) {
    return result('invalid_arguments', false);
  }

  if (
    text.includes('patch conflict') ||
    text.includes('file changed on disk') ||
    text.includes('merge conflict') ||
    text.includes('already exists and differs')
  ) {
    return result('file_conflict', false);
  }

  if (
    /\b400\b/.test(text) ||
    text.includes('bad request') ||
    text.includes('invalid request') ||
    text.includes('deserialize') ||
    text.includes('unknown variant') ||
    text.includes('unsupported parameter') ||
    text.includes('role_unspecified')
  ) {
    return result('provider_config', false);
  }

  if (/\b401\b/.test(text) || /\b403\b/.test(text) || text.includes('unauthorized')) {
    return result('auth', false);
  }

  if (/\b429\b/.test(text) || text.includes('rate limit') || text.includes('too many requests')) {
    return result('rate_limit', true);
  }

  if (
    text.includes('aborterror') ||
    text.includes('aborted') ||
    text.includes('cancelled') ||
    text.includes('canceled') ||
    text.includes('user cancel')
  ) {
    return result('cancelled', false);
  }

  if (
    text.includes('tool-call loop') ||
    text.includes('loop detected') ||
    text.includes('loop guard')
  ) {
    return result('loop_guard', false);
  }

  if (text.includes('permission denied') || text.includes('denied by user')) {
    return result('permission_denied', false);
  }

  if (text.includes('mcp') || text.includes('model context protocol')) {
    return result('mcp', true);
  }

  if (text.includes('sandbox') || text.includes('wsl') || text.includes('lima')) {
    return result('sandbox', true);
  }

  if (
    text.includes('timeout') ||
    text.includes('timed out') ||
    text.includes('first_response_timeout')
  ) {
    return result('timeout', true);
  }

  if (
    text.includes('econnreset') ||
    text.includes('fetch failed') ||
    text.includes('connection error') ||
    text.includes('terminated') ||
    text.includes('other side closed') ||
    text.includes('network')
  ) {
    return result('network', true);
  }

  if (
    text.includes('tool execution') ||
    text.includes('exit code') ||
    text.includes('command failed') ||
    text.includes('spawn ')
  ) {
    return result('tool_runtime', false);
  }

  return result('unknown', false);
}
