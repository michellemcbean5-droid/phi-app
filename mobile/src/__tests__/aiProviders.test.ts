import { describe, expect, it, vi } from 'vitest';
import {
  AI_PROVIDERS,
  NoAIProviderConfiguredError,
  askAI,
  getConfiguredProviders,
  getPrimaryChatProviderId,
  getProvider,
  getRouteEstimate,
  getWeatherAt,
  isAIConfigured,
  isProviderConfigured,
  resolveProviderKey,
} from '../api/aiProviders';

const jsonResponse = (data: unknown, ok = true, status = 200): Response =>
  ({
    ok,
    status,
    json: () => Promise.resolve(data),
    text: () => Promise.resolve(typeof data === 'string' ? data : JSON.stringify(data)),
  }) as Response;

describe('AI provider registry', () => {
  it('registers exactly 10 providers with unique ids', () => {
    expect(AI_PROVIDERS).toHaveLength(10);
    expect(new Set(AI_PROVIDERS.map((p) => p.id)).size).toBe(10);
  });

  it('has 8 chat providers plus routing and weather providers', () => {
    expect(AI_PROVIDERS.filter((p) => p.kind === 'chat')).toHaveLength(8);
    expect(getProvider('openrouteservice')?.kind).toBe('routing');
    expect(getProvider('openweather')?.kind).toBe('weather');
  });

  it('uses https base URLs and EXPO_PUBLIC_ env placeholders for every provider', () => {
    for (const provider of AI_PROVIDERS) {
      expect(provider.baseUrl.startsWith('https://')).toBe(true);
      expect(provider.envVar.startsWith('EXPO_PUBLIC_')).toBe(true);
    }
  });

  it('keeps chat providers in a stable priority order', () => {
    const chat = AI_PROVIDERS.filter((p) => p.kind === 'chat');
    const priorities = chat.map((p) => p.priority);
    expect([...priorities].sort((a, b) => a - b)).toEqual(priorities);
    expect(chat[0].id).toBe('anthropic');
  });
});

describe('key resolution', () => {
  it('returns empty string when no key is set anywhere', () => {
    const provider = getProvider('openai');
    expect(provider).toBeDefined();
    expect(resolveProviderKey(provider as never, {})).toBe('');
    expect(isProviderConfigured('openai', {})).toBe(false);
    expect(isAIConfigured({})).toBe(false);
    expect(getPrimaryChatProviderId({})).toBeNull();
  });

  it('prefers the customer store key over the env placeholder', () => {
    const provider = getProvider('anthropic');
    expect(provider).toBeDefined();
    expect(resolveProviderKey(provider as never, { anthropicKey: '  store-key  ' })).toBe('store-key');
  });

  it('lists configured chat providers in priority order', () => {
    const keys = { deepseekKey: 'sk-deep', openaiKey: 'sk-open', groqKey: 'gsk_x' };
    expect(getConfiguredProviders('chat', keys).map((p) => p.id)).toEqual([
      'openai',
      'groq',
      'deepseek',
    ]);
    expect(getPrimaryChatProviderId(keys)).toBe('openai');
    expect(isAIConfigured(keys)).toBe(true);
  });
});

describe('askAI', () => {
  it('throws NoAIProviderConfiguredError when no chat key is set', async () => {
    await expect(askAI('hello', undefined, 64, { keys: {} })).rejects.toBeInstanceOf(
      NoAIProviderConfiguredError,
    );
  });

  it('calls the Anthropic adapter shape and parses text blocks', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      jsonResponse({ content: [{ type: 'text', text: '  Dispatch says roll. ' }] }),
    ) as unknown as typeof fetch;
    const answer = await askAI('Best load?', 'You are PHI.', 128, {
      keys: { anthropicKey: 'sk-ant' },
      fetchImpl,
    });
    expect(answer).toBe('Dispatch says roll.');
    const [url, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    expect((init as { headers: Record<string, string> }).headers['x-api-key']).toBe('sk-ant');
  });

  it('calls the OpenAI-compatible adapter shape and parses choices', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      jsonResponse({ choices: [{ message: { content: 'Take the I-40 route.' } }] }),
    ) as unknown as typeof fetch;
    const answer = await askAI('Route?', undefined, 128, {
      keys: { groqKey: 'gsk_test' },
      fetchImpl,
    });
    expect(answer).toBe('Take the I-40 route.');
    const [url, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(url).toBe('https://api.groq.com/openai/v1/chat/completions');
    expect((init as { headers: Record<string, string> }).headers.authorization).toBe('Bearer gsk_test');
  });

  it('calls the Gemini adapter shape and parses candidate parts', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      jsonResponse({ candidates: [{ content: { parts: [{ text: 'Fuel at exit 12.' }] } }] }),
    ) as unknown as typeof fetch;
    const answer = await askAI('Fuel?', undefined, 128, {
      keys: { googleAiKey: 'AIza-test' },
      fetchImpl,
    });
    expect(answer).toBe('Fuel at exit 12.');
    const [url] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(url).toContain(':generateContent');
  });

  it('falls through to the next provider when the first one fails', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse('rate limited', false, 429))
      .mockResolvedValueOnce(
        jsonResponse({ choices: [{ message: { content: 'Backup provider answer.' } }] }),
      ) as unknown as typeof fetch;
    const answer = await askAI('Negotiate?', undefined, 128, {
      keys: { anthropicKey: 'sk-ant', openaiKey: 'sk-open' },
      fetchImpl,
    });
    expect(answer).toBe('Backup provider answer.');
    expect((fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(2);
  });

  it('throws the last provider error when every provider fails', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(jsonResponse('bad key', false, 401)) as unknown as typeof fetch;
    await expect(
      askAI('Hi', undefined, 64, { keys: { openaiKey: 'sk-bad' }, fetchImpl }),
    ).rejects.toThrow(/OpenAI API 401/);
  });
});

describe('trucking data providers', () => {
  const origin = { latitude: 32.7767, longitude: -96.797 };
  const destination = { latitude: 33.749, longitude: -84.388 };

  it('returns null route estimate when no ORS key is configured', async () => {
    await expect(getRouteEstimate(origin, destination, { keys: {} })).resolves.toBeNull();
  });

  it('parses an OpenRouteService summary into km and minutes', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      jsonResponse({
        features: [{ properties: { summary: { distance: 150000, duration: 7200 } } }],
      }),
    ) as unknown as typeof fetch;
    const estimate = await getRouteEstimate(origin, destination, {
      keys: { orsKey: 'ors-key' },
      fetchImpl,
    });
    expect(estimate).toEqual({ distanceKm: 150, durationMinutes: 120, provider: 'openrouteservice' });
  });

  it('returns null weather when no OpenWeather key is configured', async () => {
    await expect(getWeatherAt(32.7767, -96.797, { keys: {} })).resolves.toBeNull();
  });

  it('parses OpenWeather imperial units', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      jsonResponse({
        main: { temp: 72.5 },
        weather: [{ description: 'clear sky' }],
        wind: { speed: 8.2 },
      }),
    ) as unknown as typeof fetch;
    const weather = await getWeatherAt(32.7767, -96.797, {
      keys: { openWeatherKey: 'ow-key' },
      fetchImpl,
    });
    expect(weather).toEqual({
      tempF: 72.5,
      description: 'clear sky',
      windMph: 8.2,
      provider: 'openweather',
    });
  });

  it('returns null weather when the API call fails', async () => {
    const fetchImpl = vi
      .fn()
      .mockRejectedValue(new Error('network down')) as unknown as typeof fetch;
    await expect(
      getWeatherAt(32.7767, -96.797, { keys: { openWeatherKey: 'ow-key' }, fetchImpl }),
    ).resolves.toBeNull();
  });
});
