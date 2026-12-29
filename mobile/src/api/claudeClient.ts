import usePromoStore from '../store/promoStore';
import { hasManagedAI } from '../utils/subscriptionGating';
import { askAI, isAIConfigured } from './aiProviders';

const MANAGED_AI_PROXY_URL = process.env.EXPO_PUBLIC_MANAGED_AI_PROXY_URL ?? '';
const MANAGED_AI_SHARED_SECRET = process.env.EXPO_PUBLIC_MANAGED_AI_SHARED_SECRET ?? '';

/** True once the app owner has deployed backend/managed-ai-proxy and set the env vars. */
const managedAIAvailable = (): boolean => {
  if (!MANAGED_AI_PROXY_URL || !MANAGED_AI_SHARED_SECRET) return false;
  try {
    return hasManagedAI(usePromoStore.getState().getEffectiveTier());
  } catch {
    return false;
  }
};

export interface ClaudeMessage {
  role: 'user' | 'assistant';
  content: string;
}

const askViaManagedProxy = async (userPrompt: string, systemPrompt?: string, maxTokens = 512): Promise<string> => {
  const response = await fetch(MANAGED_AI_PROXY_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-phi-shared-secret': MANAGED_AI_SHARED_SECRET },
    body: JSON.stringify({ prompt: userPrompt, systemPrompt, maxTokens }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Managed AI ${response.status}: ${errorText}`);
  }

  const data = await response.json() as { content: Array<{ type: string; text: string }> };
  const block = data.content.find((b) => b.type === 'text');
  if (!block) throw new Error('No text content in Managed AI response.');
  return block.text.trim();
};

/**
 * Ask the AI layer. Despite the historical name, this now routes through
 * the multi-provider registry in aiProviders.ts: any configured chat
 * provider (Claude, OpenAI, Gemini, Groq, Mistral, DeepSeek, Cohere,
 * Hugging Face) can answer, in priority order, with the PHI managed
 * proxy as the final fallback. Existing callers keep the same API.
 */
export const askClaude = async (
  userPrompt: string,
  systemPrompt?: string,
  maxTokens = 512,
): Promise<string> => {
  try {
    return await askAI(userPrompt, systemPrompt, maxTokens);
  } catch (error) {
    if (managedAIAvailable()) {
      return askViaManagedProxy(userPrompt, systemPrompt, maxTokens);
    }
    throw error;
  }
};

export const askClaudeJSON = async <T>(
  userPrompt: string,
  systemPrompt?: string,
  maxTokens = 1024,
): Promise<T> => {
  const raw = await askClaude(userPrompt, systemPrompt, maxTokens);
  const jsonMatch = raw.match(/```json\s*([\s\S]*?)```/) ?? raw.match(/(\[[\s\S]*\]|\{[\s\S]*\})/);
  const jsonStr = jsonMatch ? jsonMatch[1] ?? jsonMatch[0] : raw;
  return JSON.parse(jsonStr) as T;
};

export const isClaudeConfigured = (): boolean => isAIConfigured() || managedAIAvailable();
