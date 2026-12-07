import { createHash } from "node:crypto";
import redis from "../config/redis.js";


// ==========================================
// CACHE CONFIGURATION
// ==========================================

const CACHE_VERSION = "v1";

const AI_CACHE_TTL = 30 * 24 * 60 * 60;

const GOOGLE_CACHE_TTL = 24 * 60 * 60;


// ==========================================
// GENERATE CACHE KEY
// ==========================================

function createCacheKey(
  lyrics,
  metadata,
  normalizeLyrics
) {

  const content = JSON.stringify({

    version: CACHE_VERSION,

    targetLanguage: "en",

    title: metadata.title || "",

    artist: metadata.artist || "",

    language: metadata.language || "",

    lyrics: lyrics.map(line => {
      if (!normalizeLyrics) {
        return line.text;
      }

      return line.text
        .normalize("NFKC")
        .replace(/\s+/gu, " ")
        .trim();
    })

  });

  const hash = createHash("sha256")
    .update(content)
    .digest("hex");

  return `lb:translation:${CACHE_VERSION}:${hash}`;

}

export function generateCacheKey(lyrics, metadata = {}) {
  return createCacheKey(lyrics, metadata, true);
}

export function generateLegacyCacheKey(lyrics, metadata = {}) {
  return createCacheKey(lyrics, metadata, false);
}


// ==========================================
// GET CACHED TRANSLATION
// ==========================================
export async function getCachedTranslation(
  key,
  redisClient = redis
) {

  try {

    const cached = await redisClient.get(key);
    return {
      value: cached || null,
      readFailed: false
    };

  } catch (error) {

    console.warn(
      `[Translation Cache] READ FAILED | Key: ${key.slice(-12)} | Error: ${error.name}`
    );

    return {
      value: null,
      readFailed: true
    };

  }

}


// ==========================================
// VALIDATE CACHED TRANSLATION
// ==========================================

export function getCachedTranslationInvalidReason(
  cached,
  lyrics
) {

  if (!cached || typeof cached !== "object") {
    return "missing or invalid cache value";
  }

  if (
    !["gemini", "openrouter", "google"]
      .includes(cached.provider)
  ) {
    return "unsupported provider";
  }

  if (!Array.isArray(cached.translations)) {
    return "translations are not an array";
  }

  if (cached.translations.length !== lyrics.length) {
    return "line count mismatch";
  }

  for (let index = 0; index < lyrics.length; index++) {
    const translation = cached.translations[index];

    if (typeof translation !== "string") {
      return `invalid translation type at line ${index}`;
    }

    if (
      lyrics[index].text.trim() &&
      !translation.trim()
    ) {
      return `empty translation at line ${index}`;
    }
  }

  return null;

}


// ==========================================
// SAVE TRANSLATION
// ==========================================

export async function saveCachedTranslation(
  key,
  result,
  redisClient = redis
) {

  if (
    result.provider === "none" ||
    result.translationStatus !== "success"
  ) {

    console.info(
      `[Translation Cache] SAVE SKIPPED | Key: ${key.slice(-12)} | Status: ${result.translationStatus}`
    );

    return false;

  }

  const ttl =
    result.provider === "google"
      ? GOOGLE_CACHE_TTL
      : AI_CACHE_TTL;

  const cacheData = {

    provider: result.provider,

    translations: result.lyrics.map(
      line => line.translation
    ),

    createdAt: Date.now()

  };

  try {

    await redisClient.set(
      key,
      cacheData,
      { ex: ttl }
    );
    console.log(
      `[Translation Cache] SAVE | Key: ${key.slice(-12)}` +
      ` | Provider: ${result.provider}` +
      ` | Lines: ${result.lyrics.length}` +
      ` | TTL: ${ttl / 86400} days`
    );

    return true;

  } catch (error) {

    console.warn(
      `[Translation Cache] SAVE FAILED | Key: ${key.slice(-12)} | Error: ${error.name}`
    );

    return false;

  }

}