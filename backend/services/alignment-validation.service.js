// ==========================================
// VALIDATE ALIGNMENT INPUT
// ==========================================

export function validateAlignmentInput({
  videoId,
  lyrics,
  duration
}) {

  if (
    typeof videoId !== "string" ||
    !/^[a-zA-Z0-9_-]{11}$/.test(videoId)
  ) {
    throw new Error("Invalid YouTube video ID");
  }

  if (
    !Number.isFinite(duration) ||
    duration <= 0
  ) {
    throw new Error("Invalid video duration");
  }

  if (
    !Array.isArray(lyrics) ||
    !lyrics.length
  ) {
    throw new Error("Reference lyrics required");
  }

  if (lyrics.length > 500) {
    throw new Error("Too many reference lyrics");
  }

  for (const line of lyrics) {

    if (
      !line ||
      typeof line.text !== "string" ||
      !line.text.trim()
    ) {
      throw new Error("Invalid reference lyric");
    }

  }

}


// ==========================================
// VALIDATE GEMINI ALIGNMENT RESPONSE
// ==========================================

export function validateAlignmentResponse(
  response,
  referenceLyrics,
  duration
) {

  if (
    !response ||
    !Array.isArray(response.a) ||
    !response.a.length
  ) {
    throw new Error("Empty alignment response");
  }

  const lyricsMap = new Map(
    referenceLyrics.map(line => [
      line.id,
      line.text
    ])
  );

  const matchedIds = new Set();

  const synchronizedLyrics = [];

  for (const entry of response.a) {

    if (
      !Array.isArray(entry) ||
      entry.length !== 4
    ) {
      throw new Error("Invalid alignment format");
    }

    const [id, start, end, uncertain] = entry;
    if (matchedIds.has(id)) {
  throw new Error("Duplicate lyric ID");
}

    if (!lyricsMap.has(id)) {
      throw new Error("Unknown lyric ID");
    }

    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start < 0 ||
      end <= start ||
      end > duration
    ) {
      throw new Error("Invalid alignment timestamp");
    }

    if (typeof uncertain !== "boolean") {
      throw new Error("Invalid uncertainty flag");
    }

    matchedIds.add(id);

    synchronizedLyrics.push({
      start,
      end,
      text: lyricsMap.get(id),
      uncertain
    });

  }

  synchronizedLyrics.sort(
    (a, b) => a.start - b.start
  );


  // Reject overlapping subtitles

  for (
    let i = 1;
    i < synchronizedLyrics.length;
    i++
  ) {

    if (
      synchronizedLyrics[i].start <
      synchronizedLyrics[i - 1].end
    ) {
      throw new Error("Overlapping lyric timestamps");
    }

  }


  // Calculate reference coverage

  const coverage =
    matchedIds.size / referenceLyrics.length;

  const uncertainLines =
    synchronizedLyrics.filter(
      line => line.uncertain
    ).length;

  const uncertainRatio =
    uncertainLines / synchronizedLyrics.length;


  // Initial experimental quality thresholds

if (coverage < 0.55) {

  const error = new Error(
    `Insufficient lyric coverage: ` +
    `${matchedIds.size}/${referenceLyrics.length} lines ` +
    `(${(coverage * 100).toFixed(2)}%, required 65%)`
  );

  error.code = "LOW_ALIGNMENT_COVERAGE";

  throw error;
}

  if (uncertainRatio > 0.2) {
    throw new Error("Too many uncertain lyrics");
  }

  return {

    lyrics: synchronizedLyrics,

    quality: {

      referenceLines: referenceLyrics.length,

      matchedReferenceLines: matchedIds.size,

      alignedLines: synchronizedLyrics.length,

      coverage,

      uncertainLines,

      uncertainRatio

    }

  };

}