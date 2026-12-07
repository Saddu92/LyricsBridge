
const DEFAULT_SETTINGS = {
  enabled: true,
  lyricsFormat: "roman",
  showTranslation: true
};

const enabledInput = document.getElementById("enabled");
const translationInput = document.getElementById("showTranslation");

const formatInputs = document.querySelectorAll(
  'input[name="lyricsFormat"]'
);

const saveStatus = document.getElementById("saveStatus");
const subtitleNotice = document.getElementById("subtitleNotice");
const version = document.getElementById("version");

let settings = { ...DEFAULT_SETTINGS };
let statusTimer;
let saveQueue = Promise.resolve();

// Display version directly from manifest.json
version.textContent = `v${chrome.runtime.getManifest().version}`;

// Load stored preferences
async function loadSettings() {
  settings = await chrome.storage.local.get(DEFAULT_SETTINGS);
  updateControls();
}

// Synchronize controls with settings
function updateControls() {
  enabledInput.checked = settings.enabled;
  translationInput.checked = settings.showTranslation;

  formatInputs.forEach(input => {
    input.checked = input.value === settings.lyricsFormat;
  });

  subtitleNotice.hidden = !(
    settings.enabled &&
    settings.lyricsFormat === "none" &&
    !settings.showTranslation
  );
}

// Display temporary save feedback
function showStatus(message, isError = false) {
  clearTimeout(statusTimer);

  saveStatus.textContent = message;
  saveStatus.classList.toggle("error", isError);

  if (!isError) {
    statusTimer = setTimeout(() => {
      saveStatus.textContent = "Auto-save";
    }, 1800);
  }
}

// Save preferences sequentially
function saveSettings(changes) {
  saveQueue = saveQueue.then(async () => {
    const previousSettings = { ...settings };

    try {
      await chrome.storage.local.set(changes);

      settings = {
        ...settings,
        ...changes
      };

      updateControls();
      showStatus("✓ Saved");

    } catch (error) {
      settings = previousSettings;

      updateControls();
      showStatus("Unable to save", true);

      console.error("[LyricBridge Popup]", error);
    }
  });

  return saveQueue;
}

// Register settings listeners
function registerListeners() {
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
}

// Initialize popup
async function init() {
  try {
    await loadSettings();
  } catch (error) {
    console.error("[LyricBridge Popup]", error);
    updateControls();
    showStatus("Unable to load", true);
  }

  registerListeners();
}

init();
