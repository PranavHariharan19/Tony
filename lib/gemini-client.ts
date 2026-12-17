const GEMINI_FALLBACK_MODELS = [
  "gemini-3.8-flash",
  "gemini-3.7-flash",
  "gemini-3.5-flash-lite",
] as const;

const RETRYABLE_STATUSES = new Set([404, 429, 503]);

export type GeminiPart =
  | { text: string }
  | { inlineData: { mimeType: string; data: string } };

/**
 * Calls the Gemini generateContent REST API using the `x-goog-api-key` header
 * (required for `AQ.` auth keys and compatible with legacy `AIza` keys),
 * falling back across available flash models on transient capacity/deprecation errors.
 */
export async function generateGeminiJson(parts: GeminiPart[]): Promise<unknown> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured on the server.");
  }

  let lastErrorText = "";
  let lastStatusText = "Error";

  for (const model of GEMINI_FALLBACK_MODELS) {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: {
            responseMimeType: "application/json",
          },
        }),
      }
    );

    if (response.ok) {
      const data = await response.json();
      let jsonStr = data.candidates?.[0]?.content?.parts?.[0]?.text || "{}";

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
    lastStatusText = response.statusText;
    lastErrorText = JSON.stringify(errorData);

    if (!RETRYABLE_STATUSES.has(response.status)) {
      throw new Error(`Gemini API error: ${lastStatusText} ${lastErrorText}`);
    }
  }

  throw new Error(`Gemini API error: ${lastStatusText} ${lastErrorText}`);
}
