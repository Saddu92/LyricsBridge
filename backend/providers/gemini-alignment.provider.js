
import { GoogleGenAI } from "@google/genai";

import { CircuitBreaker } from
  "../services/circuit-breaker.service.js";

import {
  validateAlignmentInput,
  validateAlignmentResponse
} from "../services/alignment-validation.service.js";


// ==========================================
// ERROR CLASSIFICATION
// ==========================================

function getErrorStatus(error) {

  return Number(
    error.status ||
    error.statusCode ||
    error.code
  );

}


function isQuotaOrBillingError(error) {

  const status = getErrorStatus(error);

  const message = String(
    error.message || ""
  ).toLowerCase();

  return (

    [402, 429].includes(status) ||

    /quota|resource_exhausted|rate.limit|credit|billing/
      .test(message)

  );

}


function isTemporaryFailure(error) {

  const status = getErrorStatus(error);

  const message = String(
    error.message || ""
  ).toLowerCase();

  return (

    [408, 500, 502, 503, 504].includes(status) ||

    error.name === "AbortError" ||

    error.name === "TimeoutError" ||

    message.includes("aborted") ||

    message.includes("timeout") ||

    message.includes("timed out") ||

    message.includes("fetch failed") ||

    message.includes("econnreset")

  );

}


function isAuthenticationFailure(error) {

  const status = getErrorStatus(error);

  const message = String(
    error.message || ""
  ).toLowerCase();

  return (

    status === 401 ||

    message.includes("api_key_invalid") ||

    message.includes("api key not valid") ||

    message.includes("unauthenticated")

  );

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

  if (!response.text) {
    throw new Error("Empty Gemini response");
  }


  const parsed = JSON.parse(response.text);


  const validated = validateAlignmentResponse(
    parsed,
    referenceLyrics,
    duration
  );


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

  const primaryStartTime = Date.now();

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

    console.warn(
      `[Alignment] FAILED | PRIMARY | ${error.code || error.status || error.name} | ${Date.now() - primaryStartTime}ms`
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

    console.warn(
      `[Alignment] FAILED | FALLBACK | ${error.code || error.status || error.name} | ${Date.now() - fallbackStartTime}ms`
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
