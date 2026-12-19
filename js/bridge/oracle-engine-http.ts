// HTTP completion helper for local oracle-engine ModelPort (graph @nks/nks-dev: #13164, #13312).
import { chatCompletionOf, type ChatRequest, completeChat } from "../shared/api/models.ts";
import { CFG } from "./config.ts";
import type { ModelGenerateResult } from "./oracle-engine-api.d.mts";

function parseJson(raw: string): unknown {
  try {
    return raw ? (JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
}

export async function sendEngineCompletion(
  base: string,
  body: ChatRequest,
  headers: Record<string, string>,
  disableThinking: boolean,
  signal: AbortSignal,
) {
  const timeout = Math.min(CFG.timeoutMs, 90_000);
  const post = (thinkingOff: boolean) =>
    completeChat(
      base,
      thinkingOff
        ? {
            ...body,
            reasoning: { enabled: false },
            chat_template_kwargs: { enable_thinking: false },
          }
        : body,
      { headers, signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]) },
    );
  const first = await post(disableThinking);
  return disableThinking && !first.ok && first.status === 400 ? post(false) : first;
}

function stripJsonFence(text: string): string {
  const trimmed = text.trim();
  const match = /^```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```$/i.exec(trimmed);
  return match ? match[1] : text;
}

export function parseEngineModelResult(
  rawBody: string,
  fallbackModel: string,
): ModelGenerateResult | null {
  const parsed = chatCompletionOf(parseJson(rawBody));
  const rawText = parsed?.choices[0]?.message.content;
  if (typeof rawText !== "string" || !rawText.trim()) return null;
  const text = stripJsonFence(rawText);
  if (!text.trim()) return null;
  return {
    text,
    model: parsed?.model || fallbackModel,
    usage: {
      inputTokens: parsed?.usage?.prompt_tokens ?? null,
      outputTokens: parsed?.usage?.completion_tokens ?? null,
    },
  };
}
