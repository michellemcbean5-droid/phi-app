// Multi-provider AI layer for Prince Haul Intelligence.
//
// PHI's AI features (load negotiation, dispatch radio, support chat, fuel
// optimization, compliance audits) used to depend on a single vendor. This
// module registers 10 API providers behind one config-driven interface:
//
//   Chat (LLM) providers — tried in priority order, first success wins:
//     1. Anthropic Claude        5. Mistral
//     2. OpenAI                  6. DeepSeek
//     3. Google Gemini           7. Cohere
//     4. Groq                    8. Hugging Face
//   Trucking data providers:
//     9. OpenRouteService — real road distances for deadhead analysis
//    10. OpenWeather     — weather at pickup/destination for trip planning
//
// Keys are NEVER hardcoded. Each provider reads its key from the customer's
// on-device key store (Settings → API Keys, stored via expo-secure-store) or
// from an EXPO_PUBLIC_* env placeholder. A provider with no key is simply
// skipped, and callers fall back gracefully (local logic / managed proxy /
// a clear "add a key" error).

import useAPIKeyStore, { CustomerAPIKeys } from '../store/apiKeyStore';

export type AIProviderKind = 'chat' | 'routing' | 'weather';
export type AIAdapter = 'anthropic' | 'openai' | 'gemini';

export interface AIProvider {
  id: string;
  name: string;
  kind: AIProviderKind;
  /** Request/response shape for chat providers. */
  adapter?: AIAdapter;
  baseUrl: string;
  defaultModel?: string;
  /** EXPO_PUBLIC_* env var that can supply the key at build time. */
  envVar: string;
  /** Field in the customer key store that can supply the key at runtime. */
  keyField?: keyof CustomerAPIKeys;
  /** Lower number = tried earlier (chat providers only). */
  priority: number;
}

export const AI_PROVIDERS: AIProvider[] = [
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    kind: 'chat',
    adapter: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-haiku-4-5-20251001',
    envVar: 'EXPO_PUBLIC_ANTHROPIC_API_KEY',
    keyField: 'anthropicKey',
    priority: 1,
  },
  {
    id: 'openai',
    name: 'OpenAI',
    kind: 'chat',
    adapter: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    envVar: 'EXPO_PUBLIC_OPENAI_API_KEY',
    keyField: 'openaiKey',
    priority: 2,
  },
  {
    id: 'google-gemini',
    name: 'Google Gemini',
    kind: 'chat',
    adapter: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-2.0-flash',
    envVar: 'EXPO_PUBLIC_GOOGLE_AI_API_KEY',
    keyField: 'googleAiKey',
    priority: 3,
  },
  {
    id: 'groq',
    name: 'Groq',
    kind: 'chat',
    adapter: 'openai',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    envVar: 'EXPO_PUBLIC_GROQ_API_KEY',
    keyField: 'groqKey',
    priority: 4,
  },
  {
    id: 'mistral',
    name: 'Mistral AI',
    kind: 'chat',
    adapter: 'openai',
    baseUrl: 'https://api.mistral.ai/v1',
    defaultModel: 'mistral-small-latest',
    envVar: 'EXPO_PUBLIC_MISTRAL_API_KEY',
    keyField: 'mistralKey',
    priority: 5,
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    kind: 'chat',
    adapter: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    envVar: 'EXPO_PUBLIC_DEEPSEEK_API_KEY',
    keyField: 'deepseekKey',
    priority: 6,
  },
  {
    id: 'cohere',
    name: 'Cohere',
    kind: 'chat',
    adapter: 'openai',
    baseUrl: 'https://api.cohere.com/compatibility/v1',
    defaultModel: 'command-r',
    envVar: 'EXPO_PUBLIC_COHERE_API_KEY',
    keyField: 'cohereKey',
    priority: 7,
  },
  {
    id: 'huggingface',
    name: 'Hugging Face',
    kind: 'chat',
    adapter: 'openai',
    baseUrl: 'https://router.huggingface.co/v1',
    defaultModel: 'meta-llama/Llama-3.3-70B-Instruct',
    envVar: 'EXPO_PUBLIC_HUGGINGFACE_API_KEY',
    keyField: 'huggingfaceKey',
    priority: 8,
  },
  {
    id: 'openrouteservice',
    name: 'OpenRouteService',
    kind: 'routing',
    baseUrl: 'https://api.openrouteservice.org',
    envVar: 'EXPO_PUBLIC_ORS_API_KEY',
    keyField: 'orsKey',
    priority: 9,
  },
  {
    id: 'openweather',
    name: 'OpenWeather',
    kind: 'weather',
    baseUrl: 'https://api.openweathermap.org/data/2.5',
    envVar: 'EXPO_PUBLIC_OPENWEATHER_API_KEY',
    keyField: 'openWeatherKey',
    priority: 10,
  },
];

export class NoAIProviderConfiguredError extends Error {
  constructor() {
    super('No AI provider configured. Add a free API key in Settings → API Keys to unlock AI features.');
    this.name = 'NoAIProviderConfiguredError';
  }
}

export interface AskAIOptions {
  /** Explicit key record (tests / non-store callers). Overrides the store. */
  keys?: Partial<CustomerAPIKeys>;
  /** Injectable fetch for tests. Defaults to global fetch. */
  fetchImpl?: typeof fetch;
  /** Restrict the attempt to these provider ids, in registry priority order. */
  providerIds?: string[];
}

const storeKeys = (): Partial<CustomerAPIKeys> => {
  try {
    return useAPIKeyStore.getState().keys;
  } catch {
    return {};
  }
};

/** Resolve a provider's key: customer store first, then env placeholder. */
export const resolveProviderKey = (
  provider: AIProvider,
  keys?: Partial<CustomerAPIKeys>,
): string => {
  const record = keys ?? storeKeys();
  const fromStore = provider.keyField ? record[provider.keyField] : undefined;
  if (fromStore && fromStore.trim()) return fromStore.trim();
  const fromEnv = process.env[provider.envVar];
  return fromEnv ? fromEnv.trim() : '';
};

export const getProvider = (id: string): AIProvider | undefined =>
  AI_PROVIDERS.find((p) => p.id === id);

export const isProviderConfigured = (
  id: string,
  keys?: Partial<CustomerAPIKeys>,
): boolean => {
  const provider = getProvider(id);
  return provider ? Boolean(resolveProviderKey(provider, keys)) : false;
};

/** Configured providers of a kind, in priority order. */
export const getConfiguredProviders = (
  kind: AIProviderKind = 'chat',
  keys?: Partial<CustomerAPIKeys>,
): AIProvider[] =>
  AI_PROVIDERS
    .filter((p) => p.kind === kind && Boolean(resolveProviderKey(p, keys)))
    .sort((a, b) => a.priority - b.priority);

export const isAIConfigured = (keys?: Partial<CustomerAPIKeys>): boolean =>
  getConfiguredProviders('chat', keys).length > 0;

/** Id of the provider that would answer first, or null when none is set. */
export const getPrimaryChatProviderId = (
  keys?: Partial<CustomerAPIKeys>,
): string | null => getConfiguredProviders('chat', keys)[0]?.id ?? null;

// ---------------------------------------------------------------------------
// Chat request adapters
// ---------------------------------------------------------------------------

interface ChatRequest {
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

const buildChatRequest = (
  provider: AIProvider,
  apiKey: string,
  userPrompt: string,
  systemPrompt: string | undefined,
  maxTokens: number,
): ChatRequest => {
  const model = provider.defaultModel ?? '';
  switch (provider.adapter) {
    case 'anthropic':
      return {
        url: `${provider.baseUrl}/messages`,
        headers: {
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
          'content-type': 'application/json',
        },
        body: {
          model,
          max_tokens: maxTokens,
          messages: [{ role: 'user', content: userPrompt }],
          ...(systemPrompt ? { system: systemPrompt } : {}),
        },
      };
    case 'gemini':
      return {
        url: `${provider.baseUrl}/models/${model}:generateContent`,
        headers: {
          'x-goog-api-key': apiKey,
          'content-type': 'application/json',
        },
        body: {
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          ...(systemPrompt
            ? { systemInstruction: { parts: [{ text: systemPrompt }] } }
            : {}),
          generationConfig: { maxOutputTokens: maxTokens },
        },
      };
    case 'openai':
    default:
      return {
        url: `${provider.baseUrl}/chat/completions`,
        headers: {
          authorization: `Bearer ${apiKey}`,
          'content-type': 'application/json',
        },
        body: {
          model,
          max_tokens: maxTokens,
          messages: [
            ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
            { role: 'user', content: userPrompt },
          ],
        },
      };
  }
};

const parseChatResponse = async (
  provider: AIProvider,
  response: Response,
): Promise<string> => {
  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`${provider.name} API ${response.status}: ${errorText}`);
  }
  const data = (await response.json()) as Record<string, unknown>;
  if (provider.adapter === 'anthropic') {
    const content = data.content as Array<{ type: string; text?: string }> | undefined;
    const block = content?.find((b) => b.type === 'text');
    if (!block?.text) throw new Error(`No text content in ${provider.name} response.`);
    return block.text.trim();
  }
  if (provider.adapter === 'gemini') {
    const candidates = data.candidates as
      | Array<{ content?: { parts?: Array<{ text?: string }> } }>
      | undefined;
    const text = candidates?.[0]?.content?.parts
      ?.map((p) => p.text ?? '')
      .join('')
      .trim();
    if (!text) throw new Error(`No text content in ${provider.name} response.`);
    return text;
  }
  const choices = data.choices as
    | Array<{ message?: { content?: string } }>
    | undefined;
  const text = choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error(`No text content in ${provider.name} response.`);
  return text;
};

/**
 * Ask the first configured chat provider that answers. Providers are tried
 * in registry priority order; a failing provider falls through to the next.
 * Throws NoAIProviderConfiguredError when no chat key is set anywhere.
 */
export const askAI = async (
  userPrompt: string,
  systemPrompt?: string,
  maxTokens = 512,
  options: AskAIOptions = {},
): Promise<string> => {
  const fetchImpl = options.fetchImpl ?? fetch;
  let providers = getConfiguredProviders('chat', options.keys);
  if (options.providerIds) {
    providers = providers.filter((p) => options.providerIds?.includes(p.id));
  }
  if (providers.length === 0) {
    throw new NoAIProviderConfiguredError();
  }
  let lastError: Error | null = null;
  for (const provider of providers) {
    try {
      const request = buildChatRequest(
        provider,
        resolveProviderKey(provider, options.keys),
        userPrompt,
        systemPrompt,
        maxTokens,
      );
      const response = await fetchImpl(request.url, {
        method: 'POST',
        headers: request.headers,
        body: JSON.stringify(request.body),
      });
      return await parseChatResponse(provider, response);
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
    }
  }
  throw lastError ?? new NoAIProviderConfiguredError();
};

// ---------------------------------------------------------------------------
// Trucking data providers (graceful: return null when unconfigured/failing)
// ---------------------------------------------------------------------------

export interface RouteEstimate {
  distanceKm: number;
  durationMinutes: number;
  provider: string;
}

/** Road distance/duration between two points via OpenRouteService (HGV profile). */
export const getRouteEstimate = async (
  origin: { latitude: number; longitude: number },
  destination: { latitude: number; longitude: number },
  options: AskAIOptions = {},
): Promise<RouteEstimate | null> => {
  const provider = getProvider('openrouteservice');
  if (!provider) return null;
  const apiKey = resolveProviderKey(provider, options.keys);
  if (!apiKey) return null;
  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    const response = await fetchImpl(
      `${provider.baseUrl}/v2/directions/driving-hgv/geojson`,
      {
        method: 'POST',
        headers: {
          authorization: apiKey,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          coordinates: [
            [origin.longitude, origin.latitude],
            [destination.longitude, destination.latitude],
          ],
        }),
      },
    );
    if (!response.ok) return null;
    const data = (await response.json()) as {
      features?: Array<{
        properties?: { summary?: { distance?: number; duration?: number } };
      }>;
    };
    const summary = data.features?.[0]?.properties?.summary;
    if (!summary || typeof summary.distance !== 'number') return null;
    return {
      distanceKm: summary.distance / 1000,
      durationMinutes: (summary.duration ?? 0) / 60,
      provider: provider.id,
    };
  } catch {
    return null;
  }
};

export interface WeatherSummary {
  tempF: number;
  description: string;
  windMph: number;
  provider: string;
}

/** Current weather at a location via OpenWeather. Null when unavailable. */
export const getWeatherAt = async (
  latitude: number,
  longitude: number,
  options: AskAIOptions = {},
): Promise<WeatherSummary | null> => {
  const provider = getProvider('openweather');
  if (!provider) return null;
  const apiKey = resolveProviderKey(provider, options.keys);
  if (!apiKey) return null;
  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    const url =
      `${provider.baseUrl}/weather?lat=${latitude}&lon=${longitude}` +
      `&units=imperial&appid=${encodeURIComponent(apiKey)}`;
    const response = await fetchImpl(url);
    if (!response.ok) return null;
    const data = (await response.json()) as {
      main?: { temp?: number };
      weather?: Array<{ description?: string }>;
      wind?: { speed?: number };
    };
    if (typeof data.main?.temp !== 'number') return null;
    return {
      tempF: data.main.temp,
      description: data.weather?.[0]?.description ?? '',
      windMph: data.wind?.speed ?? 0,
      provider: provider.id,
    };
  } catch {
    return null;
  }
};
