
import { GoogleGenAI } from "@google/genai";
import {
  classifyApiError,
  logApiError
} from "../utils/api-error.js";

import { CircuitBreaker } from
  "../services/circuit-breaker.service.js";

import {
  validateAlignmentInput,
  validateAlignmentResponse
} from "../services/alignment-validation.service.js";


// ==========================================
// ERROR CLASSIFICATION
// ==========================================

function isQuotaOrBillingError(error) {
  const { code } = classifyApiError(error);
  return ["QUOTA_EXHAUSTED", "BILLING_LIMIT"].includes(code);
}


function isTemporaryFailure(error) {
  const { code } = classifyApiError(error);
  return [
    "RATE_LIMITED",
    "TIMEOUT",
    "NETWORK_ERROR",
    "PROVIDER_UNAVAILABLE"
  ].includes(code);
}


function isAuthenticationFailure(error) {
  const { code } = classifyApiError(error);
  return ["INVALID_API_KEY", "ACCESS_DENIED"].includes(code);
}


// ==========================================
// INDEPENDENT CIRCUIT BREAKERS
// ==========================================

const primaryBreaker = new CircuitBreaker({

  name: "Gemini Primary",

  failureThreshold: 2,

  resetTimeout: 120000,

  shouldCountFailure: (error) => {

    return (

      !isQuotaOrBillingError(error) &&

      (
        isTemporaryFailure(error) ||
        isAuthenticationFailure(error)
      )

    );

  }

});


const fallbackBreaker = new CircuitBreaker({

  name: "Gemini Fallback",

  failureThreshold: 2,

  resetTimeout: 120000,

  shouldCountFailure: (error) => {

    return (

      !isQuotaOrBillingError(error) &&

      (
        isTemporaryFailure(error) ||
        isAuthenticationFailure(error)
      )

    );

  }

});


// ==========================================
// FALLBACK ELIGIBILITY
// ==========================================

function shouldUseFallback(error) {

  if (isQuotaOrBillingError(error)) {
    return false;
  }

  return (

    error.code === "CIRCUIT_OPEN" ||

    isAuthenticationFailure(error) ||

    isTemporaryFailure(error)

  );

}

export function parseGeminiAlignmentResponse(
  responseText,
  referenceLyrics,
  duration
) {
  try {
    if (
      typeof responseText !== "string" ||
      !responseText.trim()
    ) {
      throw new Error("Empty Gemini response");
    }

    return validateAlignmentResponse(
      JSON.parse(responseText),
      referenceLyrics,
      duration
    );
  } catch {
    const error = new Error(
      "Gemini returned invalid alignment data"
    );
    error.code = "ALIGNMENT_VALIDATION_FAILED";
    throw error;
  }
}


// ==========================================
// EXECUTE SINGLE GEMINI REQUEST
// ==========================================

async function executeAlignment(

  { videoId, lyrics, duration, metadata = {} },

  apiKey,

  model,

  source

) {

  const ai = new GoogleGenAI({

    apiKey,

    httpOptions: {
      timeout: 120000
    }

  });


  const youtubeUrl =
    `https://www.youtube.com/watch?v=${videoId}`;


  const referenceLyrics = lyrics.map(
    (line, index) => ({
      id: index,
      text: line.text.trim()
    })
  );


  const compactLyrics = referenceLyrics.map(
    line => [line.id, line.text]
  );


  const prompt = `
Align these reference lyrics to the actual
singing in the provided video's audio.

Input format: [id, text]

${JSON.stringify(compactLyrics)}

Return JSON:
{"a":[[id,start,end,uncertain]]}

Rules:
- Start and end are seconds from video beginning.
- Match actual sung words, not visuals.
- Ignore dialogue and instrumental sections.
- Include repeated occurrences.
- Preserve original IDs.
- Mark uncertain matches as true.
- Skip unmatched lines.
- Do not invent timestamps or output lyric text.
- Return chronological order.
- All timestamps must be within ${duration} seconds.
`;


  const startTime = Date.now();
console.log(
    `[Alignment] REQUEST | ${source}` +
    ` | Model: ${model}` +
    ` | Video: ${videoId}` +
    ` | Lines: ${lyrics.length}`
);

  const response = await ai.models.generateContent({

    model,

    contents: [

      {
        fileData: {
          fileUri: youtubeUrl
        },

        videoMetadata: {
          fps: 0.1
        }
      },

      {
        text: prompt
      }

    ],

    config: {

      responseMimeType: "application/json",

      temperature: 0.1,

      mediaResolution: "MEDIA_RESOLUTION_LOW",

      thinkingConfig: {
        thinkingLevel: "LOW"
      }

    }

  });


  // ==========================================
  // RESPONSE VALIDATION
  // ==========================================

  let validated;

  try {
    validated = parseGeminiAlignmentResponse(
      response.text,
      referenceLyrics,
      duration
    );
  } catch (error) {
    logApiError(
      "Alignment",
      `Gemini ${source} response`,
      error
    );
    throw error;
  }


  const processingTime = Date.now() - startTime;

  const coverage =
    (validated.quality.coverage * 100).toFixed(1);

  const tokens =
    response.usageMetadata?.totalTokenCount ?? "N/A";


  console.log(
    `[Alignment] SUCCESS | ${source} | ${(processingTime / 1000).toFixed(2)}s | Coverage: ${coverage}% | Tokens: ${tokens}`
  );


  // Preserve existing response format

  return {

    videoId,

    provider: "gemini",

    model,

    title: metadata.title || "",

    language: metadata.language || "unknown",

    duration,

    lyrics: validated.lyrics,

    quality: validated.quality,

    processingTime,

    tokenUsage: response.usageMetadata

  };

}


// ==========================================
// MAIN ALIGNMENT PROVIDER
// ==========================================

export async function alignWithGemini(input) {

  validateAlignmentInput(input);

  const primaryKey =
    process.env.GEMINI_AUDIO_API_KEY ||
    process.env.GEMINI_API_KEY;

  const fallbackKey =
    process.env.GEMINI_AUDIO_FALLBACK_API_KEY;

  const model =
    process.env.GEMINI_AUDIO_MODEL ||
    "gemini-4-hydrogen";


  if (!primaryKey) {
    throw new Error("Gemini API key missing");
  }


  // ==========================================
  // TRY PRIMARY
  // ==========================================

  try {

    return await primaryBreaker.execute(

      () => executeAlignment(
        input,
        primaryKey,
        model,
        "PRIMARY"
      )

    );

  } catch (error) {

   logApiError(
    "Alignment",
    "Gemini PRIMARY",
    error
);

    if (

      !fallbackKey ||

      fallbackKey === primaryKey ||

      !shouldUseFallback(error)

    ) {

      throw error;

    }

  }


  // ==========================================
  // TRY FALLBACK
  // ==========================================

  console.warn(
    "[Alignment] FALLBACK | Switching to backup"
  );

  const fallbackStartTime = Date.now();

  try {

    return await fallbackBreaker.execute(

      () => executeAlignment(
        input,
        fallbackKey,
        model,
        "FALLBACK"
      )

    );

  } catch (error) {

    const diagnostic = logApiError(
      "Alignment",
      "Gemini FALLBACK",
      error
    );

    console.error(
      `[Alignment] FALLBACK FAILED | Code: ${diagnostic.code}` +
      ` | Total: ${Date.now() - fallbackStartTime}ms`
    );

    throw error;

  }

}


// ==========================================
// CIRCUIT BREAKER MONITORING
// ==========================================

export function getAlignmentCircuitStatus() {

  return {

    primary: primaryBreaker.getStatus(),

    fallback: fallbackBreaker.getStatus()

  };

}
