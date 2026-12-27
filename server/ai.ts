import { GoogleGenAI } from '@google/genai';

export interface GeminiMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

const DEFAULT_GEMINI_MODEL = 'gemini-helium';
const PROVIDER_TIMEOUT_MS = 28_000;

export function getGeminiModel(env: NodeJS.ProcessEnv = process.env): string {
  return env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
}

export function isGeminiConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.GEMINI_API_KEY?.trim());
}

/**
 * Generates a text or JSON response via Google Gemini as a resilient backup
 * whenever Sarvam AI is unconfigured or unavailable.
 */
export async function generateWithGemini(
  messages: GeminiMessage[],
  options?: { maxOutputTokens?: number; jsonMode?: boolean }
): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured.');
  }
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
  const systemInstruction = messages
    .filter((m) => m.role === 'system')
    .map((m) => m.content)
    .join('\n\n');

  const contents = messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));

  const response = await ai.models.generateContent({
    model: getGeminiModel(),
    contents,
    config: {
      ...(systemInstruction ? { systemInstruction } : {}),
      ...(options?.jsonMode ? { responseMimeType: 'application/json' } : {}),
      maxOutputTokens: options?.maxOutputTokens ?? 2048,
      abortSignal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    },
  });

  return (response.text ?? '').trim();
}

/**
 * Multimodal Gemini Interactions API fallback for receipt scanning if Sarvam DocAI is unavailable.
 */
export async function extractReceiptWithGemini(
  imageBase64: string,
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp',
  expenseCategories: readonly string[],
  paymentMethods: readonly string[]
): Promise<Record<string, unknown>> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured.');
  }
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const interaction = await ai.interactions.create(
    {
      model: getGeminiModel(),
      input: [
        {
          type: 'image',
          mime_type: mimeType,
          data: imageBase64,
        },
        {
          type: 'text',
          text: [
            'Extract receipt details from this photo as JSON.',
            `Allowed categories: ${expenseCategories.join(', ')}.`,
            `Allowed paymentMethod values: ${paymentMethods.join(', ')}.`,
            'Use YYYY-MM-DD for date when visible.',
          ].join(' '),
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            merchant: { type: 'string' },
            description: { type: 'string' },
            totalAmount: { type: 'number' },
            date: { type: 'string' },
            category: { type: 'string' },
            paymentMethod: { type: 'string' },
            itemsSummary: { type: 'string' },
          },
          required: ['merchant', 'totalAmount', 'category'],
        },
      },
      generation_config: { thinking_level: 'minimal' },
      store: false,
    },
    { timeout: 35_000 }
  );

  const raw = (interaction.output_text ?? '{}').trim();
  return JSON.parse(raw) as Record<string, unknown>;
}
