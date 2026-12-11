

// ==========================================
// 1. GLOBAL STATE
// ==========================================

let lyrics = [];
let currentVideoId = null;
let requestVersion = 0;
let statusMessage = "";
let lyricsRequested = false;
let translationStatus = "idle";
let translationProvider = null;

const DEFAULT_SETTINGS = {
  enabled: true,
  lyricsFormat: "roman",
  showTranslation: true
};

let subtitleSettings = {
  ...DEFAULT_SETTINGS
};


// ==========================================
// 2. LOAD USER SETTINGS
// ==========================================

async function loadSubtitleSettings() {

  try {

    const data = await chrome.storage.local.get(
      DEFAULT_SETTINGS
    );

    subtitleSettings = {
      ...DEFAULT_SETTINGS,
      ...data
    };

  } catch (error) {

    console.error(
      "[LyricBridge] Settings error:",
      error
    );

  }

}

loadSubtitleSettings();


chrome.storage.onChanged.addListener(
  (changes, areaName) => {

    if (areaName !== "local") return;

    for (const key of Object.keys(DEFAULT_SETTINGS)) {

      if (changes[key]) {

        subtitleSettings[key] =
          changes[key].newValue ??
          DEFAULT_SETTINGS[key];

      }

    }

    const subtitle = document.getElementById(
      "lyricbridge-subtitle"
    );

    if (subtitle) {
      delete subtitle.dataset.renderKey;
    }

    syncLyrics();

  }
);


// ==========================================
// 3. GET NORMALIZED VIDEO ID
// ==========================================

function getUrlVideoId() {

  const url = new URL(window.location.href);

  if (url.pathname !== "/watch") {
    return null;
  }

  const videoId = url.searchParams.get("v");

  return /^[a-zA-Z0-9_-]{11}$/.test(videoId || "")
    ? videoId
    : null;

}


// ==========================================
// 4. GET YOUTUBE PLAYER
// ==========================================

function getPlayer() {

  return document.querySelector("#movie_player");

}


// ==========================================
// 5. CREATE SUBTITLE ELEMENT
// ==========================================

function createSubtitle() {

  const player = getPlayer();

  if (!player) return null;

  let subtitle = document.getElementById(
    "lyricbridge-subtitle"
  );

  if (!subtitle) {

    subtitle = document.createElement("div");

    subtitle.id = "lyricbridge-subtitle";

    player.appendChild(subtitle);

  }

  return subtitle;

}


// ==========================================
// 6. RESET PREVIOUS SONG
// ==========================================

function resetSongState(videoId) {

  requestVersion++;

  currentVideoId = videoId;

  lyrics = [];

  lyricsRequested = false;

  translationStatus = "idle";

  translationProvider = null;

  statusMessage = videoId
    ? "Detecting song..."
    : "";

}


// ==========================================
// 7. CHECK CURRENT SONG
// ==========================================

function isCurrentSong(info, version) {

  return (

    version === requestVersion &&

    info.videoId === getUrlVideoId()

  );

}


// ==========================================
// 8. VALIDATE ALIGNED RESULT
// ==========================================

function validAlignedResult(result, info) {

  return (

    result?.videoId === info.videoId &&
    result.provider === "sarvam" &&

    Math.abs(
      result.duration - info.duration
    ) <= 1 &&

    Array.isArray(result.lyrics) &&

    result.lyrics.length > 0 &&

    result.lyrics.every((line, index, all) =>

      typeof line.text === "string" &&

      line.text.trim() &&

      Number.isFinite(line.start) &&

      Number.isFinite(line.end) &&

      line.start >= 0 &&

      line.end > line.start &&

      line.end <= info.duration + 1 &&

      (
        index === 0 ||
        line.start >= all[index - 1].end
      )

    )

  );

}


// ==========================================
// 9. ALIGNMENT API COMMUNICATION
// ==========================================

async function alignmentMessage(type, payload) {

  const response = await chrome.runtime.sendMessage({

    type,

    ...payload

  });

  if (!response?.success) {

    throw new Error(
      response?.error || "Alignment unavailable"
    );

  }

  return response;

}


// ==========================================
// 10. POLL BACKGROUND ALIGNMENT JOB
// ==========================================

async function waitForAlignment(
  job,
  info,
  version
) {

  const deadline = Date.now() + 300000;

  while (isCurrentSong(info, version)) {

    // Job completed

    if (job.status === "completed") {

      return job.result;

    }


    // Job failed

    if (job.status === "failed") {

      throw new Error(
        job.error || "Alignment failed"
      );

    }


    // Stop polling after five minutes

    if (!job.jobId || Date.now() >= deadline) {

      throw new Error("Alignment timed out");

    }


    // Wait five seconds

    await new Promise(
      resolve => setTimeout(resolve, 5000)
    );


    // Stop if user switches songs

    if (!isCurrentSong(info, version)) {

      return null;

    }


    // Fetch updated job status

    job = await alignmentMessage(
      "GET_ALIGNMENT_STATUS",
      {
        jobId: job.jobId
      }
    );

  }

  return null;

}


// ==========================================
// 11. COMPLETE LYRICS WORKFLOW
// ==========================================

async function loadLyrics(info) {

  const startTime = Date.now();

  const version = ++requestVersion;

  const current = () =>
    isCurrentSong(info, version);

  statusMessage =
    "Checking synchronization cache...";

  try {


    // ======================================
    // STEP A: CHECK REDIS CACHE
    // ======================================

    try {

      const cached = await alignmentMessage(

        "CHECK_SYNC_CACHE",

        {
          videoId: info.videoId
        }

      );

      if (!current()) return;
     
      if (

        cached.cached &&

        validAlignedResult(cached.result, info)

      ) {

        lyrics = cached.result.lyrics;

        statusMessage = "";

        requestTranslation(info, version);

        return;

      }

    } catch (error) {

      console.warn(
        "[Lyrics] Sync cache unavailable:",
        error.message
      );

    }


    if (!current()) return;


 // ======================================
// STEP B: SEARCH LRCLIB
// ======================================

statusMessage = "Searching for lyrics...";

let bestCandidate = null;

const queries = generateSearchQueries(
  info.title
);

for (const query of queries) {

  if (!current()) return;

  const response =
    await chrome.runtime.sendMessage({
      type: "SEARCH_LYRICS",
      query
    });

  if (!current()) return;

  if (
    !response?.success ||
    !Array.isArray(response.results)
  ) {
    continue;
  }

  const candidate = selectIntelligentTrack(
    response.results,
    query,
    info.duration,
    info.title,
    true
  );

  if (!candidate) continue;

  // Compare candidates across search queries
  if (
    !bestCandidate ||
    compareLyricsCandidates(
      candidate,
      bestCandidate
    ) < 0
  ) {
    bestCandidate = candidate;
  }

  console.log("[LRCLIB] Candidate", {
    query,
    track: candidate.track.trackName,
    duration: candidate.track.duration,
    difference: candidate.difference,
    directSync: candidate.directSync,
    score: candidate.score
  });
}

const track = bestCandidate?.track || null;

if (bestCandidate) {
  console.log("[LRCLIB] BEST TRACK", {
    track: track.trackName,
    videoDuration: info.duration,
    lyricsDuration: track.duration,
    difference: bestCandidate.difference,
    directSync: bestCandidate.directSync
  });
}




    // No reference lyrics available

    if (!track) {

      statusMessage = "No matching lyrics found";

      return;

    }


    // ======================================
    // STEP C: PARSE EXISTING TIMESTAMPS
    // ======================================

    const provisional = parseLRC(

      track.syncedLyrics,

      info.duration

    );


    // ======================================
    // STEP D: SIMPLE ALIGNMENT DECISION
    // ======================================

    // if (

    //   provisional.length &&

    //   !needsAlignment(track, info.duration)

    // ) {

    //   lyrics = provisional;

    //   statusMessage = "";

    //   requestTranslation(info, version);

    //   return;

    // }

// ======================================
// STEP D: ALIGNMENT DECISION
// ======================================

const FORCE_SARVAM_SYNC = false;

if (
  !FORCE_SARVAM_SYNC &&
  provisional.length &&
  !needsAlignment(track, info.duration)
) {

  lyrics = provisional;

  statusMessage = "";

  console.log(
    "[Sync] LRCLIB DIRECT | Sarvam skipped",
    {
      track: track.trackName,
      difference: Math.abs(
        track.duration - info.duration
      ),
      lines: lyrics.length
    }
  );

  requestTranslation(info, version);

  return;
}

console.log(
  "[Sync] SARVAM REQUIRED",
  {
    track: track.trackName,
    difference: Math.abs(
      track.duration - info.duration
    ),
    hasSyncedLyrics: Boolean(
      track.syncedLyrics?.trim()
    )
  }
);
    // ======================================
    // STEP E: PREPARE GEMINI ALIGNMENT
    // ======================================

    const reference = extractReferenceLyrics(
      track
    );


    // Display available original lyrics
    // while Gemini processes the song

   lyrics = [];

statusMessage = "Synchronizing lyrics...";

    const alignmentStartTime = Date.now();

    try {

      if (!reference.length) {

        throw new Error("No reference lyrics");

      }


      // ====================================
      // STEP F: START BACKGROUND JOB
      // ====================================

      const job = await alignmentMessage(

        "START_ALIGNMENT",

        {

          input: {

            videoId: info.videoId,

            duration: info.duration,

            lyrics: reference,

            metadata: {

              title: info.title,

              artist: track.artistName || "",
language:
  detectLyricsLanguage(
    reference
      .map(line => line.text)
      .join(" ")
  ) ||
  detectExpectedLanguage(info.title) ||
  detectExpectedLanguage(
    `${track.trackName || ""} ${track.albumName || ""}`
  ) ||
  "unknown"

            }

          }

        }

      );

      if (!current()) return;


      // ====================================
      // STEP G: WAIT FOR ALIGNMENT
      // ====================================

      const result = await waitForAlignment(

        job,

        info,

        version

      );

      if (!current()) return;

      if (!validAlignedResult(result, info)) {

        throw new Error(
          "Invalid aligned lyrics"
        );

      }


      // ====================================
      // STEP H: REPLACE OLD TIMESTAMPS
      // ====================================

    lyrics = result.lyrics;

console.log(
  "[Alignment] SUCCESS | SARVAM",
  result.quality
);

    } catch (error) {

      if (!current()) return;

      console.warn(
        `[Alignment] FALLBACK | ${error.message} | ${((Date.now() - alignmentStartTime) / 1000).toFixed(2)}s`
      );


      // Gemini failed: retain available lyrics

      lyrics = [];

    }


    // ======================================
    // STEP I: TRANSLATE FINAL LYRICS
    // ======================================

    statusMessage = lyrics.length
      ? ""
      : "Lyrics found, synchronization unavailable";

    if (lyrics.length) {

      requestTranslation(info, version);

    }

  } catch (error) {

    if (!current()) return;

    console.error(
      `[Lyrics] FAILED | ${error.message} | ${Date.now() - startTime}ms`
    );

    statusMessage = "Unable to load lyrics";

  }

}


// ==========================================
// 12. TRANSLATION AND TRANSLITERATION
// ==========================================

async function requestTranslation(info, version) {

  const startTime = Date.now();

  translationStatus = "loading";

  // Preserve original synchronized lyrics
  const synchronizedLyrics = lyrics.map(
    line => ({ ...line })
  );

  try {

    const response =
      await chrome.runtime.sendMessage({

        type: "TRANSLATE_LYRICS",

        lyrics: synchronizedLyrics

      });

    // Ignore outdated song responses
    if (!isCurrentSong(info, version)) {
      return;
    }

    if (!response?.success) {
      throw new Error(
        response?.error || "Translation failed"
      );
    }

    const translated = response.lyrics;

    // Validate translated content
    const valid =
      Array.isArray(translated) &&
      translated.length === synchronizedLyrics.length &&
      translated.every((line, index) =>
        line.text === synchronizedLyrics[index].text &&
        typeof line.translation === "string" &&
        typeof line.transliteration === "string"
      );

    if (!valid) {
      throw new Error("Invalid translation response");
    }

    // Update ONLY translation and transliteration
    // Never replace Sarvam timestamps

    lyrics = synchronizedLyrics.map(
      (line, index) => ({

        ...line,

        translation:
          translated[index].translation,

        transliteration:
          translated[index].transliteration

      })
    );

    translationProvider = response.provider;

    translationStatus =
      response.provider === "none"
        ? "unavailable"
        : "success";

    console.log(
      "[Translation] COMPLETE |",
      translationProvider,
      "| Time:",
      Date.now() - startTime,
      "ms"
    );

    console.log(
      "[Sync] Original Sarvam timestamps preserved"
    );

  } catch (error) {

    if (!isCurrentSong(info, version)) {
      return;
    }

    translationStatus = "failed";

    console.error(
      "[Translation] FAILED:",
      error.message
    );

  }

}


// ==========================================
// 13. RECEIVE PLAYER INFORMATION
// ==========================================

function handlePlayerMessage(event) {

  if (event.source !== window) return;

  if (event.origin !== window.location.origin) {

    return;

  }

  const message = event.data;

  if (

    message?.source !== "LYRICBRIDGE_PLAYER" ||

    message?.type !== "VIDEO_INFO"

  ) {

    return;

  }

  const info = message.payload;


  // Validate metadata

  if (

    !info ||

    typeof info.videoId !== "string" ||

    typeof info.title !== "string" ||

    !info.title.trim() ||

    !Number.isFinite(info.duration) ||

    info.duration <= 0

  ) {

    return;

  }


  // Prevent stale playlist metadata

  if (info.videoId !== getUrlVideoId()) {

    return;

  }

  if (info.videoId !== currentVideoId) {

    resetSongState(info.videoId);

  }


  // Prevent duplicate requests

  if (lyricsRequested) return;

  lyricsRequested = true;

  loadLyrics(info);

}


window.addEventListener(

  "message",

  handlePlayerMessage

);


// ==========================================
// 14. DISPLAY SYNCHRONIZED SUBTITLES
// ==========================================

function syncLyrics() {

  const player = getPlayer();

  const video = player?.querySelector("video");

  if (!player || !video) return;

  const subtitle = createSubtitle();

  if (!subtitle) return;

  const {

    enabled,

    lyricsFormat,

    showTranslation

  } = subtitleSettings;


  // Hide when disabled

  if (

    !enabled ||

    (
      lyricsFormat === "none" &&
      !showTranslation
    )

  ) {

    subtitle.style.display = "none";

    return;

  }


  // Hide during advertisements

  if (player.classList.contains("ad-showing")) {

    subtitle.style.display = "none";

    return;

  }


  // Display loading or error status

  if (statusMessage) {

    delete subtitle.dataset.renderKey;

    subtitle.textContent = statusMessage;

    subtitle.style.display = "block";

    return;

  }


  // Find current lyric

  const currentTime = video.currentTime;
  if (!window.lbDebugLogged && lyrics.length) {
  window.lbDebugLogged = true;

  console.log("[DEBUG] Actual playback lyrics");
  console.table(lyrics.slice(0, 10));
}

  const currentLyric = lyrics.find(

    line =>

      currentTime >= line.start &&

      currentTime < line.end

  );

  if (!currentLyric?.text) {

    subtitle.style.display = "none";

    return;

  }


  // Original or Romanized lyrics

  let sourceText = "";

  if (lyricsFormat === "original") {

    sourceText = currentLyric.text;

  }

  if (lyricsFormat === "roman") {

    sourceText =

      currentLyric.transliteration ||

      currentLyric.text;

  }


  // English translation

  const translation = showTranslation

    ? currentLyric.translation || ""

    : "";

  const loading =

    showTranslation &&

    translationStatus === "loading";

  if (!sourceText && !translation && !loading) {

    subtitle.style.display = "none";

    return;

  }


  // Prevent unnecessary DOM updates

  const renderKey = JSON.stringify([

    currentVideoId,

    sourceText,

    translation,

    lyricsFormat,

    showTranslation,

    translationStatus

  ]);

  if (subtitle.dataset.renderKey !== renderKey) {

    subtitle.replaceChildren();


    // Original or Romanized lyrics

    if (sourceText) {

      const originalLine =
        document.createElement("div");

      originalLine.className =
        "lb-original-line";

      originalLine.textContent =
        sourceText;

      subtitle.appendChild(originalLine);

    }


    // English translation

    if (translation) {

      const translatedLine =
        document.createElement("div");

      translatedLine.className =
        "lb-translated-line";

      translatedLine.textContent =
        translation;

      subtitle.appendChild(translatedLine);

    }


    // Translation loading indicator

    if (loading) {

      const loadingLine =
        document.createElement("div");

      loadingLine.className =
        "lb-translation-status";

      loadingLine.textContent =
        "Translating to English...";

      subtitle.appendChild(loadingLine);

    }

    subtitle.dataset.renderKey = renderKey;

  }

  subtitle.style.display = "block";

}


// ==========================================
// 15. MAIN MONITORING LOOP
// ==========================================

const monitoringInterval = setInterval(() => {

  try {


    // Stop outdated extension scripts

    if (!chrome.runtime?.id) {

      clearInterval(monitoringInterval);

      window.removeEventListener(

        "message",

        handlePlayerMessage

      );

      console.warn(
        "[LyricBridge] Extension reloaded. Refresh YouTube."
      );

      return;

    }

    const videoId = getUrlVideoId();


    // Detect song changes

    if (videoId !== currentVideoId) {

      resetSongState(videoId);

    }


    // Remove subtitles outside watch pages

    if (!videoId) {

      document.getElementById(
        "lyricbridge-subtitle"
      )?.remove();

      return;

    }

    syncLyrics();

  } catch (error) {

    console.error(
      "[LyricBridge] Monitoring error:",
      error
    );

  }

}, 50);
