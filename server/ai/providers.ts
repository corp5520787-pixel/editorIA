import fs from 'node:fs';
import {
  AI_PROVIDER_CATALOG,
  AiAnalysisConfigSchema,
  type AiProviderId,
} from '../../shared/types.ts';
import { getGeminiModel, getProviderApiKey } from '../config.ts';
import {
  EDITORIAL_JSON_CONTRACT_HINT,
  EDITORIAL_SYSTEM_INSTRUCTION,
  buildEditorialPrompt,
  generateEditorialPlanWithGemini,
  mapValidatedEditorialPlan,
  parseLlmJsonObject,
  type EditorialPlanGenerationResult,
  type EditorialPlanInputParams,
  type TokenUsage,
} from './gemini.ts';

// Strictly hardcoded official provider endpoints (no user-supplied URLs)
const PROVIDER_ENDPOINTS = {
  deepseek: 'https://api.deepseek.com/chat/completions',
  openaiResponses: 'https://api.openai.com/v1/responses',
  openaiChat: 'https://api.openai.com/v1/chat/completions',
  anthropic: 'https://api.anthropic.com/v1/messages',
} as const;

const COMPACT_JSON_RETRY_ADDENDUM =
  '\n\nIMPORTANTE: Tu respuesta anterior tuvo un error de sintaxis JSON o se truncó. Devuelve ahora un JSON RFC 8259 estrictamente válido y más compacto (máximo 8 actions y 5 motionGraphics, textos breves y sin comillas dobles dentro de valores).';

function collectKeyframesBase64(
  params: EditorialPlanInputParams,
  maxFrames: number
): Array<{ clipId: string; timeSec: number; base64: string }> {
  const out: Array<{ clipId: string; timeSec: number; base64: string }> = [];
  for (const clip of params.clips) {
    const frames = params.framesByClip.get(clip.id) || [];
    for (const f of frames) {
      if (out.length >= maxFrames) return out;
      if (fs.existsSync(f.filePath)) {
        out.push({
          clipId: clip.id,
          timeSec: f.timeSec,
          base64: fs.readFileSync(f.filePath).toString('base64'),
        });
      }
    }
  }
  return out;
}

async function parseUpstreamError(resp: Response, providerLabel: string): Promise<string> {
  let detail = '';
  try {
    const body = (await resp.json()) as { error?: { message?: string } | string; message?: string };
    if (typeof body?.error === 'string') detail = body.error;
    else if (body?.error?.message) detail = body.error.message;
    else if (body?.message) detail = body.message;
  } catch {
    // ignore
  }
  if (resp.status === 401 || resp.status === 403) {
    return `Credenciales rechazadas por ${providerLabel} (${resp.status}). Verifica tu clave en Settings > Secrets.${detail ? ` Detalle: ${detail}` : ''}`;
  }
  if (resp.status === 429) {
    return `Cuota o límite de peticiones excedido en ${providerLabel} (429).${detail ? ` Detalle: ${detail}` : ''}`;
  }
  return `Error de ${providerLabel} (HTTP ${resp.status})${detail ? `: ${detail}` : ''}`;
}

async function callDeepSeek(
  params: EditorialPlanInputParams,
  model: string,
  apiKey: string
): Promise<EditorialPlanGenerationResult> {
  const basePrompt = `${buildEditorialPrompt(params)}\n\n${EDITORIAL_JSON_CONTRACT_HINT}`;
  const isReasoner = model.toLowerCase().includes('reasoner');

  let totalPrompt = 0;
  let totalOutput = 0;

  for (let attempt = 0; attempt < 2; attempt++) {
    const promptText = attempt === 0 ? basePrompt : `${basePrompt}${COMPACT_JSON_RETRY_ADDENDUM}`;
    const body: Record<string, unknown> = {
      model,
      messages: [
        { role: 'system', content: EDITORIAL_SYSTEM_INSTRUCTION },
        { role: 'user', content: promptText },
      ],
      max_tokens: isReasoner ? 16384 : 8192,
    };
    if (!isReasoner) {
      body.response_format = { type: 'json_object' };
      body.temperature = 0.2;
    }

    const resp = await fetch(PROVIDER_ENDPOINTS.deepseek, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    if (!resp.ok) {
      throw new Error(await parseUpstreamError(resp, 'DeepSeek'));
    }

    const json = (await resp.json()) as {
      choices?: Array<{ message?: { content?: string }; finish_reason?: string }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
    };

    totalPrompt += json.usage?.prompt_tokens || 0;
    totalOutput += json.usage?.completion_tokens || 0;
    const text = json.choices?.[0]?.message?.content || '';

    try {
      const rawPlan = parseLlmJsonObject(text);
      const usage: TokenUsage = {
        model: `deepseek:${model}`,
        promptTokens: totalPrompt,
        outputTokens: totalOutput,
        totalTokens: totalPrompt + totalOutput,
      };
      return mapValidatedEditorialPlan(params, rawPlan, usage, `deepseek:${model}`);
    } catch (err) {
      if (attempt === 1) throw err;
    }
  }

  throw new Error('No se pudo obtener un plan editorial válido desde DeepSeek.');
}

async function callOpenAi(
  params: EditorialPlanInputParams,
  model: string,
  apiKey: string
): Promise<EditorialPlanGenerationResult> {
  const fullPrompt = `${buildEditorialPrompt(params)}\n\n${EDITORIAL_JSON_CONTRACT_HINT}`;
  const isCodexModel = model.toLowerCase().includes('codex');

  // Codex models use the OpenAI Responses API (/v1/responses)
  if (isCodexModel) {
    const resp = await fetch(PROVIDER_ENDPOINTS.openaiResponses, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        instructions: EDITORIAL_SYSTEM_INSTRUCTION,
        input: fullPrompt,
        text: { format: { type: 'json_object' } },
      }),
    });

    if (!resp.ok) {
      throw new Error(await parseUpstreamError(resp, 'OpenAI / Codex'));
    }

    const json = (await resp.json()) as {
      output_text?: string;
      output?: Array<{ content?: Array<{ type?: string; text?: string }> }>;
      usage?: { input_tokens?: number; output_tokens?: number; total_tokens?: number };
    };

    const outputText =
      json.output_text ||
      (json.output || [])
        .flatMap((item) => item.content || [])
        .filter((c) => c.type === 'output_text' || typeof c.text === 'string')
        .map((c) => c.text || '')
        .join('\n');

    const rawPlan = parseLlmJsonObject(outputText);
    const usage: TokenUsage = {
      model: `openai:${model}`,
      promptTokens: json.usage?.input_tokens || 0,
      outputTokens: json.usage?.output_tokens || 0,
      totalTokens:
        json.usage?.total_tokens ||
        (json.usage?.input_tokens || 0) + (json.usage?.output_tokens || 0),
    };
    return mapValidatedEditorialPlan(params, rawPlan, usage, `openai:${model}`);
  }

  // Multimodal OpenAI models (GPT-4o, GPT-4.1, o4-mini, etc.)
  const keyframes = collectKeyframesBase64(params, 6);
  const userContent: Array<Record<string, unknown>> = [{ type: 'text', text: fullPrompt }];
  for (const kf of keyframes) {
    userContent.push({ type: 'text', text: `Fotograma del clip ${kf.clipId} en ${kf.timeSec}s:` });
    userContent.push({
      type: 'image_url',
      image_url: { url: `data:image/jpeg;base64,${kf.base64}`, detail: 'low' },
    });
  }

  const resp = await fetch(PROVIDER_ENDPOINTS.openaiChat, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: EDITORIAL_SYSTEM_INSTRUCTION },
        { role: 'user', content: userContent },
      ],
      response_format: { type: 'json_object' },
    }),
  });

  if (!resp.ok) {
    throw new Error(await parseUpstreamError(resp, 'OpenAI'));
  }

  const json = (await resp.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
  };

  const text = json.choices?.[0]?.message?.content || '';
  const rawPlan = parseLlmJsonObject(text);
  const usage: TokenUsage = {
    model: `openai:${model}`,
    promptTokens: json.usage?.prompt_tokens || 0,
    outputTokens: json.usage?.completion_tokens || 0,
    totalTokens:
      json.usage?.total_tokens ||
      (json.usage?.prompt_tokens || 0) + (json.usage?.completion_tokens || 0),
  };

  return mapValidatedEditorialPlan(params, rawPlan, usage, `openai:${model}`);
}

async function callAnthropic(
  params: EditorialPlanInputParams,
  model: string,
  apiKey: string
): Promise<EditorialPlanGenerationResult> {
  const fullPrompt = `${buildEditorialPrompt(params)}\n\n${EDITORIAL_JSON_CONTRACT_HINT}`;
  const keyframes = collectKeyframesBase64(params, 6);

  const userContent: Array<Record<string, unknown>> = [];
  for (const kf of keyframes) {
    userContent.push({ type: 'text', text: `Fotograma del clip ${kf.clipId} en ${kf.timeSec}s:` });
    userContent.push({
      type: 'image',
      source: {
        type: 'base64',
        media_type: 'image/jpeg',
        data: kf.base64,
      },
    });
  }
  userContent.push({ type: 'text', text: fullPrompt });

  let totalIn = 0;
  let totalOut = 0;

  for (let attempt = 0; attempt < 2; attempt++) {
    const contentBlocks =
      attempt === 0
        ? userContent
        : [...userContent.slice(0, -1), { type: 'text', text: `${fullPrompt}${COMPACT_JSON_RETRY_ADDENDUM}` }];

    const resp = await fetch(PROVIDER_ENDPOINTS.anthropic, {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        max_tokens: 8192,
        temperature: 0.2,
        system: EDITORIAL_SYSTEM_INSTRUCTION,
        messages: [{ role: 'user', content: contentBlocks }],
      }),
    });

    if (!resp.ok) {
      throw new Error(await parseUpstreamError(resp, 'Anthropic Claude'));
    }

    const json = (await resp.json()) as {
      content?: Array<{ type?: string; text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };

    const text = (json.content || [])
      .filter((b) => b.type === 'text' && typeof b.text === 'string')
      .map((b) => b.text || '')
      .join('\n');

    totalIn += json.usage?.input_tokens || 0;
    totalOut += json.usage?.output_tokens || 0;

    try {
      const rawPlan = parseLlmJsonObject(text);
      const usage: TokenUsage = {
        model: `anthropic:${model}`,
        promptTokens: totalIn,
        outputTokens: totalOut,
        totalTokens: totalIn + totalOut,
      };
      return mapValidatedEditorialPlan(params, rawPlan, usage, `anthropic:${model}`);
    } catch (err) {
      if (attempt === 1) throw err;
    }
  }

  throw new Error('No se pudo obtener un plan editorial válido desde Anthropic Claude.');
}

export async function generateEditorialPlanWithSelectedProvider(
  params: EditorialPlanInputParams
): Promise<EditorialPlanGenerationResult> {
  const rawConfig = params.settings.aiAnalysis || {
    provider: 'gemini' as AiProviderId,
    model: getGeminiModel(),
  };

  const parsedConfig = AiAnalysisConfigSchema.safeParse(rawConfig);
  if (!parsedConfig.success) {
    throw new Error(
      `Configuración de modelo IA inválida: ${parsedConfig.error.issues[0]?.message || 'verifica proveedor y modelo'}`
    );
  }

  const { provider, model } = parsedConfig.data;
  const meta = AI_PROVIDER_CATALOG[provider];
  const apiKey = getProviderApiKey(provider);

  if (!apiKey) {
    throw new Error(
      `Falta configurar ${meta.envVarName} en Settings > Secrets para analizar con ${meta.label}.`
    );
  }

  if (provider === 'gemini') {
    try {
      return await generateEditorialPlanWithGemini(params, model);
    } catch (err) {
      const { formatGeminiErrorSpanish } = await import('./transcribe.ts');
      throw new Error(formatGeminiErrorSpanish(err));
    }
  }
  if (provider === 'deepseek') {
    return callDeepSeek(params, model, apiKey);
  }
  if (provider === 'openai') {
    return callOpenAi(params, model, apiKey);
  }
  return callAnthropic(params, model, apiKey);
}
