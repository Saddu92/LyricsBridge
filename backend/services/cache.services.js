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

      return null;

    }

    return cached;

  } catch (error) {

    console.warn(
      "[Translation Cache] READ FAILED:",
      error.name
    );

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

  } catch (error) {

    console.warn(
      "[Translation Cache] WRITE FAILED:",
      error.name
    );

  }

}