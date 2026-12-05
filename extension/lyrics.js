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

  // Remove promotional text and everything after it
  const songName = mainTitle
    .split(
      /\b(?:full\s+video\s+song|official\s+music\s+video|official\s+video|video\s+song|lyrical\s+video|lyric\s+video|full\s+song|audio\s+song|video|lyrics)\b/i
    )[0]
    .replace(/[-–—:\s]+$/g, "")
    .trim();

  function addQuery(query) {

    query = query
      .replace(/\s+/g, " ")
      .trim();

    if (query.length >= 3) {
      queries.add(query);
    }
  }

  // Most likely song name
  addQuery(songName);

  // Existing title cleaning logic
  addQuery(cleanSongTitle(rawTitle));

  // Handle Movie - Song and Song - Movie formats
  const parts = mainTitle.split(/\s+[-–—]\s+/);

  for (const part of parts) {
    addQuery(cleanSongTitle(part));
  }

  // Original title before metadata
  addQuery(mainTitle);

  return [...queries].slice(0, 5);
}


function normalizeTrackName(text = "") {

  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\([^)]*\)/g, "")
    .replace(/[^\p{L}\p{N}]/gu, "");
}

function selectIntelligentTrack(results, query, duration) {

  const normalizedQuery = normalizeTrackName(query);

  const candidates = results
    .filter(track =>
      track.syncedLyrics || track.plainLyrics
    )
    .map(track => {

      const trackName = normalizeTrackName(
        track.trackName || track.name
      );

      let titleScore = 0;

      if (trackName === normalizedQuery) {
        titleScore = 100;
      } else if (
        trackName.length >= 5 &&
        normalizedQuery.includes(trackName)
      ) {
        titleScore = 75;
      }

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

      const syncedScore =
        track.syncedLyrics ? 20 : 0;

      return {
        track,
        titleScore,
        durationScore,
        syncedScore,
        difference,

        score:
          titleScore +
          durationScore +
          syncedScore
      };

    })
    .filter(item =>
      item.titleScore >= 75 &&
      item.difference <= 15
    )
    .sort((a, b) => b.score - a.score);


  console.table(
    candidates.map(item => ({
      song: item.track.trackName,
      artist: item.track.artistName,
      duration: item.track.duration,
      difference: item.difference.toFixed(2),
      titleScore: item.titleScore,
      durationScore: item.durationScore,
      syncedScore: item.syncedScore,
      totalScore: item.score
    }))
  );

  return candidates[0]?.track || null;
}