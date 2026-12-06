console.log("[LyricBridge] Extension loaded");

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


async function loadSubtitleSettings() {

  try {

    const data = await chrome.storage.local.get(
      DEFAULT_SETTINGS
    );

    subtitleSettings = {
      ...DEFAULT_SETTINGS,
      ...data
    };

    console.log(
      "[LyricBridge] Settings loaded:",
      subtitleSettings
    );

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

    console.log(
      "[LyricBridge] Settings updated:",
      subtitleSettings
    );

    const subtitle = document.getElementById(
      "lyricbridge-subtitle"
    );

    if (subtitle) {

      delete subtitle.dataset.renderKey;

    }

    syncLyrics();

  }
);

// 1. Get video ID from URL
function getUrlVideoId() {
  if (window.location.pathname !== "/watch") {
    return null;
  }

  return new URLSearchParams(
    window.location.search
  ).get("v");
}

// 2. Get video player
function getPlayer() {
  return document.querySelector("#movie_player");
}

// 3. Create subtitle element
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

// 4. Reset previous song
function resetSongState(videoId) {

  translationStatus = "idle";
translationProvider = null;

  requestVersion++;

  currentVideoId = videoId;
  lyrics = [];
  lyricsRequested = false;

  statusMessage = videoId
    ? "Detecting song..."
    : "";

  console.log(
    "[LyricBridge] Video changed:",
    videoId
  );
}

// 5. Fetch lyrics
async function loadLyrics(info) {

  const version = ++requestVersion;

  statusMessage = "Searching for lyrics...";

  const queries = generateSearchQueries(info.title);

  console.log("[LyricBridge] Video info:", info);

  console.log(
    "[Lyrics Engine] Generated queries:",
    queries
  );

  let bestTrack = null;

  let plainTrack = null;

  try {

    for (const query of queries) {

      // Stop searching if the user switches songs
      if (
        version !== requestVersion ||
        info.videoId !== getUrlVideoId()
      ) {
        return;
      }

      console.log(
        "[Lyrics Engine] Searching:",
        query
      );

      const response =
        await chrome.runtime.sendMessage({
          type: "SEARCH_LYRICS",
          query
        });

      // Ignore outdated responses
      if (
        version !== requestVersion ||
        info.videoId !== getUrlVideoId()
      ) {
        return;
      }

      if (!response?.success) {

        console.warn(
          "[Lyrics Engine] Search failed:",
          query
        );

        continue;
      }

      console.log(
        "[Lyrics Engine] Results:",
        response.results.length
      );

     const track = selectIntelligentTrack(
  response.results,
  query,
  info.duration,
  info.title
);
      if (!track) {

        console.warn(
          "[Lyrics Engine] No suitable match:",
          query
        );

        continue;
      }

      // Prefer synchronized lyrics
      if (track.syncedLyrics) {

        bestTrack = track;

        console.log(
          "[Lyrics Engine] Synced lyrics found:",
          track.trackName
        );

        break;
      }

      // Remember plain lyrics and keep searching
      if (track.plainLyrics && !plainTrack) {
        plainTrack = track;
      }
    }


    const track = bestTrack || plainTrack;


    if (!track) {

      statusMessage = "No matching lyrics found";

      console.warn(
        "[Lyrics Engine] All search queries exhausted"
      );

      return;
    }


    console.log(
      "[Lyrics Engine] FINAL SELECTED TRACK:",
      track
    );


    if (!track.syncedLyrics) {

      statusMessage =
        "Lyrics found, synchronization unavailable";

      return;
    }


    lyrics = parseLRC(
      track.syncedLyrics,
      info.duration
    );


    statusMessage = lyrics.length
      ? ""
      : "Unable to parse lyrics";


    console.log(
      "[Lyrics Engine] Parsed lyrics:",
      lyrics.length
    );


    // Existing Gemini-first translation pipeline
    if (lyrics.length > 0) {

      requestTranslation(info, version);

    }

  } catch (error) {

    if (
      version !== requestVersion ||
      info.videoId !== getUrlVideoId()
    ) {
      return;
    }

    console.error(
      "[Lyrics Engine] Error:",
      error
    );

    statusMessage = "Unable to load lyrics";
  }
}

async function requestTranslation(info, version) {

  translationStatus = "loading";

  console.log(
    "[LyricBridge] Translating song:",
    info.title
  );

  try {

    const response = await chrome.runtime.sendMessage({
      type: "TRANSLATE_LYRICS",
      lyrics: lyrics
    });


    // Ignore outdated translations
    if (
      version !== requestVersion ||
      info.videoId !== getUrlVideoId()
    ) {
      return;
    }


    if (!response?.success) {
      throw new Error(
        response?.error || "Translation failed"
      );
    }


    // Validate translated lyrics
    const translated = response.lyrics;

    const valid =
      Array.isArray(translated) &&
      translated.length === lyrics.length &&
      translated.every((line, index) =>
        line.start === lyrics[index].start &&
        line.end === lyrics[index].end &&
        line.text === lyrics[index].text &&
        typeof line.translation === "string"&&
        typeof line.transliteration === "string"


      );

    if (!valid) {
      throw new Error("Invalid translation response");
    }


    // Replace lyrics with translated version
    lyrics = translated;

    translationStatus = "success";

    translationProvider = response.provider;
   if (translationProvider === "gemini") {

  console.log(
    "%c[LyricBridge] GEMINI AI TRANSLATION",
    "color: green; font-size: 15px; font-weight: bold;"
  );

} else if (translationProvider === "openrouter") {

  console.log(
    "%c[LyricBridge] NVIDIA NEMOTRON TRANSLATION",
    "color: #76b900; font-size: 15px; font-weight: bold;"
  );

} else if (translationProvider === "google") {

  console.warn(
    "[LyricBridge] GOOGLE TRANSLATE FALLBACK"
  );

} else if (translationProvider === "none") {

  console.warn(
    "[LyricBridge] Translation unavailable. Showing original or Romanized lyrics."
  );

  translationStatus = "unavailable";

}


    console.log(
      "[LyricBridge] Translation completed"
    );

    console.log(
      "[LyricBridge] Provider:",
      translationProvider
    );

    console.log(
      "[LyricBridge] Processing time:",
      response.processingTime,
      "ms"
    );

    console.log(
      "[LyricBridge] Translated lyrics:",
      lyrics
    );


  } catch (error) {

    if (
      version !== requestVersion ||
      info.videoId !== getUrlVideoId()
    ) {
      return;
    }

    translationStatus = "failed";

    console.error(
      "[LyricBridge] Translation error:",
      error
    );

    // Original lyrics remain available
  }
}

// 6. Receive information from player.js
function handlePlayerMessage(event) {
  if (event.source !== window) return;

  if (event.origin !== window.location.origin) return;

  const message = event.data;

  if (
    message?.source !== "LYRICBRIDGE_PLAYER" ||
    message?.type !== "VIDEO_INFO"
  ) {
    return;
  }

  const info = message.payload;

  // Validate incoming information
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

  if (info.videoId !== getUrlVideoId()) {
    return;
  }

  if (info.videoId !== currentVideoId) {
    resetSongState(info.videoId);
  }

  // Prevent repeated API calls
  if (lyricsRequested) return;

  lyricsRequested = true;

  console.log(
    "[LyricBridge] Player metadata received:",
    info
  );

  loadLyrics(info);
}

window.addEventListener(
  "message",
  handlePlayerMessage
);

function syncLyrics() {

  const player = getPlayer();
  const video = player?.querySelector("video");

  if (!player || !video) return;

  const subtitle = createSubtitle();

  if (!subtitle) return;


  // 1. Get user preferences

  const {
    enabled,
    lyricsFormat,
    showTranslation
  } = subtitleSettings;


  // 2. Hide subtitles if disabled

  if (
    !enabled ||
    (lyricsFormat === "none" && !showTranslation)
  ) {

    subtitle.style.display = "none";

    return;
  }


  // 3. Hide subtitles during advertisements

  if (player.classList.contains("ad-showing")) {

    subtitle.style.display = "none";

    return;
  }


  // 4. Display lyrics retrieval status

  if (statusMessage) {

    delete subtitle.dataset.renderKey;

    subtitle.textContent = statusMessage;

    subtitle.style.display = "block";

    return;
  }


  // 5. Find the current lyric

  const currentTime = video.currentTime;

  const currentLyric = lyrics.find(
    line =>
      currentTime >= line.start &&
      currentTime < line.end
  );


  if (!currentLyric?.text) {

    subtitle.style.display = "none";

    return;
  }


  // 6. Select original or Romanized lyrics

  let sourceText = "";


  if (lyricsFormat === "original") {

    sourceText = currentLyric.text;

  }


  if (lyricsFormat === "roman") {

    sourceText =
      currentLyric.transliteration ||
      currentLyric.text;

  }


  // 7. Handle English translation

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


  // 8. Prevent unnecessary DOM updates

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


    // Display original or Romanized lyrics

    if (sourceText) {

      const originalLine =
        document.createElement("div");

      originalLine.className =
        "lb-original-line";

      originalLine.textContent = sourceText;

      subtitle.appendChild(originalLine);

    }


    // Display English meaning

    if (translation) {

      const translatedLine =
        document.createElement("div");

      translatedLine.className =
        "lb-translated-line";

      translatedLine.textContent = translation;

      subtitle.appendChild(translatedLine);

    }


    // Display translation loading status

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

// 8. Main monitoring loop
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

    if (videoId !== currentVideoId) {
      resetSongState(videoId);
    }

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
}, 200);


function forwardPlaybackState(event) {

  if (
    event.source !== window ||
    event.origin !== window.location.origin
  ) {
    return;
  }

  const message = event.data;

  if (
    message?.source !== "LYRICBRIDGE_PLAYER" ||
    message?.type !== "PLAYBACK_STATE"
  ) {
    return;
  }

  const state = message.payload;

  if (!state || typeof state !== "object") {
    return;
  }

  // Ensure extension context is still valid
  if (!chrome.runtime?.id) {
    return;
  }

  chrome.runtime.sendMessage({

    type: "PLAYBACK_STATE",

    payload: state

  }).catch(() => {
    // Extension may have been reloaded
  });

}

window.addEventListener(
  "message",
  forwardPlaybackState
);