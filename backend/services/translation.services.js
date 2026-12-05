import { geminiTranslate } from
  "../providers/gemini.provider.js";

import { googleTranslate } from
  "../providers/googleTranslate.provider.js";

import { translateWithOpenRouter } from
  "../providers/openrouter.provider.js";

import { transliterateLyrics } from
  "./transliteration.services.js";

  import {

  generateCacheKey,

  getCachedTranslation,

  saveCachedTranslation

} from "./cache.services.js";

// ==========================================
// 1. CHECK FALLBACK ELIGIBILITY
// ==========================================

function isFallbackEligible(error) {

  const status = Number(
    error.status || error.statusCode || error.code
  );

  const fallbackStatuses = [
    402, // Credits exhausted
    408, // Request timeout
    429, // Rate limit exceeded
    500, // Internal server error
    502, // Bad gateway
    503, // Service unavailable
    504  // Gateway timeout
  ];

  return (
    fallbackStatuses.includes(status) ||

    error.name === "TimeoutError" ||

    error.name === "AbortError" ||

    error.message === "Incomplete translation received"
  );
}


// ==========================================
// 2. VALIDATE TRANSLATION
// ==========================================

function validateTranslation(input, output) {

  if (!Array.isArray(output)) {
    throw new Error("Incomplete translation received");
  }

  const translationMap = new Map(
    output.map(line => [
      line.id,
      line.translation
    ])
  );

  const valid =

    output.length === input.length &&

    translationMap.size === input.length &&

    input.every(line =>
      typeof translationMap.get(line.id) === "string" &&
      translationMap.get(line.id).trim() !== ""
    );

  if (!valid) {
    throw new Error("Incomplete translation received");
  }

  return translationMap;
}


// ==========================================
// 3. PROVIDER REGISTRY
// ==========================================

const providers = {

  gemini: {

    name: "Gemini AI",

    translate: (input) =>
      geminiTranslate(input)

  },

  openrouter: {

    name: "OpenRouter - NVIDIA Nemotron",

    translate: (input, metadata) =>
      translateWithOpenRouter(input, metadata)

  },

  google: {

    name: "Google Cloud Translation",

    translate: (input) =>
      googleTranslate(input)

  }

};


// ==========================================
// 4. PROVIDER PRIORITY
// ==========================================

function getProviderChain(mode) {

  if (mode === "auto") {

    return [
      "gemini",
      "openrouter",
      "google"
    ];

  }

  if (Object.hasOwn(providers, mode)) {

    return [mode];

  }

  throw new Error(
    `Invalid TRANSLATION_PROVIDER: ${mode}`
  );

}


// ==========================================
// 5. MAIN TRANSLATION FUNCTION
// ==========================================

 async function executeTranslation (
  lyrics,
  metadata = {}
) {

  const startTime = Date.now();

  const input = lyrics
    .map((line, index) => ({
      id: index,
      text: line.text
    }))
    .filter(line => line.text.trim() !== "");

  const mode =
    process.env.TRANSLATION_PROVIDER || "auto";

  const providerChain = getProviderChain(mode);

  let translationMap = new Map();

  let provider = "none";

  let translationStatus = "unavailable";

  const failedProviders = [];


  console.log("\n================================");
  console.log("[LyricBridge] Translation started");
  console.log("[LyricBridge] Mode:", mode);
  console.log("[LyricBridge] Total lines:", input.length);
  console.log(
    "[LyricBridge] Provider chain:",
    providerChain.join(" -> ")
  );
  console.log("================================");


  // ==========================================
  // 6. EXECUTE PROVIDER CHAIN
  // ==========================================

  if (input.length > 0) {

    for (const providerKey of providerChain) {

      const currentProvider = providers[providerKey];

      const providerStartTime = Date.now();

      try {

        console.log(
          `\n[Translation] Trying ${currentProvider.name}`
        );

        if (providerKey === "gemini") {

          console.log(
            "[Gemini] Model:",
            process.env.GEMINI_MODEL
          );

        }

        if (providerKey === "openrouter") {

          console.log(
            "[OpenRouter] Model:",
            process.env.OPENROUTER_MODEL
          );

        }


        // Request translation

        const output =
          await currentProvider.translate(
            input,
            metadata
          );


        // Validate before accepting

        translationMap =
          validateTranslation(input, output);


        // Successful provider

        provider = providerKey;

        translationStatus = "success";

        console.log(
          `[${currentProvider.name}] Translation successful`
        );

        console.log(
          `[${currentProvider.name}] Processing time:`,
          Date.now() - providerStartTime,
          "ms"
        );


        // Stop trying other providers

        break;

      } catch (error) {

        const status =
          error.status ||
          error.statusCode ||
          error.code ||
          "Unknown";

        failedProviders.push({

          provider: providerKey,

          status,

          reason: error.message

        });

        console.error(
          `[${currentProvider.name}] Translation failed`
        );

        console.error(
          "[Translation] Error status:",
          status
        );

        console.error(
          "[Translation] Reason:",
          error.message
        );


        // Independent testing mode:
        // Do not hide provider errors

        if (mode !== "auto") {

          throw error;

        }


        // Stop on non-recoverable errors

        if (!isFallbackEligible(error)) {

          console.error(
            "[Translation] Fallback not permitted"
          );

          throw error;

        }


        // Move to the next provider

        console.warn(
          "[Fallback] Trying next available provider"
        );

      }

    }

  }


  // ==========================================
  // 7. HANDLE ALL PROVIDERS FAILING
  // ==========================================

  if (provider === "none") {

    console.warn(
      "[Translation] No translation provider succeeded"
    );

    console.warn(
      "[Translation] Continuing with local transliteration"
    );

  }


  // ==========================================
  // 8. PRESERVE ORIGINAL TIMESTAMPS
  // ==========================================

  const translatedLyrics = lyrics.map(
    (line, index) => ({

      ...line,

      translation:
        translationMap.get(index) || ""

    })
  );


  // ==========================================
  // 9. LOCAL TRANSLITERATION
  // ==========================================

  const finalLyrics =
    transliterateLyrics(translatedLyrics);

  console.log(
    "[Translation] Transliteration completed"
  );


  // ==========================================
  // 10. FINAL TRANSLATION REPORT
  // ==========================================

  console.log("\n================================");

  console.log(
    "[Translation] FINAL PROVIDER:",
    provider.toUpperCase()
  );

  console.log(
    "[Translation] Status:",
    translationStatus
  );

  console.log(
    "[Translation] Total processing time:",
    Date.now() - startTime,
    "ms"
  );

  console.log(
    "[Translation] Total translated lines:",
    translationMap.size
  );

  console.log(
    "[Translation] Failed providers:",
    failedProviders.length
  );

  console.log("================================");


  // Show failed providers

  if (failedProviders.length > 0) {

    console.table(failedProviders);

  }


  // ==========================================
  // 11. DEBUG TRANSLATION QUALITY
  // ==========================================

  if (process.env.DEBUG_TRANSLATION === "true") {

    console.table(

      finalLyrics
        .filter(line => line.text.trim())
        .slice(0, 10)
        .map(line => ({

          Time: line.start,

          Original: line.text,

          Romanized: line.transliteration,

          English: line.translation

        }))

    );

  }


  // ==========================================
  // 12. RETURN FINAL RESULT
  // ==========================================

  return {

    provider,

    translationStatus,

    lyrics: finalLyrics

  };

}

const activeRequests = new Map();


// ==========================================
// VALIDATE CACHED TRANSLATION
// ==========================================

function isValidCache(cached, lyrics) {

  return (

    cached &&

    ["gemini", "openrouter", "google"]
      .includes(cached.provider) &&

    Array.isArray(cached.translations) &&

    cached.translations.length === lyrics.length &&

    lyrics.every((line, index) => {

      const translation =
        cached.translations[index];

      return (

        typeof translation === "string" &&

        (
          line.text.trim() === "" ||
          translation.trim() !== ""
        )

      );

    })

  );

}


// ==========================================
// RESTORE TRANSLATION WITH CURRENT TIMESTAMPS
// ==========================================

function restoreTranslation(
  lyrics,
  cached
) {

  const translatedLyrics = lyrics.map(
    (line, index) => ({

      ...line,

      translation:
        cached.translations[index] || ""

    })
  );

  return {

    provider: cached.provider,

    translationStatus: "success",

    cached: true,

    lyrics: transliterateLyrics(
      translatedLyrics
    )

  };

}


// ==========================================
// CACHE-AWARE TRANSLATION SERVICE
// ==========================================

export async function translateLyrics(
  lyrics,
  metadata = {}
) {

  const mode =
    process.env.TRANSLATION_PROVIDER || "auto";


  // Bypass caching for independent provider tests

  if (mode !== "auto") {

    console.log(
      "[Cache] Bypassed for testing mode"
    );

    return executeTranslation(
      lyrics,
      metadata
    );

  }


  // Generate unique cache key

  const key = generateCacheKey(
    lyrics,
    metadata
  );


  // Check for an existing active request

  if (activeRequests.has(key)) {

    console.log(
      "[Deduplication] Joining active request"
    );

    const result =
      await activeRequests.get(key);

    return {

      ...result,

      deduplicated: true,

      lyrics: transliterateLyrics(

        lyrics.map((line, index) => ({

          ...line,

          translation:
            result.lyrics[index].translation

        }))

      )

    };

  }


  // Create a shared translation request

  const request = (async () => {

    // Check Redis cache

    const cached =
      await getCachedTranslation(key);


    if (isValidCache(cached, lyrics)) {

      console.log(
        "[Translation] Using cached translation"
      );

      return restoreTranslation(
        lyrics,
        cached
      );

    }


    // Cache miss: execute AI provider chain

    console.log(
      "[Translation] New translation required"
    );

    const result =
      await executeTranslation(
        lyrics,
        metadata
      );


    // Save successful translation

    if (
      result.translationStatus === "success"
    ) {

      await saveCachedTranslation(
        key,
        result
      );

    }

    return {

      ...result,

      cached: false

    };

  })();


  // Register shared Promise

  activeRequests.set(key, request);


  try {

    return await request;

  } finally {

    // Always remove completed or failed requests

    activeRequests.delete(key);

  }

}