
import { geminiTranslate } from
  "../providers/gemini.provider.js";

import { googleTranslate } from
  "../providers/googleTranslate.provider.js";

import { translateWithOpenRouter } from
  "../providers/openrouter.provider.js";

import { transliterateLyrics } from
  "./transliteration.services.js";

import {
  classifyApiError,
  logApiError
} from "../utils/api-error.js";

import {
  generateCacheKey,
  generateLegacyCacheKey,
  getCachedTranslationInvalidReason,
  getCachedTranslation,
  saveCachedTranslation
} from "./cache.services.js";


// ==========================================
// 1. FALLBACK ELIGIBILITY
// ==========================================

function isFallbackEligible(error) {

  const { code } = classifyApiError(error);

  return [
    "BILLING_LIMIT",
    "QUOTA_EXHAUSTED",
    "RATE_LIMITED",
    "INVALID_API_KEY",
    "ACCESS_DENIED",
    "MODEL_NOT_FOUND",
    "TIMEOUT",
    "NETWORK_ERROR",
    "PROVIDER_UNAVAILABLE",
    "INVALID_JSON",
    "AI_RESPONSE_INVALID",
    "MISSING_API_KEY"
  ].includes(code);

}


// ==========================================
// 2. VALIDATE TRANSLATION
// ==========================================

function validateTranslation(input, output) {

  if (
    !Array.isArray(output) ||
    output.some(line =>
      !line ||
      !Number.isInteger(line.id) ||
      typeof line.translation !== "string"
    )
  ) {
    const error = new Error("Incomplete translation received");
    error.code = "AI_RESPONSE_INVALID";
    throw error;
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
    const error = new Error("Incomplete translation received");
    error.code = "AI_RESPONSE_INVALID";
    throw error;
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

const providerLabels = {
  gemini: "Gemini",
  openrouter: "OpenRouter/Nemotron",
  google: "Google Translate"
};


// ==========================================
// 4. PROVIDER PRIORITY
// ==========================================

function getProviderChain(mode) {

  if (mode === "auto") {
    return ["gemini", "openrouter", "google"];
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

async function executeTranslation(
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

  const providerAttempts = [];


  // Execute provider chain

  if (input.length > 0) {

    for (
      let providerIndex = 0;
      providerIndex < providerChain.length;
      providerIndex++
    ) {

      const providerKey = providerChain[providerIndex];

      const currentProvider = providers[providerKey];

      const providerStartTime = Date.now();

      console.log(
        `[Translation Provider] START | ${providerLabels[providerKey]}`
      );

      try {

        const output =
          await currentProvider.translate(
            input,
            metadata
          );

        translationMap =
          validateTranslation(input, output);

        provider = providerKey;

        translationStatus = "success";

        providerAttempts.push({
          provider: providerLabels[providerKey],
          outcome: "success",
          code: null,
          httpStatus: null,
          durationMs: Date.now() - providerStartTime
        });

        console.log(
          `[Translation Provider] SUCCESS | ${providerLabels[providerKey]}` +
          ` | Lines: ${translationMap.size}` +
          ` | Total: ${Date.now() - providerStartTime}ms`
        );

        break;

      } catch (error) {

        const diagnostic = logApiError(
          "Translation Provider",
          providerLabels[providerKey],
          error
        );

        providerAttempts.push({
          provider: providerLabels[providerKey],
          outcome: "failed",
          code: diagnostic.code,
          httpStatus: diagnostic.status,
          durationMs: Date.now() - providerStartTime
        });

        if (error instanceof Error) {
          error.providerAttempts = providerAttempts;
        }

        // Preserve independent provider testing

        if (mode !== "auto") {
          throw error;
        }

        // Stop on non-recoverable errors

        if (!isFallbackEligible(error)) {

          console.error(
            `[Translation] STOP | ${providerLabels[providerKey]} | Code: ${diagnostic.code}`
          );

          throw error;

        }

        const nextProvider =
          providerChain[providerIndex + 1];

        if (nextProvider) {
          console.warn(
            `[Translation] FALLBACK | ${providerLabels[providerKey]} -> ${providerLabels[nextProvider]}` +
            ` | Code: ${diagnostic.code}` +
            ` | Failed after: ${Date.now() - providerStartTime}ms`
          );
        }

      }

    }

  }


  // Handle unavailable translation

  if (provider === "none") {

    console.warn(
      "[Translation] UNAVAILABLE | Using local transliteration"
    );

  }


  // Preserve original timestamps

  const translatedLyrics = lyrics.map(
    (line, index) => ({
      ...line,
      translation:
        translationMap.get(index) || ""
    })
  );


  // Local transliteration

  const finalLyrics =
    transliterateLyrics(translatedLyrics, metadata);


  // Final processing summary

  console.log(
    `[Translation] COMPLETE | Status: ${translationStatus} | Provider: ${provider} | Lines: ${translationMap.size} | Total: ${Date.now() - startTime}ms`
  );

  return {
    provider,
    translationStatus,
    providerAttempts,
    lyrics: finalLyrics
  };

}


// ==========================================
// 6. ACTIVE REQUEST DEDUPLICATION
// ==========================================

const activeRequests = new Map();


// ==========================================
// 7. VALIDATE CACHED TRANSLATION
// ==========================================

// ==========================================
// 8. RESTORE CACHED TRANSLATION
// ==========================================

function restoreTranslation(
  lyrics,
  cached,
  metadata = {}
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
      translatedLyrics,
      metadata
    )

  };

}


async function readValidCachedTranslation(
  key,
  lyrics,
  cacheClient
) {

  const {
    value: cached,
    readFailed
  } = await getCachedTranslation(key, cacheClient);

  const keyLabel = key.slice(-12);

  if (readFailed) {
    return {
      cached: null,
      readFailed: true
    };
  }

  if (!cached) {
    console.info(
      `[Translation Cache] MISS | Key: ${keyLabel}`
    );

    return {
      cached: null,
      readFailed: false
    };
  }

  const invalidReason =
    getCachedTranslationInvalidReason(cached, lyrics);

  if (invalidReason) {
    console.warn(
      `[Translation Cache] INVALID | Key: ${keyLabel} | Reason: ${invalidReason}`
    );

    return {
      cached: null,
      readFailed: false
    };
  }

  console.log(
    `[Translation Cache] HIT | Key: ${keyLabel} | Provider: ${cached.provider}`
  );

  return {
    cached,
    readFailed: false
  };

}


// ==========================================
// 9. CACHE-AWARE TRANSLATION SERVICE
// ==========================================

export async function translateLyrics(
  lyrics,
  metadata = {},
  { cacheClient } = {}
) {

  const mode =
    process.env.TRANSLATION_PROVIDER || "auto";


  // Use BYPASS_TRANSLATION_CACHE=true for explicit provider tests.
  // Provider selection alone must not disable production caching.

  if (
    process.env.BYPASS_TRANSLATION_CACHE === "true"
  ) {
    console.warn(
      `[Translation Cache] BYPASSED | Provider mode: ${mode}`
    );

    return executeTranslation(
      lyrics,
      metadata
    );

  }


  const key = generateCacheKey(
    lyrics,
    metadata
  );

  const legacyKey = generateLegacyCacheKey(
    lyrics,
    metadata
  );


  // Join an existing request

  if (activeRequests.has(key)) {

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
        })),
        metadata

      )

    };

  }


  // Create a shared translation request

  const request = (async () => {

    const primaryLookup =
      await readValidCachedTranslation(
        key,
        lyrics,
        cacheClient
      );

    let cached = primaryLookup.cached;

    let legacyCacheHit = false;

    if (
      !cached &&
      !primaryLookup.readFailed &&
      legacyKey !== key
    ) {
      const legacyLookup =
        await readValidCachedTranslation(
          legacyKey,
          lyrics,
          cacheClient
        );
      cached = legacyLookup.cached;
      legacyCacheHit = Boolean(cached);
    }

    if (cached) {

      const result = restoreTranslation(
        lyrics,
        cached,
        metadata
      );

      if (legacyCacheHit) {
        void saveCachedTranslation(
          key,
          result,
          cacheClient
        );
      }

      return result;

    }


    // Cache miss: execute AI provider chain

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
        result,
        cacheClient
      );

    }

    return {
      ...result,
      cached: false
    };

  })();


  activeRequests.set(key, request);

  try {

    return await request;

  } finally {

    activeRequests.delete(key);

  }

}
