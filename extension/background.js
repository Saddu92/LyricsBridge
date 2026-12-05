// console.log("LyricBridge background worker loaded");

// async function searchLyrics(query) {
//   const url =
//     `https://lrclib.net/api/search?q=${encodeURIComponent(query)}`;

//   const response = await fetch(url);

//   if (!response.ok) {
//     throw new Error(`Lyrics API error: ${response.status}`);
//   }

//   return await response.json();
// }

// chrome.runtime.onMessage.addListener(
//   (request, sender, sendResponse) => {

//     if (request.type !== "SEARCH_LYRICS") {
//       return;
//     }

//     searchLyrics(request.query)
//       .then((results) => {
//         sendResponse({
//           success: true,
//           results: results
//         });
//       })
//       .catch((error) => {
//         sendResponse({
//           success: false,
//           error: error.message
//         });
//       });

//     return true;
//   }
// );



console.log("[LyricBridge Background] Initialized");

const BACKEND_URL = "http://127.0.0.1:5000";


// 1. Search lyrics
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


// 2. Translate lyrics
async function translateLyrics(lyrics) {

  const response = await fetch(
    `${BACKEND_URL}/api/translate`,
    {
      method: "POST",

      headers: {
        "Content-Type": "application/json"
      },

      body: JSON.stringify({
        lyrics
      }),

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


// 3. Handle messages from content.js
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


    // Lyrics retrieval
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


    // Lyrics translation
    if (request.type === "TRANSLATE_LYRICS") {

      translateLyrics(request.lyrics)

        .then(result => {
          sendResponse({
            success: true,
            provider: result.provider,
            processingTime: result.processingTime,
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