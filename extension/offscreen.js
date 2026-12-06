console.log("[Audio Engine] Initialized");

let audioStream = null;
let audioContext = null;
let audioSource = null;
let analyser = null;
let monitoringInterval = null;

let latestPlaybackState = null;

let lastPlaybackLog = 0;

// ==========================================
// STOP AUDIO CAPTURE
// ==========================================

async function stopCapture() {

  clearInterval(monitoringInterval);
  monitoringInterval = null;

  // Clear previous playback metadata
  latestPlaybackState = null;
  lastPlaybackLog = 0;

  if (audioSource) {
    audioSource.disconnect();
    audioSource = null;
  }

  if (analyser) {
    analyser.disconnect();
    analyser = null;
  }

  if (audioStream) {

    audioStream.getTracks().forEach(track => {
      track.stop();
    });

    audioStream = null;

  }

  if (audioContext) {

    await audioContext.close();
    audioContext = null;

  }

  console.log("[Audio Engine] Capture stopped");

}


// ==========================================
// START AUDIO CAPTURE
// ==========================================

async function startCapture(streamId) {

  if (audioStream) {
    await stopCapture();
  }

  try {

    audioStream =
      await navigator.mediaDevices.getUserMedia({

        audio: {
          mandatory: {
            chromeMediaSource: "tab",
            chromeMediaSourceId: streamId
          }
        },

        video: false

      });


    audioContext = new AudioContext();

    audioSource =
      audioContext.createMediaStreamSource(
        audioStream
      );


    // Preserve normal audio playback

    audioSource.connect(
      audioContext.destination
    );


    // Analyse captured audio

    analyser = audioContext.createAnalyser();

    analyser.fftSize = 2048;

    audioSource.connect(analyser);

    await audioContext.resume();


    const samples = new Float32Array(
      analyser.fftSize
    );


    // Monitor audio signal strength

    monitoringInterval = setInterval(() => {

      analyser.getFloatTimeDomainData(samples);

      let sum = 0;

      for (const sample of samples) {

        sum += sample * sample;

      }

      const rms = Math.sqrt(
        sum / samples.length
      );

      console.log(
        "[Audio Engine] Signal level:",
        rms.toFixed(5)
      );

    }, 2000);


    audioStream.getAudioTracks().forEach(track => {

      track.addEventListener("ended", () => {

        stopCapture().catch(console.error);

      });

    });


    console.log(
      "[Audio Engine] Capture started successfully"
    );

    console.log(
      "[Audio Engine] Sample rate:",
      audioContext.sampleRate
    );

  } catch (error) {

    await stopCapture();

    throw error;

  }

}

function updatePlaybackState(state) {

  if (
  !audioStream ||
  !state ||
  typeof state !== "object"
) {
  return;
}

  latestPlaybackState = {

    ...state,

    receivedAt: Date.now()

  };

  // Log only once every 5 seconds
  const now = Date.now();

  if (now - lastPlaybackLog >= 5000) {

    console.log(
      "[Audio Engine] Playback State:",
      latestPlaybackState
    );

    lastPlaybackLog = now;

  }

}

// ==========================================
// RECEIVE BACKGROUND MESSAGES
// ==========================================

chrome.runtime.onMessage.addListener(
  (message, sender, sendResponse) => {

    if (message.target !== "offscreen") {
      return;
    }
    if (message.type === "PLAYBACK_STATE") {

  updatePlaybackState(message.payload);

  sendResponse({
    success: true
  });

  return;

}

    if (message.type === "START_AUDIO_CAPTURE") {

      startCapture(message.streamId)

        .then(() => {

          sendResponse({ success: true });

        })

        .catch(error => {

          console.error(
            "[Audio Engine] Capture failed:",
            error
          );

          sendResponse({
            success: false,
            error: error.message
          });

        });

      return true;

    }


    if (message.type === "STOP_AUDIO_CAPTURE") {

      stopCapture()

        .then(() => {

          sendResponse({ success: true });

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

