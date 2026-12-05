// 1. Clean the YouTube video title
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

// 2. Select the best available song
// function selectBestTrack(results, duration) {
//   const candidates = results.filter(
//     (track) => track.syncedLyrics || track.plainLyrics
//   );

//   if (!candidates.length) return null;

//   // Prefer tracks with a similar duration
//   if (Number.isFinite(duration)) {
//     candidates.sort((a, b) => {
//       return (
//         Math.abs(a.duration - duration) -
//         Math.abs(b.duration - duration)
//       );
//     });
//   }

//   // Allow a small difference for music video intros
//   const matchingTracks = Number.isFinite(duration)
//     ? candidates.filter(
//         (track) => Math.abs(track.duration - duration) <= 15
//       )
//     : candidates;

//   return (
//     matchingTracks.find((track) => track.syncedLyrics) ||
//     matchingTracks[0] ||
//     null
//   );
// }

function selectBestTrack(results, duration) {

  console.log("[LB Match] Video duration:", duration);

  console.log(
    "[LB Match] Total API results:",
    results.length
  );

  console.table(
    results.map(track => ({
      id: track.id,

      song: track.trackName,

      artist: track.artistName,

      album: track.albumName,

      duration: track.duration,

      difference: Math.abs(
        track.duration - duration
      ).toFixed(2),

      synced: !!track.syncedLyrics,

      plain: !!track.plainLyrics,

      durationMatch:
        Math.abs(track.duration - duration) <= 15
    }))
  );

  const candidates = results.filter(
    track => track.syncedLyrics || track.plainLyrics
  );

  console.log(
    "[LB Match] Tracks containing lyrics:",
    candidates.length
  );

  if (!candidates.length) return null;

  if (Number.isFinite(duration)) {

    candidates.sort(
      (a, b) =>
        Math.abs(a.duration - duration) -
        Math.abs(b.duration - duration)
    );
  }

  const matchingTracks = Number.isFinite(duration)

    ? candidates.filter(
        track =>
          Math.abs(track.duration - duration) <= 15
      )

    : candidates;

  console.log(
    "[LB Match] Tracks after duration filtering:",
    matchingTracks.length
  );

  const selected =
    matchingTracks.find(track => track.syncedLyrics) ||
    matchingTracks[0] ||
    null;

  console.log("[LB Match] Selected track:", selected);

  return selected;
}

// 3. Convert LRC format into JavaScript objects
function parseLRC(lrc, duration) {
  if (!lrc) return [];

  const parsed = [];

  const lines = lrc.split("\n");

  for (const line of lines) {
    const pattern = /\[(\d+):(\d+(?:\.\d+)?)\]/g;

    const matches = [...line.matchAll(pattern)];

    if (!matches.length) continue;

    const text = line.replace(pattern, "").trim();

    for (const match of matches) {
      const minutes = Number(match[1]);
      const seconds = Number(match[2]);

      const start = minutes * 60 + seconds;

      parsed.push({
        start: start,
        text: text
      });
    }
  }

  // Sort according to playback time
  parsed.sort((a, b) => a.start - b.start);

  // Calculate the end time of every line
  return parsed.map((line, index) => ({
    start: line.start,
    end:
      parsed[index + 1]?.start ??
      (Number.isFinite(duration)
        ? Math.max(line.start, duration)
        : line.start + 5),
    text: line.text
  }));
}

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

    // Remove brackets and their contents
    .replace(/\([^)]*\)/g, "")
    .replace(/\[[^\]]*\]/g, "")

    // Remove promotional phrases
    .split(
      /\b(?:music\s+video|music\s+song|full\s+song|full\s+video|official|full|lyrical|lyrics|lyric|video|audio|teaser|promo|trailer|4k|hd)\b/i
    )[0]

    // Remove explicit language labels
    .replace(
      /\b(Tamil|Telugu|Malayalam|Kannada|Hindi)\b/gi,
      ""
    )

    // Remove leftover promotional words
    .replace(
      /\b(?:music|song|version)\s*$/gi,
      ""
    )

    // Remove unnecessary separators
    .replace(/[-–—:\s]+$/g, "")

    .replace(/\s+/g, " ")

    .trim();
}
  // Handle Movie - Song or Song - Movie
  const parts = mainTitle.split(/\s+[-–—]\s+/);

  for (const part of parts) {
    addQuery(extractSongName(part));
  }


  // Clean the main title
  addQuery(extractSongName(mainTitle));


  // Existing cleaning logic as fallback
  addQuery(cleanSongTitle(rawTitle));


  // Original main title as last fallback
  addQuery(mainTitle);


  const result = [...queries].slice(0, 6);

  console.log("[Lyrics Search] Original title:", title);

  console.log("[Lyrics Search] Generated queries:", result);

  return result;
}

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

  // Only trust an unambiguous language label
  if (matches.length === 1) {
    return matches[0].toLowerCase();
  }

  return null;
}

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

function normalizeTrackName(text = "") {

  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\([^)]*\)/g, "")
    .replace(/[^\p{L}\p{N}]/gu, "");
}

function selectIntelligentTrack(
  results,
  query,
  duration,
  videoTitle = ""
) {

  const normalizedQuery =
    normalizeTrackName(query);

  const expectedLanguage =
    detectExpectedLanguage(videoTitle);

  console.log(
    "[Track Matching] Expected language:",
    expectedLanguage || "Unknown"
  );


  const candidates = results

    .filter(track =>
      track.syncedLyrics || track.plainLyrics
    )

    .map(track => {

      const trackName = normalizeTrackName(
        track.trackName || track.name || ""
      );


      // 1. Title matching

      let titleScore = 0;

      if (trackName === normalizedQuery) {

        titleScore = 100;

      } else if (
        trackName.length >= 5 &&
        normalizedQuery.includes(trackName)
      ) {

        titleScore = 75;

      }


      // 2. Duration matching

      const difference = Math.abs(
        track.duration - duration
      );

      let durationScore = 0;

      if (difference <= 5) {

        durationScore = 30;

      } else if (difference <= 15) {

        durationScore = 20;

      } else if (difference <= 30) {

        durationScore = 10;

      }


      // 3. Language matching

      const lyricsText =
        track.plainLyrics ||
        track.syncedLyrics ||
        "";

      const lyricsLanguage =
        detectLyricsLanguage(lyricsText);


      const metadataLanguage =
        detectExpectedLanguage(
          `${track.trackName} ${track.albumName}`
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


      // 4. Synced lyrics availability

      const syncedScore =
        track.syncedLyrics ? 20 : 0;


      // 5. Total score

      return {

        track,

        difference,

        detectedLanguage,

        languageMismatch,

        titleScore,

        durationScore,

        languageScore,

        syncedScore,

        score:
          titleScore +
          durationScore +
          languageScore +
          syncedScore

      };

    });


  // Debug every candidate before rejecting it

  console.table(
    candidates.map(item => ({

      song: item.track.trackName,

      artist: item.track.artistName,

      album: item.track.albumName,

      language:
        item.detectedLanguage || "Unknown",

      difference:
        item.difference.toFixed(2),

      mismatch:
        item.languageMismatch,

      score: item.score

    }))
  );


  // Reject incorrect languages and unrelated songs

  const validCandidates = candidates

    .filter(item =>

      !item.languageMismatch &&

      item.titleScore >= 75 &&

      item.difference <= 15

    )

    .sort((a, b) => b.score - a.score);


  const selected = validCandidates[0];


  if (!selected) {

    console.warn(
      "[Track Matching] No valid candidate"
    );

    return null;

  }


  console.log(
    "[Track Matching] Selected:",
    selected.track.trackName
  );

  console.log(
    "[Track Matching] Language:",
    selected.detectedLanguage || "Unverified"
  );

  console.log(
    "[Track Matching] Score:",
    selected.score
  );


  return selected.track;
}