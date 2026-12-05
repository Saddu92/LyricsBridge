console.log("[LyricBridge] Extension loaded");

let lyrics = [];
let currentVideoId = null;
let requestVersion = 0;
let statusMessage = "";
let lyricsRequested = false;

let translationStatus = "idle";
let translationProvider = null;

let subtitleMode = "both";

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

  const query = cleanSongTitle(info.title);

  console.log("[LyricBridge] Video info:", info);
  console.log("[LyricBridge] Search query:", query);

  try {
    const response = await chrome.runtime.sendMessage({
      type: "SEARCH_LYRICS",
      query
    });

    // Ignore results belonging to previous songs
    if (
      version !== requestVersion ||
      info.videoId !== getUrlVideoId()
    ) {
      return;
    }

    if (!response?.success) {
      throw new Error(
        response?.error || "Lyrics request failed"
      );
    }

    console.log(
      "[LyricBridge] Search results:",
      response.results
    );

    const track = selectBestTrack(
      response.results,
      info.duration
    );

    if (!track) {
      statusMessage = "No matching lyrics found";
      return;
    }

    console.log(
      "[LyricBridge] Selected track:",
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
      "[LyricBridge] Parsed lyrics:",
      lyrics
    );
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
      "[LyricBridge] Lyrics error:",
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
        typeof line.translation === "string"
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

} else if (translationProvider === "google") {

  console.warn(
    "[LyricBridge] GOOGLE TRANSLATE FALLBACK"
  );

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

// 7. Synchronize subtitles
function syncLyrics() {

  const player = getPlayer();
  const video = player?.querySelector("video");

  if (!player || !video) return;

  const subtitle = createSubtitle();

  if (!subtitle) return;


  // Hide subtitles during advertisements
  if (player.classList.contains("ad-showing")) {

    subtitle.style.display = "none";

    return;
  }


  // Show lyrics retrieval status
  if (statusMessage) {
delete subtitle.dataset.renderKey;
    subtitle.textContent = statusMessage;

    subtitle.style.display = "block";

    return;
  }


  const currentTime = video.currentTime;

  const currentLyric = lyrics.find(
    line =>
      currentTime >= line.start &&
      currentTime < line.end
  );


  // Hide during instrumental sections
  if (!currentLyric?.text) {

    subtitle.style.display = "none";

    return;
  }


  const original = currentLyric.text;

  const translation =
    currentLyric.translation || "";


  const renderKey = JSON.stringify([
    currentVideoId,
    original,
    translation,
    subtitleMode,
    translationStatus
  ]);


  // Avoid rebuilding DOM every 200ms
  if (subtitle.dataset.renderKey !== renderKey) {

    subtitle.replaceChildren();


    // Original lyrics
    if (
      subtitleMode !== "english" ||
      !translation
    ) {

      const originalLine =
        document.createElement("div");

      originalLine.className =
        "lb-original-line";

      originalLine.textContent = original;

      subtitle.appendChild(originalLine);
    }


    // English translation
    if (
      translation &&
      subtitleMode !== "original"
    ) {

      const translatedLine =
        document.createElement("div");

      translatedLine.className =
        "lb-translated-line";

      translatedLine.textContent = translation;

      subtitle.appendChild(translatedLine);
    }


    // Translation loading indicator
    if (
      translationStatus === "loading" &&
      subtitleMode !== "original"
    ) {

      const loading =
        document.createElement("div");

      loading.className =
        "lb-translation-status";

      loading.textContent =
        "Translating to English...";

      subtitle.appendChild(loading);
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