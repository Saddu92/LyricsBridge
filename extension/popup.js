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