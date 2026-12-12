  import {
    transcribeVideoAudio
  } from "../services/audio-extraction.service.js";

  import {
    alignReferenceLyrics
  } from "../services/lyrics-alignment.service.js";

  import {
    validateAlignmentInput,
    validateAlignmentResponse
  } from "../services/alignment-validation.service.js";

  import {
  getCachedTranscription,
  saveCachedTranscription
} from "../services/transcription-cache.service.js";

  // ==========================================
  // LANGUAGE RESOLUTION
  // ==========================================

  function resolveLanguage(language) {
    const value = String(language || "")
      .trim()
      .toLowerCase();

    const languages = {
      malayalam: "ml-IN",
      ml: "ml-IN",
      "ml-in": "ml-IN",

      telugu: "te-IN",
      te: "te-IN",
      "te-in": "te-IN",

      tamil: "ta-IN",
      ta: "ta-IN",
      "ta-in": "ta-IN",

      hindi: "hi-IN",
      hi: "hi-IN",
      "hi-in": "hi-IN",

      kannada: "kn-IN",
      kn: "kn-IN",
      "kn-in": "kn-IN",

      english: "en-IN",
      en: "en-IN",
      "en-in": "en-IN",

      marathi: "mr-IN",
      mr: "mr-IN",
      "mr-in": "mr-IN",

      devanagari: "unknown",
    };

    return languages[value] || "unknown";
  }

  // ==========================================
  // MAIN SARVAM ALIGNMENT PROVIDER
  // ==========================================

  export async function alignWithSarvam(input) {
    validateAlignmentInput(input);

    const {
      videoId,
      duration,
      lyrics,
      metadata = {},
    } = input;

    const started = Date.now();

    const language = resolveLanguage(
      metadata.language
    );

    const model =
      process.env.SARVAM_AUDIO_MODEL ||
      "saaras:v4";

    console.log(
      `[Alignment] START | Sarvam | ${videoId}`
    );

    console.log(
      `[Alignment] Language: ${language}`
    );

    // ========================================
    // 1. PREPARE REFERENCE LYRICS
    // ========================================

    const referenceLyrics = lyrics.map(
      (line, id) => ({
        id,
        text: line.text.trim(),
        originalTime:
          line.start ??
          line.originalTime ??
          null,
      })
    );

    // ========================================
    // 2. TRANSCRIBE VIDEO AUDIO
    // ========================================

   // ========================================
// 2. CACHE-FIRST AUDIO TRANSCRIPTION
// ========================================

let transcription = await getCachedTranscription({
  videoId,
  language,
  model,
  duration
});

const transcriptionCacheHit =
  Boolean(transcription);

if (!transcription) {

  console.log(
    `[Alignment] Fresh transcription required | ${videoId}`
  );

  transcription = await transcribeVideoAudio({
    videoId,
    language,
    duration
  });

  // Reject incomplete transcription

  if (transcription.failedChunks.length > 0) {

    throw new Error(
      "One or more transcription chunks failed"
    );

  }

  // Save BEFORE running DP alignment

  await saveCachedTranscription({
    videoId,
    language,
    model,
    duration,
    transcription
  });

} else {

  console.log(
    "[Alignment] Audio extraction and Sarvam skipped"
  );

}

console.log(
  `[Alignment] TRANSCRIPTION READY | ` +
  `${transcription.totalWords} words | ` +
  `${transcription.successfulChunks}/${transcription.totalChunks} chunks | ` +
  `Cache: ${transcriptionCacheHit ? "HIT" : "MISS"}`
);

    // ========================================
    // 3. RUN TESTED V5 ALIGNMENT ENGINE
    // ========================================
 // ========================================
// 3. RUN TESTED V5 ALIGNMENT ENGINE
// ========================================

console.log("[DEBUG] Video ID:", videoId);

console.log("[DEBUG] Title:", metadata.title);

console.log("[DEBUG] Metadata language:", metadata.language);

console.log("[DEBUG] Resolved language:", language);

console.log(
  "[DEBUG] Reference lyrics:",
  referenceLyrics.slice(0, 10)
);

console.log(
  "[DEBUG] Recognized words:",
  transcription.words
    .slice(0, 40)
    .map(word => word.text)
    .join(" ")
);

console.log(
  "[DEBUG] Total reference lines:",
  referenceLyrics.length
);

console.log(
  "[DEBUG] Total recognized words:",
  transcription.words.length
);

const alignment = alignReferenceLyrics(
  referenceLyrics,
  transcription.words,
  duration
);
    console.log(
      `[Alignment] DP DONE | ` +
      `${alignment.stats.processingTimeMs}ms`
    );

 console.log(
  `[Alignment] QUALITY | ${videoId} | ` +
  `Reference: ${alignment.stats.totalLines} | ` +
  `Direct: ${alignment.stats.directMatches} | ` +
  `Recovered: ${alignment.stats.recovered} | ` +
  `Coverage: ${(alignment.stats.coverage * 100).toFixed(2)}%`
);

    // ========================================
    // 4. CONVERT TO EXISTING RESPONSE FORMAT
    // ========================================

    const response = {
      a: alignment.lyrics
        .filter(line =>
          line.status !== "unmatched" &&
          Number.isFinite(line.start) &&
          Number.isFinite(line.end) &&
          line.end > line.start
        )
        .map(line => [
          line.id,
          line.start,
          line.end,
          line.status === "recovered",
        ]),
    };

    // ========================================
    // 5. VALIDATE SYNCHRONIZATION
    // ========================================

    const validated = validateAlignmentResponse(
      response,
      referenceLyrics,
      duration
    );

    const processingTime =
      Date.now() - started;

    const coverage =
      (validated.quality.coverage * 100)
        .toFixed(2);

    console.log(
      `[Alignment] SUCCESS | SARVAM | ` +
      `${videoId} | ` +
      `Coverage: ${coverage}% | ` +
      `${(processingTime / 1000).toFixed(2)}s`
    );

    // ========================================
    // 6. RETURN EXISTING API RESPONSE FORMAT
    // ========================================

    return {
      videoId,

      provider: "sarvam",

      model,

      title: metadata.title || "",

      language,

      duration,

      lyrics: validated.lyrics,

      quality: {
        ...validated.quality,

        directMatches:
          alignment.stats.directMatches,

        recovered:
          alignment.stats.recovered,

        recognizedWords:
          transcription.totalWords,

        successfulChunks:
          transcription.successfulChunks,

        totalChunks:
          transcription.totalChunks,

        alignmentTimeMs:
          alignment.stats.processingTimeMs,
      },

      processingTime,
    };
  }