import redis from "../config/redis.js";

const CACHE_VERSION = "v1";

// 30 days
const CACHE_TTL = 30 * 24 * 60 * 60;

// ==========================================
// GENERATE CACHE KEY
// ==========================================

function getCacheKey(videoId, language, model) {

  return `lb:transcription:${CACHE_VERSION}:${videoId}:${language}:${model}`;

}

// ==========================================
// VALIDATE TRANSCRIPTION
// ==========================================

function isValidTranscription(data, duration) {

  return (

    data &&

    Number.isFinite(data.duration) &&

    Math.abs(data.duration - duration) <= 3 &&

    Array.isArray(data.words) &&

    data.words.length > 0 &&

    Number.isInteger(data.totalChunks) &&

    data.totalChunks > 0 &&

    data.successfulChunks === data.totalChunks &&

    Array.isArray(data.failedChunks) &&

    data.failedChunks.length === 0 &&

    data.words.every(word =>

      typeof word.text === "string" &&

      word.text.trim() &&

      Number.isFinite(word.start) &&

      Number.isFinite(word.end) &&

      word.start >= 0 &&

      word.end > word.start &&

      word.end <= data.duration + 0.1

    )

  );

}

// ==========================================
// GET CACHED TRANSCRIPTION
// ==========================================

export async function getCachedTranscription({
  videoId,
  language,
  model,
  duration
}) {

  const key = getCacheKey(
    videoId,
    language,
    model
  );

  try {

    const cached = await redis.get(key);

    if (

      !cached ||

      cached.version !== CACHE_VERSION ||

      cached.videoId !== videoId ||

      cached.language !== language ||

      cached.model !== model ||

      !isValidTranscription(
        cached.transcription,
        duration
      )

    ) {

      console.log(
        `[Transcription Cache] MISS | ${videoId} | ${language}`
      );

      return null;

    }

    console.log(
      `[Transcription Cache] HIT | ${videoId} | ` +
      `${language} | ${cached.transcription.totalWords} words`
    );

    return cached.transcription;

  } catch (error) {

    console.warn(
      "[Transcription Cache] READ FAILED:",
      error.message
    );

    return null;

  }

}

// ==========================================
// SAVE TRANSCRIPTION
// ==========================================

export async function saveCachedTranscription({
  videoId,
  language,
  model,
  duration,
  transcription
}) {

  if (
    !isValidTranscription(
      transcription,
      duration
    )
  ) {

    console.warn(
      `[Transcription Cache] SAVE SKIPPED | ${videoId}`
    );

    return false;

  }

  const key = getCacheKey(
    videoId,
    language,
    model
  );

  try {

    const cacheData = {

      version: CACHE_VERSION,

      videoId,

      language,

      model,

      createdAt: new Date().toISOString(),

      // Store only data needed for alignment
      transcription: {

        duration: transcription.duration,

        totalChunks: transcription.totalChunks,

        successfulChunks:
          transcription.successfulChunks,

        failedChunks: [],

        totalWords: transcription.words.length,

        words: transcription.words

      }

    };

    await redis.set(
      key,
      cacheData,
      { ex: CACHE_TTL }
    );

    console.log(
      `[Transcription Cache] SAVED | ${videoId} | ` +
      `${transcription.words.length} words`
    );

    return true;

  } catch (error) {

    console.warn(
      "[Transcription Cache] SAVE FAILED:",
      error.message
    );

    return false;

  }

}