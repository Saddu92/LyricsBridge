import "dotenv/config";

export async function googleTranslate(lines) {
  const apiKey = process.env.GOOGLE_TRANSLATE_API_KEY;

  if (!apiKey) {
    throw new Error(
      "Google Translate API key not configured"
    );
  }

  const endpoint =
    "https://translation.googleapis.com/language/translate/v2";

  const results = [];

  // Process up to 50 lines per request
  const batchSize = 50;

  for (let i = 0; i < lines.length; i += batchSize) {

    const batch = lines.slice(i, i + batchSize);

    const response = await fetch(endpoint, {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": apiKey
      },

      body: JSON.stringify({
        q: batch.map(line => line.text),
        target: "en",
        format: "text"
      }),

      signal: AbortSignal.timeout(15000)
    });

    if (!response.ok) {
      let providerCode = "";

      try {
        const data = await response.json();
        providerCode = [
          data.error?.status,
          ...(data.error?.errors || [])
            .map(item => item.reason)
        ].filter(Boolean).join(" ");
      } catch {
        // HTTP status remains sufficient when the error body is not JSON.
      }

      const error = new Error(
        `Google Translate returned HTTP ${response.status}`
      );

      error.status = response.status;
      error.providerCode = providerCode;

      throw error;
    }

    const data = await response.json();

    const translations = data.data?.translations;

    if (
      !Array.isArray(translations) ||
      translations.length !== batch.length
    ) {
      const error = new Error(
        "Incomplete Google translation"
      );
      error.code = "AI_RESPONSE_INVALID";
      throw error;
    }

    const translatedBatch = batch.map(
      (line, index) => ({
        id: line.id,

        translation:
          translations[index].translatedText
      })
    );

    results.push(...translatedBatch);
  }

  return results;
}