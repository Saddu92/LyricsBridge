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

  const parts = rawTitle
    .split(/[|｜]|\s+[-–—]\s+/)
    .map(part => part.trim())
    .filter(Boolean);

  function clean(value) {
    return value
      .replace(
        /\b(?:official|full|video|audio|lyrical|lyrics|lyric|song|hd|4k|teaser|promo)\b/gi,
        " "
      )
      .replace(/[()[\]]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function addQuery(value) {

    const query = clean(value);

    if (query.length >= 3) {
      queries.add(query);
    }

  }

  const songName = clean(
    (parts[0] || rawTitle)
      .replace(/\([^)]*\)/g, "")
      .replace(/\[[^\]]*\]/g, "")
  );

  // Search with movie, album or artist context
  for (const part of parts.slice(1, 5)) {

    const context = clean(part);

    if (
      context &&
      context.length <= 60 &&
      context.toLowerCase() !== songName.toLowerCase()
    ) {
      addQuery(`${songName} ${context}`);
    }

  }

  // Extract context inside brackets
  const bracketMatches = [
    ...rawTitle.matchAll(/\(([^)]+)\)|\[([^\]]+)\]/g)
  ];

  for (const match of bracketMatches.slice(0, 3)) {

    const context = clean(match[1] || match[2]);

    if (context) {
      addQuery(`${songName} ${context}`);
    }

  }

  // Always preserve normal song search
  addQuery(songName);

  addQuery(cleanSongTitle(rawTitle));

  // Preserve movie-first title compatibility
  for (const part of parts.slice(1, 4)) {
    addQuery(part);
  }

  const result = [...queries].slice(0, 10);

  console.log("[LRCLIB] Generated queries:", result);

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

  return text

    .normalize("NFKC")

    .toLowerCase()

    .replace(/\([^)]*\)/g, "")

    .replace(/[^\p{L}\p{N}]/gu, "");

}
function getTrackContextScore(track, videoTitle) {

  const title = normalizeTrackName(videoTitle);

  let score = 0;

  const album = normalizeTrackName(
    track.albumName || ""
  );

  if (
    album.length >= 3 &&
    title.includes(album)
  ) {
    score += 60;
  }

  const artists = (track.artistName || "")
    .split(/,|&|\bfeat\.?\b/i)
    .map(name => normalizeTrackName(name))
    .filter(name => name.length >= 3);

  for (const artist of artists) {

    if (title.includes(artist)) {
      score += 25;
    }

  }

  return Math.min(score, 110);
}


function selectIntelligentTrack(
  results,
  query,
  duration,
  videoTitle = "",
  returnDetails = false
) {

const normalizedQuery =
  normalizeTrackName(query);

const primarySongName = normalizeTrackName(
  cleanSongTitle(videoTitle || query)
);

  const expectedLanguage =
    detectExpectedLanguage(videoTitle);

  const candidates = results

    // Consider ALL returned tracks with lyrics
    .filter(track =>
      track.syncedLyrics?.trim() ||
      track.plainLyrics?.trim()
    )

    .map(track => {

      const trackName = normalizeTrackName(
        track.trackName || track.name || ""
      );

      // ====================================
      // 1. SONG TITLE MATCHING
      // ====================================

   let titleScore = 0;

if (
  trackName === normalizedQuery ||
  trackName === primarySongName
) {

  titleScore = 100;

} else if (

  trackName.length >= 5 &&

  (
    normalizedQuery.includes(trackName) ||
    trackName.includes(normalizedQuery) ||
    primarySongName.includes(trackName)
  )

) {

  titleScore = 75;

}

const contextScore = getTrackContextScore(
  track,
  videoTitle
);
      // ====================================
      // 2. DURATION DIFFERENCE
      // ====================================

      const trackDuration = Number(track.duration);

      const difference =
        Number.isFinite(trackDuration) &&
        trackDuration > 0

          ? Math.abs(trackDuration - duration)

          : Infinity;

      // ====================================
      // 3. LANGUAGE MATCHING
      // ====================================

      const lyricsText =
        track.plainLyrics ||
        track.syncedLyrics ||
        "";

      const lyricsLanguage =
        detectLyricsLanguage(lyricsText);

      const metadataLanguage =
        detectExpectedLanguage(
          `${track.trackName || ""} ${track.albumName || ""}`
        );

      const detectedLanguage =
        lyricsLanguage || metadataLanguage;

      const comparableLanguage =
        detectedLanguage &&
        detectedLanguage !== "devanagari";

      const languageMismatch = Boolean(

        expectedLanguage &&
        comparableLanguage &&
        expectedLanguage !== detectedLanguage

      );

      const languageScore =

        expectedLanguage &&
        expectedLanguage === detectedLanguage

          ? 50
          : 0;

      // ====================================
      // 4. CHECK EXISTING SYNCHRONIZATION
      // ====================================

      const hasSyncedLyrics = Boolean(
        track.syncedLyrics?.trim()
      );

      const directSync =
        hasSyncedLyrics &&
        Number.isFinite(difference) &&
        !needsAlignment(track, duration);

      // ====================================
      // 5. FINAL CANDIDATE
      // ====================================

     return {

  track,

  difference,

  titleScore,

  contextScore,

  languageMismatch,

  detectedLanguage,

  hasSyncedLyrics,

  directSync,

  score:
    titleScore +
    languageScore +
    contextScore

};

    });

  // ======================================
  // 6. FILTER ONLY INCORRECT SONGS
  // ======================================

  const validCandidates = candidates

    .filter(item =>

      !item.languageMismatch &&

      item.titleScore >= 75

    )

    .sort(compareLyricsCandidates);

  // ======================================
  // 7. DEBUG ALL MATCHING TRACKS
  // ======================================

  console.log(
    "[LRCLIB] Search:",
    query,
    "| Video duration:",
    duration
  );

  console.table(

    validCandidates.map(item => ({

      id: item.track.id,

      song: item.track.trackName,

      duration: item.track.duration,

      difference: Number.isFinite(item.difference)
        ? item.difference.toFixed(2)
        : "Unknown",

      titleScore: item.titleScore,

      language: item.detectedLanguage,

      synced: item.hasSyncedLyrics,

      directSync: item.directSync

    }))

  );

  // ======================================
  // 8. SELECT BEST TRACK
  // ======================================

  const selected = validCandidates[0];

  if (!selected) {
    return null;
  }

  return returnDetails
    ? selected
    : selected.track;
}
function compareLyricsCandidates(a, b) {

  // 1. Movie, album and artist context
  if (a.contextScore !== b.contextScore) {
    return b.contextScore - a.contextScore;
  }

  // 2. Stronger song title match
  if (a.titleScore !== b.titleScore) {
    return b.titleScore - a.titleScore;
  }

  // 3. Prefer valid existing synchronization
  if (a.directSync !== b.directSync) {
    return Number(b.directSync) -
           Number(a.directSync);
  }

  // 4. Nearest duration
  if (a.difference !== b.difference) {
    return a.difference - b.difference;
  }

  // 5. Prefer synced lyrics on equal duration
  if (a.hasSyncedLyrics !== b.hasSyncedLyrics) {
    return Number(b.hasSyncedLyrics) -
           Number(a.hasSyncedLyrics);
  }

  return b.score - a.score;
}

// ==========================================
// 8. DECIDE IF ALIGNMENT IS REQUIRED
// ==========================================

function needsAlignment(track, videoDuration) {

  if (!track) return false;

  if (!track.syncedLyrics?.trim()) return true;

  if (!Number.isFinite(track.duration)) return true;

  // RULE 1: Metadata duration mismatch

  const durationDifference = Math.abs(
    track.duration - videoDuration
  );

  if (durationDifference > 3) {

    return true;

  }


  // RULE 2: Check raw timestamps before filtering

  const timestamps = [
    ...track.syncedLyrics.matchAll(
      /\[(\d+):(\d+(?:\.\d+)?)\]/g
    )
  ].map(match =>
    Number(match[1]) * 60 + Number(match[2])
  );

  if (!timestamps.length) {
    return true;
  }

  const lastTimestamp = Math.max(...timestamps);

  const overflow = lastTimestamp - videoDuration;

  if (overflow > 3) {

    return true;

  }


  // RULE 3: Validate parsed lyrics

  const parsedLyrics = parseLRC(
    track.syncedLyrics,
    videoDuration
  );

  if (!parsedLyrics.length) {
    return true;
  }


  // RULE 4: Suspiciously early ending

  const lastLyric =
    parsedLyrics[parsedLyrics.length - 1];

  const remainingDuration =
    videoDuration - lastLyric.start;

  const coverage =
    lastLyric.start / videoDuration;

  if (
    remainingDuration > 30 &&
    coverage < 0.85
  ) {

    return true;

  }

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