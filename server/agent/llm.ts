import { config } from '../config.js';

export interface ChatMsg {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: Array<{
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }>;
  tool_call_id?: string;
}

export interface LlmResponse {
  provider: string;
  model: string;
  content: string;
  toolCalls: Array<{ id: string; name: string; args: Record<string, unknown> }>;
  promptTokens: number;
  completionTokens: number;
  estimatedCostUsd: number;
}

interface ProviderSpec {
  name: string;
  endpoint: string;
  apiKey: string;
  model: string;
  inputCostPer1M: number;
  outputCostPer1M: number;
}

export function getActiveLlmProvider(): ProviderSpec | null {
  if (config.agentMode === 'deterministic') return null;

  const providers: Record<string, ProviderSpec | null> = {
    gemini: config.geminiApiKey
      ? {
          name: 'gemini',
          endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
          apiKey: config.geminiApiKey,
          model: config.geminiModel,
          inputCostPer1M: 0.1,
          outputCostPer1M: 0.4,
        }
      : null,
    openai: config.openaiApiKey
      ? {
          name: 'openai',
          endpoint: 'https://api.openai.com/v1/chat/completions',
          apiKey: config.openaiApiKey,
          model: config.openaiModel,
          inputCostPer1M: 0.15,
          outputCostPer1M: 0.6,
        }
      : null,
    groq: config.groqApiKey
      ? {
          name: 'groq',
          endpoint: 'https://api.groq.com/openai/v1/chat/completions',
          apiKey: config.groqApiKey,
          model: config.groqModel,
          inputCostPer1M: 0.59,
          outputCostPer1M: 0.79,
        }
      : null,
    openrouter: config.openrouterApiKey
      ? {
          name: 'openrouter',
          endpoint: 'https://openrouter.ai/api/v1/chat/completions',
          apiKey: config.openrouterApiKey,
          model: config.openrouterModel,
          inputCostPer1M: 0.1,
          outputCostPer1M: 0.4,
        }
      : null,
  };

  if (config.agentMode !== 'auto' && providers[config.agentMode]) {
    return providers[config.agentMode];
  }

  return providers.gemini ?? providers.openai ?? providers.groq ?? providers.openrouter ?? null;
}

export async function callLlmWithTools(
  provider: ProviderSpec,
  messages: ChatMsg[],
  tools: unknown[]
): Promise<LlmResponse> {
  const res = await fetch(provider.endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${provider.apiKey}`,
    },
    body: JSON.stringify({
      model: provider.model,
      messages,
      tools,
      tool_choice: 'auto',
      temperature: 0.2,
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`LLM provider ${provider.name} error (${res.status}): ${body.slice(0, 240)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{
      message?: {
        content?: string | null;
        tool_calls?: Array<{ id: string; function?: { name?: string; arguments?: string } }>;
      };
    }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };

  const msg = data.choices?.[0]?.message;
  const toolCalls = (msg?.tool_calls ?? []).map((tc, idx) => {
    let parsedArgs: Record<string, unknown> = {};
    try {
      parsedArgs = JSON.parse(tc.function?.arguments ?? '{}');
    } catch {
      parsedArgs = {};
    }
    return {
      id: tc.id || `tc_${idx}_${Date.now()}`,
      name: tc.function?.name ?? '',
      args: parsedArgs,
    };
  });

  const promptTokens = data.usage?.prompt_tokens ?? 0;
  const completionTokens = data.usage?.completion_tokens ?? 0;
  const estimatedCostUsd =
    (promptTokens / 1_000_000) * provider.inputCostPer1M +
    (completionTokens / 1_000_000) * provider.outputCostPer1M;

  return {
    provider: provider.name,
    model: provider.model,
    content: msg?.content ?? '',
    toolCalls,
    promptTokens,
    completionTokens,
    estimatedCostUsd,
  };
}
