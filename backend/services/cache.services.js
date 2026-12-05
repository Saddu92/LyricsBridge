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

export function generateCacheKey(
  lyrics,
  metadata = {}
) {

  const content = JSON.stringify({

    version: CACHE_VERSION,

    targetLanguage: "en",

    title: metadata.title || "",

    artist: metadata.artist || "",

    language: metadata.language || "",

    lyrics: lyrics.map(line => line.text)

  });

  const hash = createHash("sha256")
    .update(content)
    .digest("hex");

  return `lb:translation:${CACHE_VERSION}:${hash}`;

}


// ==========================================
// GET CACHED TRANSLATION
// ==========================================

export async function getCachedTranslation(key) {

  try {

    const cached = await redis.get(key);

    if (!cached) {

      console.log("[Cache] MISS");

      return null;

    }

    console.log("[Cache] HIT");

    console.log(
      "[Cache] Original provider:",
      cached.provider
    );

    return cached;

  } catch (error) {

    console.warn(
      "[Cache] Read failed:",
      error.message
    );

    // Redis failure should not stop translation

    return null;

  }

}


// ==========================================
// SAVE TRANSLATION
// ==========================================

export async function saveCachedTranslation(
  key,
  result
) {

  if (
    result.provider === "none" ||
    result.translationStatus !== "success"
  ) {

    console.warn(
      "[Cache] Unsuccessful translation not cached"
    );

    return;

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

    await redis.set(
      key,
      cacheData,
      { ex: ttl }
    );

    console.log(
      "[Cache] Translation saved successfully"
    );

    console.log(
      "[Cache] Provider:",
      result.provider
    );

    console.log(
      "[Cache] TTL:",
      ttl,
      "seconds"
    );

  } catch (error) {

    console.warn(
      "[Cache] Write failed:",
      error.message
    );

  }

}