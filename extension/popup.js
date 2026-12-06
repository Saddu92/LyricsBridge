const DEFAULT_SETTINGS = {

  enabled: true,

  lyricsFormat: "roman",

  showTranslation: true

};


const enabledInput =
  document.getElementById("enabled");

const translationInput =
  document.getElementById("showTranslation");

const formatInputs =
  document.querySelectorAll(
    'input[name="lyricsFormat"]'
  );

const saveStatus =
  document.getElementById("saveStatus");


let settings = { ...DEFAULT_SETTINGS };


// ========================================
// LOAD SAVED SETTINGS
// ========================================

async function loadSettings() {

  const data = await chrome.storage.local.get(
    DEFAULT_SETTINGS
  );

  settings = {
    ...DEFAULT_SETTINGS,
    ...data
  };

  updateControls();

  updatePreview();

}


// ========================================
// UPDATE POPUP CONTROLS
// ========================================

function updateControls() {

  enabledInput.checked = settings.enabled;

  translationInput.checked =
    settings.showTranslation;

  formatInputs.forEach(input => {

    input.checked =
      input.value === settings.lyricsFormat;

  });

}


// ========================================
// SAVE SETTINGS
// ========================================

async function saveSettings(changes) {

  settings = {
    ...settings,
    ...changes
  };

  updatePreview();

  try {

    await chrome.storage.local.set(changes);

    saveStatus.textContent = "Preferences saved";

  } catch (error) {

    saveStatus.textContent = "Unable to save";

    console.error(
      "[LyricBridge Popup]",
      error
    );

  }

}


// ========================================
// UPDATE PREVIEW
// ========================================

function updatePreview() {

  const original =
    document.getElementById("previewOriginal");

  const translation =
    document.getElementById("previewTranslation");

  const disabled =
    document.getElementById("previewDisabled");


  original.style.display = "none";

  translation.style.display = "none";

  disabled.style.display = "none";


  if (
    !settings.enabled ||
    (
      settings.lyricsFormat === "none" &&
      !settings.showTranslation
    )
  ) {

    disabled.style.display = "block";

    return;

  }


  if (settings.lyricsFormat === "original") {

    original.textContent = "മലരേ";

    original.style.display = "block";

  }


  if (settings.lyricsFormat === "roman") {

    original.textContent = "Malare";

    original.style.display = "block";

  }


  if (settings.showTranslation) {

    translation.textContent = "O flower";

    translation.style.display = "block";

  }

}


// ========================================
// EVENT LISTENERS
// ========================================

enabledInput.addEventListener("change", () => {

  saveSettings({
    enabled: enabledInput.checked
  });

});


translationInput.addEventListener("change", () => {

  saveSettings({
    showTranslation: translationInput.checked
  });

});


formatInputs.forEach(input => {

  input.addEventListener("change", () => {

    if (input.checked) {

      saveSettings({
        lyricsFormat: input.value
      });

    }

  });

});


loadSettings().catch(error => {

  console.error(
    "[LyricBridge Popup] Settings error:",
    error
  );

  updateControls();

  updatePreview();

});

// ==========================================
// AUTOMATIC SYNCHRONIZATION CONTROLS
// ==========================================

const captureButton =
  document.getElementById("captureButton");

const captureStatus =
  document.getElementById("captureStatus");

const captureIndicator =
  document.getElementById("captureIndicator");

const captureError =
  document.getElementById("captureError");

let isAudioCapturing = false;

let captureBusy = false;


// ==========================================
// 1. UPDATE CAPTURE UI
// ==========================================

function updateCaptureUI(capturing, status = "") {

  isAudioCapturing = capturing;

  captureIndicator.classList.toggle(
    "active",
    capturing
  );

  captureButton.classList.toggle(
    "stop",
    capturing
  );

  captureStatus.textContent =
    status || (
      capturing
        ? "Audio capture active"
        : "Audio capture inactive"
    );

  captureButton.textContent =
    capturing
      ? "Stop Audio Capture"
      : "Enable Auto Sync";

  captureButton.disabled = captureBusy;

}


// ==========================================
// 2. GET CURRENT ACTIVE TAB
// ==========================================

async function getActiveYouTubeTab() {

  const [tab] = await chrome.tabs.query({

    active: true,

    currentWindow: true

  });

  if (
    !tab ||
    !tab.url?.startsWith(
      "https://www.youtube.com/watch?"
    )
  ) {

    throw new Error(
      "Please open a YouTube video first."
    );

  }

  return tab;

}


// ==========================================
// 3. CHECK ACTUAL CAPTURE STATUS
// ==========================================

async function refreshCaptureStatus() {

  try {

    const response =
      await chrome.runtime.sendMessage({

        type: "GET_CAPTURE_STATUS"

      });

    if (!response?.success) {

      throw new Error(
        response?.error ||
        "Unable to check capture status"
      );

    }

    updateCaptureUI(

      response.capturing,

      response.status === "pending"
        ? "Audio capture starting..."
        : ""

    );

  } catch (error) {

    captureStatus.textContent =
      "Unable to check capture status";

    captureError.textContent =
      error.message;

    captureButton.disabled = true;

  }

}


// ==========================================
// 4. START AUDIO CAPTURE
// ==========================================

async function enableAutoSync() {

  const tab = await getActiveYouTubeTab();

  const response =
    await chrome.runtime.sendMessage({

      type: "START_AUDIO_CAPTURE",

      tabId: tab.id

    });

  if (!response?.success) {

    throw new Error(
      response?.error ||
      "Unable to start audio capture"
    );

  }

  console.log(
    "[Popup] Audio capture started"
  );

}


// ==========================================
// 5. STOP AUDIO CAPTURE
// ==========================================

async function disableAutoSync() {

  const response =
    await chrome.runtime.sendMessage({

      type: "STOP_AUDIO_CAPTURE"

    });

  if (!response?.success) {

    throw new Error(
      response?.error ||
      "Unable to stop audio capture"
    );

  }

  console.log(
    "[Popup] Audio capture stopped"
  );

}


// ==========================================
// 6. HANDLE BUTTON CLICK
// ==========================================

captureButton.addEventListener(
  "click",
  async () => {

    if (captureBusy) return;

    captureBusy = true;

    captureButton.disabled = true;

    captureError.textContent = "";

    try {

      if (isAudioCapturing) {

        captureStatus.textContent =
          "Stopping audio capture...";

        await disableAutoSync();

      } else {

        captureStatus.textContent =
          "Starting audio capture...";

        await enableAutoSync();

      }

    } catch (error) {

      console.error(
        "[Popup] Capture error:",
        error
      );

      captureError.textContent =
        error.message;

    } finally {

      captureBusy = false;

      await refreshCaptureStatus();

    }

  }
);


// ==========================================
// 7. INITIALIZE CAPTURE STATUS
// ==========================================

refreshCaptureStatus();


// Refresh status while popup remains open

setInterval(() => {

  if (!captureBusy) {

    refreshCaptureStatus();

  }

}, 2000);