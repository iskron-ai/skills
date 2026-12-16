import { chatCompletionOf, completeChat } from "../shared/api/models.ts";
import { CFG } from "./config.ts";
import type { ModelPort } from "./oracle-engine-api.d.mts";
import { oracleApiBases, resolveBearer } from "./oracle-router.ts";

export function engineModelPort(sessionKey: string): ModelPort {
  return {
    async generate(request, signal) {
      if (!["deepseek-4.1-flash", "glm-5.3-flash"].includes(request.model))
        throw new Error(`unsupported model: ${request.model}`);
      signal.throwIfAborted();
      const token = await resolveBearer();
      if (!token) throw new Error("no active authorization token");
      for (const base of oracleApiBases()) {
        signal.throwIfAborted();
        const res = await completeChat(
          base,
          {
            model: request.model,
            messages: [
              {
                role: "system",
                content: `${request.system}\nReturn JSON matching this schema: ${JSON.stringify(request.outputSchema)}`,
              },
              { role: "user", content: JSON.stringify(request.input) },
            ],
            max_tokens: request.maxOutputTokens,
          },
          {
            headers: {
              authorization: `Bearer ${token}`,
              "content-type": "application/json",
              "x-session-id": sessionKey,
            },
            signal: AbortSignal.any([signal, AbortSignal.timeout(Math.min(CFG.timeoutMs, 90_000))]),
          },
        );
        if (!res.ok) continue;
        const parsed = chatCompletionOf(await res.json());
        if (parsed?.model && parsed.model !== request.model)
          throw new Error(`model ${request.model} was replaced by ${parsed.model}`);
        const text = parsed?.choices[0]?.message.content;
        if (typeof text !== "string") throw new Error(`model ${request.model} returned no text`);
        return {
          text,
          usage: {
            inputTokens: parsed?.usage?.prompt_tokens ?? null,
            outputTokens: parsed?.usage?.completion_tokens ?? null,
          },
        };
      }
      throw new Error(`model ${request.model} unavailable`);
    },
  };
}
