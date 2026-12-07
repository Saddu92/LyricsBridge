const LYRICS_CONFIG = Object.freeze({
    SYNC_TOLERANCE: 3,
    MAX_PARTIAL_DURATION_DIFF: 30,
    MAX_EXACT_DURATION_DIFF: 60,
    MIN_PARTIAL_TITLE_LENGTH: 5,
    MAX_TIMESTAMP_OVERFLOW: 3,
    EARLY_END_THRESHOLD: 30,
    MIN_COVERAGE: 0.85
});




// ==========================================
// 1. CLEAN YOUTUBE TITLE
// ==========================================

function cleanSongTitle(title) {

  return title
    .replace(/ - YouTube$/i, "")
    .replace(/\([^)]*\)/g, "")
    .replace(/\[[^\]]*\]/g, "")
    .split("|")[0]
    .replace(
      /\b(official|video|lyric|lyrics|audio|song|hd|4k)\b/gi,
      ""
    )
    .replace(/\s*-\s*$/g, "")
    .replace(/\s+/g, " ")
    .trim();

}


// ==========================================
// 2. PARSE LRC TIMESTAMPS
// ==========================================

function parseLRC(lrc, duration) {

  if (!lrc) return [];

  const parsed = [];

  const lines = lrc.split("\n");

  for (const line of lines) {

    const pattern =
      /\[(\d+):(\d+(?:\.\d+)?)\]/g;

    const matches = [...line.matchAll(pattern)];

    if (!matches.length) continue;

    const text = line.replace(pattern, "").trim();

    for (const match of matches) {

      const minutes = Number(match[1]);

      const seconds = Number(match[2]);

      const start = minutes * 60 + seconds;

      parsed.push({
        start,
        text
      });

    }

  }

  parsed.sort((a, b) => a.start - b.start);

  return parsed

    .map((line, index) => ({

      start: line.start,

      end:
        parsed[index + 1]?.start ??
        (
          Number.isFinite(duration)
            ? Math.max(line.start, duration)
            : line.start + 5
        ),

      text: line.text

    }))

    .filter(line =>

      line.text &&

      line.start >= 0 &&

      line.end > line.start &&

      (
        !Number.isFinite(duration) ||
        line.end <= duration
      )

    );

}


// ==========================================
// 3. GENERATE LRCLIB SEARCH QUERIES
// ==========================================

function generateSearchQueries(title) {

  const queries = new Set();

  const rawTitle = title
    .replace(/ - YouTube$/i, "")
    .trim();

  const mainTitle = rawTitle
    .split(/[|｜]/)[0]
    .trim();


  function addQuery(value) {

    const query = value
      .replace(/\s+/g, " ")
      .replace(/^[-–—:\s]+|[-–—:\s]+$/g, "")
      .trim();

    if (query.length >= 3) {
      queries.add(query);
    }

  }


  function extractSongName(value) {

    return value

      .replace(/\([^)]*\)/g, "")

      .replace(/\[[^\]]*\]/g, "")

      .split(
        /\b(?:music\s+video|music\s+song|full\s+song|full\s+video|official|full|lyrical|lyrics|lyric|video|audio|teaser|promo|trailer|4k|hd)\b/i
      )[0]

      .replace(
        /\b(Tamil|Telugu|Malayalam|Kannada|Hindi)\b/gi,
        ""
      )

      .replace(
        /\b(?:music|song|version)\s*$/gi,
        ""
      )

      .replace(/[-–—:\s]+$/g, "")

      .replace(/\s+/g, " ")

      .trim();

  }


  const parts = mainTitle.split(/\s+[-–—]\s+/);

  addQuery(extractSongName(mainTitle));

  const titleWords = extractSongName(mainTitle)
    .split(/\s+/)
    .filter(Boolean);

  if (titleWords.length > 3) {
    addQuery(titleWords.slice(0, 3).join(" "));
  }

  for (const part of parts) {

    addQuery(extractSongName(part));

  }

  addQuery(cleanSongTitle(rawTitle));

  addQuery(mainTitle);

  const result = [...queries].slice(0, 6);
  return result;

}


// ==========================================
// 4. DETECT EXPECTED LANGUAGE
// ==========================================

function detectExpectedLanguage(title) {

  const languages = [
    "Tamil",
    "Telugu",
    "Malayalam",
    "Kannada",
    "Hindi"
  ];

  const matches = languages.filter(language =>

    new RegExp(
      `\\b${language}\\b`,
      "i"
    ).test(title)

  );

  if (matches.length === 1) {

    return matches[0].toLowerCase();

  }

  return null;

}


// ==========================================
// 5. DETECT LYRICS LANGUAGE
// ==========================================

function detectLyricsLanguage(text = "") {

  const scripts = {

    tamil: /[\u0B80-\u0BFF]/g,

    telugu: /[\u0C00-\u0C7F]/g,

    kannada: /[\u0C80-\u0CFF]/g,

    malayalam: /[\u0D00-\u0D7F]/g,

    devanagari: /[\u0900-\u097F]/g

  };

  const counts = Object.entries(scripts)

    .map(([language, pattern]) => ({

      language,

      count: (text.match(pattern) || []).length

    }))

    .sort((a, b) => b.count - a.count);


  const total = counts.reduce(
    (sum, item) => sum + item.count,
    0
  );

  if (

    !counts[0] ||

    counts[0].count < 10 ||

    counts[0].count / total < 0.8

  ) {

    return null;

  }

  return counts[0].language;

}


// ==========================================
// 6. NORMALIZE TRACK NAME
// ==========================================

function normalizeTrackName(text = "") {
    return String(text)
        .normalize("NFKC")
        .toLowerCase()
        .replace(/\([^)]*\)/g, "")
        .replace(/\[[^\]]*\]/g, "")
        .replace(/[^\p{L}\p{N}\p{M}]/gu, "");
}

function getRawTimestamps(lrc = "") {

    return [...(lrc || "").matchAll(
        /\[(\d+):(\d+(?:\.\d+)?)\]/g
    )]
    .map(match =>
        Number(match[1]) * 60 + Number(match[2])
    )
    .sort((a, b) => a - b);
}


function hasConflictingDurations(selected, candidates) {

    const timestamps = getRawTimestamps(
        selected.syncedLyrics
    );

    if (!timestamps.length) return false;

    const signature = timestamps.join(",");

    const selectedName = normalizeTrackName(
        selected.trackName || selected.name
    );

    return candidates.some(track => {

        if (track.id === selected.id) return false;

        const name = normalizeTrackName(
            track.trackName || track.name
        );

        if (name !== selectedName) return false;

        if (!track.syncedLyrics?.trim()) return false;

        const difference = Math.abs(
            Number(track.duration) -
            Number(selected.duration)
        );

        if (!Number.isFinite(difference) ||
            difference <= LYRICS_CONFIG.SYNC_TOLERANCE) {
            return false;
        }

        return getRawTimestamps(
            track.syncedLyrics
        ).join(",") === signature;
    });
}


// ==========================================
// 7. SELECT BEST MATCHING TRACK
// ==========================================

function selectIntelligentTrack(
    results,
    query,
    duration,
    videoTitle = ""
) {

    if (!Array.isArray(results)) return null;

    if (!Number.isFinite(duration) || duration <= 0) {
        return null;
    }

    const normalizedQuery = normalizeTrackName(query);

    if (!normalizedQuery) return null;

    const expectedLanguage =
        detectExpectedLanguage(videoTitle);

    const candidates = [];

    for (const track of results) {

        const hasSync = Boolean(
            track.syncedLyrics?.trim()
        );

        const hasPlain = Boolean(
            track.plainLyrics?.trim()
        );

        if (!hasSync && !hasPlain) continue;

        // 1. Match song name

        const name = normalizeTrackName(
            track.trackName || track.name
        );

        if (!name) continue;

        const exactMatch = name === normalizedQuery;

        const partialMatch =
            name.length >=
                LYRICS_CONFIG.MIN_PARTIAL_TITLE_LENGTH &&

            normalizedQuery.length >=
                LYRICS_CONFIG.MIN_PARTIAL_TITLE_LENGTH &&

            (
                name.includes(normalizedQuery) ||
                normalizedQuery.includes(name)
            );

        if (!exactMatch && !partialMatch) continue;

        // 2. Validate language

        const detectedLanguage =
            detectLyricsLanguage(
                track.plainLyrics ||
                track.syncedLyrics ||
                ""
            ) ||
            detectExpectedLanguage(
                `${track.trackName} ${track.albumName}`
            );

        const languageMismatch =
            expectedLanguage &&
            detectedLanguage &&
            detectedLanguage !== "devanagari" &&
            expectedLanguage !== detectedLanguage;

        if (languageMismatch) continue;

        // 3. Validate duration

        const trackDuration = Number(track.duration);

        const validDuration =
            Number.isFinite(trackDuration) &&
            trackDuration > 0;

        const difference = validDuration
            ? Math.abs(trackDuration - duration)
            : Infinity;

        const maxDifference = exactMatch
            ? LYRICS_CONFIG.MAX_EXACT_DURATION_DIFF
            : LYRICS_CONFIG.MAX_PARTIAL_DURATION_DIFF;

        if (validDuration && difference > maxDifference) {
            continue;
        }

        // Unknown duration: only accept exact title
        if (!validDuration && !exactMatch) continue;

        candidates.push({
            track,
            exactMatch,
            hasSync,
            difference,
            languageMatch: Boolean(
                expectedLanguage &&
                detectedLanguage === expectedLanguage
            ),
            directSync:
                hasSync &&
                difference <= LYRICS_CONFIG.SYNC_TOLERANCE
        });
    }

    // Priority-based selection

    candidates.sort((a, b) =>

        // Exact title first
        Number(b.exactMatch) -
        Number(a.exactMatch) ||

        // Confirmed language first
        Number(b.languageMatch) -
        Number(a.languageMatch) ||

        // Ready-to-use synchronized lyrics
        Number(b.directSync) -
        Number(a.directSync) ||

        // Closest duration
        a.difference - b.difference ||

        // Prefer synchronized lyrics on ties
        Number(b.hasSync) -
        Number(a.hasSync)

    );

    const selected = candidates[0];

    if (!selected) return null;

    const track = {
        ...selected.track,

        suspiciousSync: hasConflictingDurations(
            selected.track,
            candidates.map(item => item.track)
        )
    };

    console.log("[Track Selected]", {
        id: track.id,
        name: track.trackName,
        duration: track.duration,
        difference: selected.difference,
        exactMatch: selected.exactMatch,
        suspiciousSync: track.suspiciousSync
    });

    return track;
}




// ==========================================
// 8. DECIDE IF ALIGNMENT IS REQUIRED
// ==========================================

function needsAlignment(track, videoDuration) {

    if (!track) return false;

    function requireAlignment(reason) {

        console.log(
            `[Alignment] Required: ${reason}`
        );

        return true;
    }

    // 1. Plain lyrics only

    if (!track.syncedLyrics?.trim()) {
        return requireAlignment("No synced lyrics");
    }

    // 2. Validate durations

    const trackDuration = Number(track.duration);

    if (
        !Number.isFinite(trackDuration) ||
        !Number.isFinite(videoDuration) ||
        trackDuration <= 0 ||
        videoDuration <= 0
    ) {
        return requireAlignment("Invalid duration");
    }

    // 3. Metadata duration mismatch

    const difference = Math.abs(
        trackDuration - videoDuration
    );

    if (difference > LYRICS_CONFIG.SYNC_TOLERANCE) {
        return requireAlignment("Duration mismatch");
    }

    // 4. Identical timestamps with conflicting durations

    if (track.suspiciousSync) {
        return requireAlignment(
            "Conflicting LRCLIB durations"
        );
    }

    // 5. Validate raw timestamps

    const timestamps = getRawTimestamps(
        track.syncedLyrics
    );

    if (!timestamps.length) {
        return requireAlignment("Missing timestamps");
    }

    const lastTimestamp =
        timestamps[timestamps.length - 1];

    if (
        lastTimestamp - videoDuration >
        LYRICS_CONFIG.MAX_TIMESTAMP_OVERFLOW
    ) {
        return requireAlignment("Timestamp overflow");
    }

    // 6. Validate parsed lyrics

    const parsed = parseLRC(
        track.syncedLyrics,
        videoDuration
    );

    if (!parsed.length) {
        return requireAlignment("Invalid parsed lyrics");
    }

    // 7. Suspiciously early ending

    const lastLyric = parsed[parsed.length - 1];

    const remainingDuration =
        videoDuration - lastLyric.start;

    const coverage =
        lastLyric.start / videoDuration;

    if (
        remainingDuration >
            LYRICS_CONFIG.EARLY_END_THRESHOLD &&

        coverage <
            LYRICS_CONFIG.MIN_COVERAGE
    ) {
        return requireAlignment("Low timestamp coverage");
    }

    // All checks passed

    console.log(
        "[Alignment] LRCLIB timestamps accepted"
    );

    return false;
}

// ==========================================
// 9. EXTRACT REFERENCE LYRICS FOR GEMINI
// ==========================================

function extractReferenceLyrics(track) {

  if (!track) return [];


  // Prefer plain lyrics

  if (track.plainLyrics?.trim()) {

    return track.plainLyrics

      .split(/\r?\n/)

      .map(line => line.trim())

      .filter(Boolean)

      .map(text => ({ text }));

  }


  // Otherwise remove existing timestamps

  if (track.syncedLyrics?.trim()) {

    return track.syncedLyrics

      .split(/\r?\n/)

      .filter(line =>
        /^\[\d+:\d+(?:\.\d+)?\]/.test(line.trim())
      )

      .map(line =>

        line.replace(
          /\[\d+:\d+(?:\.\d+)?\]/g,
          ""
        ).trim()

      )

      .filter(Boolean)

      .map(text => ({ text }));

  }

  return [];

}