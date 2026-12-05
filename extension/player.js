(() => {
  console.log("[LyricBridge Player] Initialized");

  function broadcastPlayerInfo() {
    if (window.location.pathname !== "/watch") {
      return;
    }

    const player = document.querySelector("#movie_player");

    if (!player) return;

    const video = player.querySelector("video");

    if (!video) return;

    if (player.classList.contains("ad-showing")) {
      return;
    }

    try {
      const data = player.getVideoData?.();

      if (!data) return;

      const urlVideoId = new URLSearchParams(
        window.location.search
      ).get("v");

      const videoId = data.video_id;
      const title = data.title?.trim();
      const duration = video.duration;

      // Wait until the actual player matches the URL
      if (!videoId || videoId !== urlVideoId) {
        return;
      }

      if (!title) return;

      if (
        !Number.isFinite(duration) ||
        duration <= 0 ||
        video.readyState < 1
      ) {
        return;
      }

      window.postMessage(
        {
          source: "LYRICBRIDGE_PLAYER",
          type: "VIDEO_INFO",
          payload: {
            videoId,
            title,
            author: data.author || "",
            duration
          }
        },
        window.location.origin
      );

    } catch (error) {
      console.error(
        "[LyricBridge Player] Error:",
        error
      );
    }
  }

  setInterval(broadcastPlayerInfo, 500);

})();