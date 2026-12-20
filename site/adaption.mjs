// Thin server-side Adaption Responses API client with tool calling. The API key stays in the Worker.

export const ADAPTION_BASE_URL = 'https://api.prod.adaptionlabs.ai/api/v1';

export function extractOutputText(data) {
  if (!data || typeof data !== 'object') return '';
  if (typeof data.output_text === 'string' && data.output_text.trim()) return data.output_text;
  if (!Array.isArray(data.output)) return '';
  const parts = [];
  for (const item of data.output) {
    if (!item || typeof item !== 'object') continue;
    if (item.type !== 'message') continue;
    if (typeof item.content === 'string') {
      parts.push(item.content);
      continue;
    }
    if (!Array.isArray(item.content)) continue;
    for (const content of item.content) {
      if (typeof content === 'string') parts.push(content);
      else if (content && typeof content.text === 'string' && !String(content.type ?? '').includes('reasoning'))
        parts.push(content.text);
    }
  }
  return parts.join('\n').trim();
}

export function extractToolCalls(data) {
  if (!Array.isArray(data?.output)) return [];
  return data.output
    .filter((item) => item && item.type === 'function_call')
    .map((item) => ({
      callId: item.call_id ?? item.id ?? '',
      name: String(item.name ?? ''),
      arguments: typeof item.arguments === 'string' ? item.arguments : JSON.stringify(item.arguments ?? {})
    }));
}

export function safeErrorCode(error) {
  const status = Number(error?.status ?? 0);
  const message = String(error?.message ?? '').toLowerCase();
  if (error?.code && typeof error.code === 'string' && !status) return error.code;
  if (status === 429) return 'rate_limited';
  if (status === 401 || status === 403) return 'auth_error';
  if (status >= 500) return 'server_error';
  if (status >= 400) return 'api_error';
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError' || /timeout|abort/.test(message)) return 'timeout';
  if (/fetch|network|connect|dns/.test(message)) return 'network_error';
  return 'api_error';
}

export function fallbackReason(code) {
  const map = {
    no_model_key: 'No model key configured',
    timeout: 'Adaption timed out',
    empty_response: 'Adaption returned an empty response',
    incomplete_response: 'Adaption response was incomplete',
    rate_limited: 'Adaption rate limited the call',
    auth_error: 'Adaption rejected the API key',
    server_error: 'Adaption returned a server error',
    network_error: 'Adaption could not be reached',
    api_error: 'Adaption returned an error'
  };
  return map[code] ?? 'Adaption call failed';
}

export function createAdaptionClient({
  apiKey,
  baseUrl = ADAPTION_BASE_URL,
  fetchImpl = fetch,
  timeoutMs = 12000
} = {}) {
  if (!apiKey) return null;

  async function request(body, signal) {
    const response = await fetchImpl(`${baseUrl.replace(/\/+$/, '')}/responses`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body),
      signal: AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(signal ? [signal] : [])])
    });
    if (!response.ok) {
      const error = new Error(`Adaption request failed with status ${response.status}`);
      error.status = response.status;
      throw error;
    }
    return response.json();
  }

  return {
    async respond({
      model,
      instructions,
      input,
      tools,
      maxTokens = 260,
      temperature = 0.3,
      signal,
      timeoutMs: overrideTimeout
    }) {
      const body = {
        model,
        instructions,
        input,
        max_output_tokens: maxTokens,
        temperature,
        ...(Array.isArray(tools) && tools.length > 0 ? { tools, tool_choice: 'auto' } : {})
      };
      const run = () =>
        overrideTimeout
          ? requestWithTimeout(
              fetchImpl,
              `${baseUrl.replace(/\/+$/, '')}/responses`,
              apiKey,
              body,
              overrideTimeout,
              signal
            )
          : request(body, signal);
      let data;
      try {
        data = await run();
      } catch (error) {
        const status = Number(error?.status ?? 0);
        const retryable = status === 429 || status >= 500 || !status;
        if (!retryable || error?.name === 'AbortError') throw error;
        data = await run();
      }
      const toolCalls = extractToolCalls(data);
      const text = extractOutputText(data);
      if (!text && toolCalls.length === 0) {
        const error = new Error(data?.status === 'incomplete' ? 'incomplete_response' : 'empty_response');
        error.code = data?.status === 'incomplete' ? 'incomplete_response' : 'empty_response';
        throw error;
      }
      return {
        text,
        output: Array.isArray(data?.output) ? data.output : [],
        toolCalls,
        model: data?.model ?? model,
        status: data?.status ?? 'completed',
        usage: {
          input_tokens: Number(data?.usage?.input_tokens ?? 0),
          output_tokens: Number(data?.usage?.output_tokens ?? 0),
          cost_usd: Number(data?.usage?.cost ?? 0)
        }
      };
    }
  };
}

async function requestWithTimeout(fetchImpl, url, apiKey, body, timeoutMs, signal) {
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(signal ? [signal] : [])])
  });
  if (!response.ok) {
    const error = new Error(`Adaption request failed with status ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return response.json();
}
