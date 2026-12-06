// (() => {
//   console.log("[LyricBridge Player] Initialized");

//   function broadcastPlayerInfo() {
//     if (window.location.pathname !== "/watch") {
//       return;
//     }

//     const player = document.querySelector("#movie_player");

//     if (!player) return;

//     const video = player.querySelector("video");

//     if (!video) return;

//     if (player.classList.contains("ad-showing")) {
//       return;
//     }

//     try {
//       const data = player.getVideoData?.();

//       if (!data) return;

//       const urlVideoId = new URLSearchParams(
//         window.location.search
//       ).get("v");

//       const videoId = data.video_id;
//       const title = data.title?.trim();
//       const duration = video.duration;

//       // Wait until the actual player matches the URL
//       if (!videoId || videoId !== urlVideoId) {
//         return;
//       }

//       if (!title) return;

//       if (
//         !Number.isFinite(duration) ||
//         duration <= 0 ||
//         video.readyState < 1
//       ) {
//         return;
//       }

//       window.postMessage(
//         {
//           source: "LYRICBRIDGE_PLAYER",
//           type: "VIDEO_INFO",
//           payload: {
//             videoId,
//             title,
//             author: data.author || "",
//             duration
//           }
//         },
//         window.location.origin
//       );

//     } catch (error) {
//       console.error(
//         "[LyricBridge Player] Error:",
//         error
//       );
//     }
//   }

//   setInterval(broadcastPlayerInfo, 500);

// })();


(() => {

  console.log("[LyricBridge Player] Initialized");

  const MONITOR_INTERVAL = 250;

  let lastVideoId = null;
  let lastVideo = null;
  let playbackEpoch = 0;

  let previousTime = null;
  let previousWallTime = null;
  let previousPlaying = false;
  let previousRate = 1;
  let previousAd = false;

  let eventController = null;


  // ==========================================
  // RESET PLAYBACK CONTINUITY
  // ==========================================

  function resetContinuity(reason) {

    playbackEpoch++;

    previousTime = null;
    previousWallTime = null;
    previousPlaying = false;

    console.log(
      "[Player] Continuity reset:",
      reason,
      "| Epoch:",
      playbackEpoch
    );

  }


  // ==========================================
  // ATTACH VIDEO EVENT LISTENERS
  // ==========================================

  function attachVideoEvents(video) {

    if (lastVideo === video) return;

    eventController?.abort();

    eventController = new AbortController();

    lastVideo = video;

    resetContinuity("Video element changed");

    const events = [
      "seeking",
      "seeked",
      "pause",
      "waiting",
      "playing",
      "ratechange",
      "ended"
    ];

    for (const event of events) {

      video.addEventListener(
        event,
        () => resetContinuity(event),
        {
          signal: eventController.signal
        }
      );

    }

  }


  // ==========================================
  // SEND MESSAGE TO CONTENT SCRIPT
  // ==========================================

  function broadcast(type, payload) {

    window.postMessage({

      source: "LYRICBRIDGE_PLAYER",

      type,

      payload

    }, window.location.origin);

  }


  // ==========================================
  // MONITOR YOUTUBE PLAYER
  // ==========================================

  function monitorPlayer() {

    if (window.location.pathname !== "/watch") {

      if (lastVideoId !== null) {

        lastVideoId = null;

        resetContinuity("Left watch page");

        broadcast("PLAYBACK_STATE", {
          videoId: null,
          isPlaying: false,
          playbackEpoch
        });

      }

      return;

    }

    const player =
      document.querySelector("#movie_player");

    const video =
      player?.querySelector("video");

    if (!player || !video) return;

    attachVideoEvents(video);

    try {

      const data = player.getVideoData?.();

      if (!data) return;

      const urlVideoId =
        new URLSearchParams(
          window.location.search
        ).get("v");

      const videoId = data.video_id;

      const title = data.title?.trim();

      const duration = video.duration;

      const isAd =
        player.classList.contains("ad-showing");

      const currentTime = video.currentTime;

      const playbackRate = video.playbackRate;

      const wallTime = performance.now();


      // Detect advertisements

      if (isAd !== previousAd) {

        resetContinuity(
          isAd
            ? "Advertisement started"
            : "Advertisement ended"
        );

        previousAd = isAd;

      }


      // Reject stale video metadata

      if (!videoId || videoId !== urlVideoId) {

        broadcast("PLAYBACK_STATE", {
          videoId: null,
          isPlaying: false,
          playbackEpoch
        });

        return;

      }


      // Detect playlist navigation

      if (videoId !== lastVideoId) {

        lastVideoId = videoId;

        resetContinuity("Song changed");

      }


      // Check whether audio can be sampled

      const isPlaying =
        !video.paused &&
        !video.ended &&
        !video.seeking &&
        !isAd &&
        video.readyState >= 3;


      // Detect unexpected playback jumps

      if (
        previousTime !== null &&
        previousWallTime !== null &&
        previousPlaying &&
        isPlaying
      ) {

        const elapsed =
          (wallTime - previousWallTime) / 1000;

        const expectedTime =
          previousTime +
          elapsed * previousRate;

        const difference =
          Math.abs(currentTime - expectedTime);

        if (difference > 0.75) {

          resetContinuity(
            "Playback discontinuity"
          );

        }

      }


      // Preserve existing song detection

      if (
        !isAd &&
        title &&
        Number.isFinite(duration) &&
        duration > 0 &&
        video.readyState >= 1
      ) {

        broadcast("VIDEO_INFO", {

          videoId,

          title,

          author: data.author || "",

          duration

        });

      }


      // New synchronization metadata

      broadcast("PLAYBACK_STATE", {

        videoId,

        currentTime,

        duration,

        playbackRate,

        paused: video.paused,

        seeking: video.seeking,

        isPlaying,

        isAd,

        readyState: video.readyState,

        playbackEpoch,

        capturedAt: Date.now()

      });


      // Store previous playback state

      previousTime = currentTime;

      previousWallTime = wallTime;

      previousPlaying = isPlaying;

      previousRate = playbackRate;

    } catch (error) {

      console.error(
        "[LyricBridge Player] Error:",
        error
      );

    }

  }


  setInterval(
    monitorPlayer,
    MONITOR_INTERVAL
  );

})(); 