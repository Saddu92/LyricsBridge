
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
// 1. FALLBACK ELIGIBILITY
// ==========================================

function isFallbackEligible(error) {

  const status = Number(
    error.status || error.statusCode || error.code
  );

  const fallbackStatuses = [
    402, 408, 429, 500, 502, 503, 504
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


  // Execute provider chain

  if (input.length > 0) {

    for (const providerKey of providerChain) {

      const currentProvider = providers[providerKey];

      const providerStartTime = Date.now();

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

        break;

      } catch (error) {

        const status =
          error.status ||
          error.statusCode ||
          error.code ||
          error.name ||
          "Unknown";

        console.warn(
          `[Translation] FAILED | ${providerKey} | ${status} | ${Date.now() - providerStartTime}ms`
        );

        // Preserve independent provider testing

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

        console.warn(
          "[Translation] Checking next provider"
        );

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
    transliterateLyrics(translatedLyrics);


  // Final processing summary

  console.log(
    `[Translation] COMPLETE | Status: ${translationStatus} | Provider: ${provider} | Lines: ${translationMap.size} | Total: ${Date.now() - startTime}ms`
  );

  return {
    provider,
    translationStatus,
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
// 8. RESTORE CACHED TRANSLATION
// ==========================================

function restoreTranslation(lyrics, cached) {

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
// 9. CACHE-AWARE TRANSLATION SERVICE
// ==========================================

export async function translateLyrics(
  lyrics,
  metadata = {}
) {

  const mode =
    process.env.TRANSLATION_PROVIDER || "auto";


  // Bypass cache for independent provider tests

  if (mode !== "auto") {

    return executeTranslation(
      lyrics,
      metadata
    );

  }


  const key = generateCacheKey(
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
        }))

      )

    };

  }


  // Create a shared translation request

  const request = (async () => {

    const cached =
      await getCachedTranslation(key);

    if (isValidCache(cached, lyrics)) {

      const result = restoreTranslation(
        lyrics,
        cached
      );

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
        result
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
