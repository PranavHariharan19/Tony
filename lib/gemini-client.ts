import dns from "node:dns";

try {
  // Prevent Node/undici dual-stack IPv6 connect stalls on hosts without IPv6 routing
  dns.setDefaultResultOrder("ipv4first");
} catch {}

const GEMINI_FALLBACK_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.8-flash",
  "gemini-3.7-flash",
] as const;

const RETRYABLE_STATUSES = new Set([404, 429, 500, 502, 503, 504]);
const MODEL_TIMEOUT_MS = 15000;

export type GeminiPart =
  | { text: string }
  | { inlineData: { mimeType: string; data: string } };

/**
 * Calls the Gemini generateContent REST API using the `x-goog-api-key` header
 * (required for `AQ.` auth keys and compatible with legacy `AIza` keys),
 * with IPv4-first DNS, per-attempt timeouts, and fallback across flash models.
 */
export async function generateGeminiJson(parts: GeminiPart[]): Promise<unknown> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured on the server.");
  }

  let lastErrorMessage = "Gemini API request failed.";

  for (const model of GEMINI_FALLBACK_MODELS) {
    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey,
          },
          signal: AbortSignal.timeout(MODEL_TIMEOUT_MS),
          body: JSON.stringify({
            contents: [{ parts }],
            generationConfig: {
              responseMimeType: "application/json",
              ...(model === "gemini-3.5-flash-lite"
                ? { thinkingConfig: { thinkingLevel: "low" } }
                : {}),
            },
          }),
        }
      );

      if (response.ok) {
        const data = await response.json();
        const candidateParts = (data.candidates?.[0]?.content?.parts || []) as Array<{
          text?: string;
          thought?: boolean;
        }>;
        const textPart =
          candidateParts.find((p) => !p.thought && typeof p.text === "string")?.text ??
          candidateParts.find((p) => typeof p.text === "string")?.text ??
          "{}";

        let jsonStr = textPart;
        if (jsonStr.includes("```")) {
          const match = jsonStr.match(/```json\s*([\s\S]*?)\s*```/i);
          if (match) {
            jsonStr = match[1];
          } else {
            jsonStr = jsonStr.replace(/```/g, "");
          }
        }

        return JSON.parse(jsonStr);
      }

      const errorData = await response.json().catch(() => ({}));
      lastErrorMessage = `Gemini API error (${model}): ${response.statusText} ${JSON.stringify(
        errorData
      )}`;

      if (!RETRYABLE_STATUSES.has(response.status)) {
        throw new Error(lastErrorMessage);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const isTimeoutOrNetwork =
        (err instanceof Error &&
          (err.name === "TimeoutError" || err.name === "AbortError")) ||
        /fetch failed|timeout|ECONNRESET|ETIMEDOUT|ENETUNREACH/i.test(message);

      if (!isTimeoutOrNetwork) {
        throw err;
      }
      lastErrorMessage = `Gemini API timeout/network error (${model}): ${message}`;
    }
  }

  throw new Error(lastErrorMessage);
}
