import redis from "../config/redis.js";

// ==========================================
// CACHE CONFIGURATION
// ==========================================

const SYNC_CACHE_VERSION = "v2-sarvam";

const SYNC_CACHE_TTL = 30 * 24 * 60 * 60;


// ==========================================
// VALIDATE VIDEO ID
// ==========================================

function isValidVideoId(videoId) {

  return (
    typeof videoId === "string" &&
    /^[a-zA-Z0-9_-]{11}$/.test(videoId)
  );

}


// ==========================================
// GENERATE CACHE KEY
// ==========================================

export function generateSyncCacheKey(videoId) {

  if (!isValidVideoId(videoId)) {

    throw new Error("Invalid YouTube video ID");

  }

  return `lb:sync:${SYNC_CACHE_VERSION}:${videoId}`;

}


// ==========================================
// VALIDATE SYNCHRONIZED LYRICS
// ==========================================

function isValidSyncedLyrics(lyrics, duration) {

  if (
    !Array.isArray(lyrics) ||
    lyrics.length === 0 ||
    !Number.isFinite(duration) ||
    duration <= 0
  ) {

    return false;

  }

  let previousEnd = 0;

  for (const line of lyrics) {

    if (
      !line ||
      typeof line.text !== "string" ||
      !line.text.trim() ||

      !Number.isFinite(line.start) ||
      !Number.isFinite(line.end) ||

      line.start < 0 ||
      line.end <= line.start ||

      line.start < previousEnd ||
      line.end > duration
    ) {

      return false;

    }

    previousEnd = line.end;

  }

  return true;

}


// ==========================================
// VALIDATE CACHE DATA
// ==========================================

function isValidSyncCache(data, videoId) {

  return (

    data &&

    data.version === SYNC_CACHE_VERSION &&

    data.videoId === videoId &&

    data.provider === "sarvam" &&

    isValidSyncedLyrics(
      data.lyrics,
      data.duration
    )

  );

}


// ==========================================
// GET CACHED SYNCHRONIZATION
// ==========================================
export async function getCachedSync(videoId) {

  const key = generateSyncCacheKey(videoId);

  try {

    const cached = await redis.get(key);

    if (!cached) {

      return null;

    }

    if (!isValidSyncCache(cached, videoId)) {

      console.warn(
        `[Sync Cache] INVALID | ${videoId}`
      );

      return null;

    }

    return cached;

  } catch (error) {

    console.warn(
      `[Sync Cache] READ FAILED | ${videoId} | ${error.name}`
    );

    return null;

  }

}

// ==========================================
// SAVE SYNCHRONIZED LYRICS
// ==========================================

export async function saveCachedSync(
  videoId,
  result
) {

  const key = generateSyncCacheKey(videoId);

  const cacheData = {

    version: SYNC_CACHE_VERSION,

    videoId,

    provider: result.provider,

    model: result.model || "unknown",

    title: result.title || "",

    language: result.language || "unknown",

    duration: result.duration,

    lyrics: result.lyrics,
    quality: result.quality,

processingTime: result.processingTime,

createdAt: Date.now()

  

  };

  if (!isValidSyncCache(cacheData, videoId)) {

    console.warn(
      `[Sync Cache] INVALID RESULT | ${videoId}`
    );

    return false;

  }

  try {

    await redis.set(
      key,
      cacheData,
      { ex: SYNC_CACHE_TTL }
    );

    return true;

  } catch (error) {

    console.warn(
      `[Sync Cache] WRITE FAILED | ${videoId} | ${error.name}`
    );

    return false;

  }

}


// ==========================================
// DELETE CACHED SYNCHRONIZATION
// ==========================================

export async function deleteCachedSync(videoId) {

  const key = generateSyncCacheKey(videoId);

  try {

    await redis.del(key);

    return true;

  } catch (error) {

    console.warn(
      "[Sync Cache] Delete failed:",
      error.message
    );

    return false;

  }

}