const BACKEND_URL = "https://lyricsbridge.onrender.com";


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

  return {
    success: true,
    results: await response.json()
  };
}


// ==========================================
// 2. COMMON BACKEND API HELPER
// ==========================================

async function backendRequest(
  path,
  body,
  timeout = 15000
) {

  const response = await fetch(
    `${BACKEND_URL}${path}`,
    {
      method: body === undefined ? "GET" : "POST",

      headers: {
        "Content-Type": "application/json"
      },

      ...(body === undefined
        ? {}
        : { body: JSON.stringify(body) }),

      signal: AbortSignal.timeout(timeout)
    }
  );

  const data = await response.json();

  if (!response.ok || !data.success) {
    const error = new Error(
      data.errorCode
        ? `${data.errorCode}: ${data.message || "Backend request failed"}`
        : data.message || "Backend request failed"
    );
    error.code = data.errorCode;
    error.providerAttempts = Array.isArray(data.providerAttempts)
      ? data.providerAttempts
      : [];
    throw error;
  }

  return data;
}


// ==========================================
// 3. HANDLE CONTENT SCRIPT MESSAGES
// ==========================================

chrome.runtime.onMessage.addListener(
  (request, sender, sendResponse) => {

    if (
      !sender.tab ||
      !sender.url?.startsWith(
        "https://www.youtube.com/"
      )
    ) {
      return;
    }

    let task;

    switch (request.type) {

      // Search LRCLIB
      case "SEARCH_LYRICS":

        task = searchLyrics(request.query);

        break;


      // Translate lyrics
      case "TRANSLATE_LYRICS":

        task = backendRequest(
          "/api/translate",
          {
            lyrics: request.lyrics,
            videoId: request.videoId
          },
          120000
        );

        break;


      // Check Redis synchronization cache
      case "CHECK_SYNC_CACHE":

        task = backendRequest(
          `/api/alignment/cache/${encodeURIComponent(
            request.videoId
          )}`
        );

        break;


      // Start or join Gemini alignment job
      case "START_ALIGNMENT":

        task = backendRequest(
          "/api/alignment/jobs",
          request.input
        );

        break;


      // Check background job status
      case "GET_ALIGNMENT_STATUS":

        task = backendRequest(
          `/api/alignment/jobs/${encodeURIComponent(
            request.jobId
          )}`
        );

        break;


      default:
        return;

    }

    task
      .then(sendResponse)
      .catch(error => {

        sendResponse({
          success: false,
          error: error.message
        });

      });

    return true;

  }
);