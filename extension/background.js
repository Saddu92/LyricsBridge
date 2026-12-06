console.log("[LyricBridge Background] Initialized");

const BACKEND_URL = "http://127.0.0.1:5000";

const OFFSCREEN_DOCUMENT = "offscreen.html";

let creatingOffscreen = null;
let captureOperation = null;


// ==========================================
// 1. SEARCH LYRICS
// ==========================================

async function searchLyrics(query) {

  const url =
    `https://lrclib.net/api/search?q=${encodeURIComponent(query)}`;

  const response = await fetch(url, {

    signal: AbortSignal.timeout(15000)

  });

  if (!response.ok) {

    throw new Error(
      `Lyrics API error: ${response.status}`
    );

  }

  return await response.json();

}


// ==========================================
// 2. TRANSLATE LYRICS
// ==========================================

async function translateLyrics(lyrics) {

  const response = await fetch(
    `${BACKEND_URL}/api/translate`,
    {

      method: "POST",

      headers: {
        "Content-Type": "application/json"
      },

      body: JSON.stringify({ lyrics }),

      signal: AbortSignal.timeout(120000)

    }
  );

  const data = await response.json();

  if (!response.ok || !data.success) {

    throw new Error(
      data.message || "Translation failed"
    );

  }

  return data;

}


// ==========================================
// 3. CHECK OFFSCREEN DOCUMENT
// ==========================================

async function hasOffscreenDocument() {

  const documentUrl =
    chrome.runtime.getURL(OFFSCREEN_DOCUMENT);

  const contexts =
    await chrome.runtime.getContexts({

      contextTypes: ["OFFSCREEN_DOCUMENT"],

      documentUrls: [documentUrl]

    });

  return contexts.length > 0;

}


// ==========================================
// 4. CREATE OFFSCREEN DOCUMENT
// ==========================================

async function ensureOffscreenDocument() {

  if (creatingOffscreen) {

    await creatingOffscreen;
    return;

  }

  if (await hasOffscreenDocument()) {
    return;
  }

  if (!creatingOffscreen) {

    creatingOffscreen =
      chrome.offscreen.createDocument({

        url: OFFSCREEN_DOCUMENT,

        reasons: ["USER_MEDIA"],

        justification:
          "Capture user-authorized YouTube tab audio for automatic lyrics synchronization."

      });

  }

  try {

    await creatingOffscreen;

    console.log(
      "[Audio Capture] Offscreen document ready"
    );

  } finally {

    creatingOffscreen = null;

  }

}


// ==========================================
// 5. GET CAPTURE STATUS
// ==========================================

async function getCaptureStatus() {

  const capturedTabs =
    await chrome.tabCapture.getCapturedTabs();

  const activeCapture = capturedTabs.find(
    tab =>
      tab.status === "active" ||
      tab.status === "pending"
  );

  return {

    capturing: Boolean(activeCapture),

    tabId: activeCapture?.tabId ?? null,

    status: activeCapture?.status || "inactive"

  };

}


// ==========================================
// 6. START AUDIO CAPTURE
// ==========================================

async function startAudioCapture(tabId) {

  if (!Number.isInteger(tabId)) {

    throw new Error("Invalid tab ID");

  }

  const tab = await chrome.tabs.get(tabId);

  if (
    !tab.url ||
    !tab.url.startsWith(
      "https://www.youtube.com/watch?"
    )
  ) {

    throw new Error(
      "Please open a YouTube video first"
    );

  }

  const currentCapture =
    await getCaptureStatus();

  if (currentCapture.capturing) {

    if (currentCapture.tabId === tabId) {

      return {

        success: true,

        alreadyCapturing: true,

        tabId

      };

    }

    throw new Error(
      "Stop the existing audio capture first"
    );

  }

  console.log(
    "[Audio Capture] Starting for tab:",
    tabId
  );

  try {

    // Prepare the hidden audio document

    await ensureOffscreenDocument();


    // Obtain authorized media stream ID

    const streamId =
      await chrome.tabCapture.getMediaStreamId({

        targetTabId: tabId

      });

    console.log(
      "[Audio Capture] Stream ID obtained"
    );


    // Forward stream ID to offscreen document

    const response =
      await chrome.runtime.sendMessage({

        target: "offscreen",

        type: "START_AUDIO_CAPTURE",

        streamId

      });

    if (!response?.success) {

      throw new Error(
        response?.error ||
        "Unable to start audio capture"
      );

    }

    console.log(
      "[Audio Capture] Started successfully"
    );

    return {

      success: true,

      tabId

    };

  } catch (error) {

    // Clean up incomplete capture

    if (await hasOffscreenDocument()) {

      await chrome.offscreen.closeDocument()
        .catch(console.error);

    }

    throw error;

  }

}


// ==========================================
// 7. STOP AUDIO CAPTURE
// ==========================================

async function stopAudioCapture() {

  console.log(
    "[Audio Capture] Stopping..."
  );

  if (await hasOffscreenDocument()) {

    try {

      await chrome.runtime.sendMessage({

        target: "offscreen",

        type: "STOP_AUDIO_CAPTURE"

      });

    } finally {

      await chrome.offscreen.closeDocument();

    }

  }

  console.log(
    "[Audio Capture] Stopped successfully"
  );

  return { success: true };

}


// ==========================================
// 8. SERIALIZE CAPTURE OPERATIONS
// ==========================================

async function runCaptureOperation(operation) {

  if (captureOperation) {

    throw new Error(
      "An audio capture operation is already running"
    );

  }

  captureOperation = Promise.resolve()
    .then(operation);

  try {

    return await captureOperation;

  } finally {

    captureOperation = null;

  }

}


// ==========================================
// 9. MONITOR CAPTURE STATUS
// ==========================================

chrome.tabCapture.onStatusChanged.addListener(
  info => {

    console.log(
      "[Audio Capture] Status:",
      info.status,
      "| Tab:",
      info.tabId
    );

  }
);

async function forwardPlaybackToAudioEngine(
  state,
  tabId
) {

  const capture = await getCaptureStatus();

  // Ignore metadata when capture is inactive
  if (!capture.capturing) {
    return;
  }

  // Only accept metadata from the captured tab
  if (capture.tabId !== tabId) {
    return;
  }

  // Ensure the audio engine exists
  if (!(await hasOffscreenDocument())) {
    return;
  }

  await chrome.runtime.sendMessage({

    target: "offscreen",

    type: "PLAYBACK_STATE",

    payload: {

      ...state,

      tabId

    }

  });

}
// ==========================================
// 10. MESSAGE HANDLER
// ==========================================

chrome.runtime.onMessage.addListener(
  (request, sender, sendResponse) => {

    // Ignore messages intended for offscreen

    if (request.target === "offscreen") {
      return;
    }


    // Validate extension sender

    if (sender.id !== chrome.runtime.id) {
      return;
    }


    const isPopup =
      sender.url ===
      chrome.runtime.getURL("popup.html");

    const isYouTube =
      Boolean(sender.tab) &&
      sender.url?.startsWith(
        "https://www.youtube.com/"
      );


    // ======================================
    // POPUP: START AUDIO CAPTURE
    // ======================================

    if (
      isPopup &&
      request.type === "START_AUDIO_CAPTURE"
    ) {

      runCaptureOperation(
        () => startAudioCapture(request.tabId)
      )

        .then(sendResponse)

        .catch(error => {

          console.error(
            "[Audio Capture] Start failed:",
            error.message
          );

          sendResponse({

            success: false,

            error: error.message

          });

        });

      return true;

    }


    // ======================================
    // POPUP: STOP AUDIO CAPTURE
    // ======================================

    if (
      isPopup &&
      request.type === "STOP_AUDIO_CAPTURE"
    ) {

      runCaptureOperation(stopAudioCapture)

        .then(sendResponse)

        .catch(error => {

          sendResponse({

            success: false,

            error: error.message

          });

        });

      return true;

    }


    // ======================================
    // POPUP: GET AUDIO CAPTURE STATUS
    // ======================================

    if (
      isPopup &&
      request.type === "GET_CAPTURE_STATUS"
    ) {

      getCaptureStatus()

        .then(status => {

          sendResponse({

            success: true,

            ...status

          });

        })

        .catch(error => {

          sendResponse({

            success: false,

            error: error.message

          });

        });

      return true;

    }


    // Only YouTube content scripts can
    // request lyrics and translations

    if (!isYouTube) {
      return;
    }

    if (request.type === "PLAYBACK_STATE") {

  forwardPlaybackToAudioEngine(
    request.payload,
    sender.tab.id
  )
    .then(() => {

      sendResponse({
        success: true
      });

    })
    .catch((error) => {

      sendResponse({
        success: false,
        error: error.message
      });

    });

  return true;

}

    // ======================================
    // SEARCH LYRICS
    // ======================================

    if (request.type === "SEARCH_LYRICS") {

      searchLyrics(request.query)

        .then(results => {

          sendResponse({

            success: true,

            results

          });

        })

        .catch(error => {

          sendResponse({

            success: false,

            error: error.message

          });

        });

      return true;

    }


    // ======================================
    // TRANSLATE LYRICS
    // ======================================

    if (request.type === "TRANSLATE_LYRICS") {

      translateLyrics(request.lyrics)

        .then(result => {

          sendResponse({

            success: true,

            provider: result.provider,

            processingTime:
              result.processingTime,

            lyrics: result.lyrics

          });

        })

        .catch(error => {

          sendResponse({

            success: false,

            error: error.message

          });

        });

      return true;

    }

  }
);