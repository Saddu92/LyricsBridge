

import { geminiTranslate } from
  "../providers/gemini.provider.js";

import { googleTranslate } from
  "../providers/googleTranslate.provider.js";


// Check whether fallback is appropriate
function isFallbackEligible(error) {
  const status = Number(
    error.status || error.statusCode || error.code
  );

  return (
    [408, 429, 500, 502, 503, 504].includes(status) ||

    error.name === "TimeoutError" ||

    error.name === "AbortError" ||

    error.message === "Incomplete translation received"
  );
}


// Validate translated lines
function validateTranslation(input, output) {

  if (!Array.isArray(output)) {
    throw new Error("Incomplete translation received");
  }

  const translationMap = new Map(
    output.map(line => [
      line.id,
      line.translation
    ])
  );

  const valid =
    output.length === input.length &&

    translationMap.size === input.length &&

    input.every(line =>
      typeof translationMap.get(line.id) === "string" &&
      translationMap.get(line.id).trim() !== ""
    );

  if (!valid) {
    throw new Error("Incomplete translation received");
  }

  return translationMap;
}


// Main translation function
// export async function translateLyrics(lyrics) {

//   const input = lyrics
//     .map((line, index) => ({
//       id: index,
//       text: line.text
//     }))
//     .filter(line => line.text.trim() !== "");

//   if (input.length === 0) {
//     return {
//       provider: "none",

//       lyrics: lyrics.map(line => ({
//         ...line,
//         translation: ""
//       }))
//     };
//   }

//   const mode =
//     process.env.TRANSLATION_PROVIDER || "auto";

//   let translationMap;
//   let provider;


//   // Google-only testing mode
//   if (mode === "google") {

//     console.log("[Translation] Using Google Translate");

//     const output = await googleTranslate(input);

//     translationMap =
//       validateTranslation(input, output);

//     provider = "google";

//   } else {

//     try {

//       console.log("[Translation] Using Gemini");

//       const output = await geminiTranslate(input);

//       translationMap =
//         validateTranslation(input, output);

//       provider = "gemini";

//     } catch (error) {

//       console.error(
//         "[Gemini] Failed:",
//         error.status || error.name
//       );

//       if (
//         mode === "gemini" ||
//         !isFallbackEligible(error)
//       ) {
//         throw error;
//       }

//       console.log(
//         "[Translation] Switching to Google Translate"
//       );

//       const output = await googleTranslate(input);

//       translationMap =
//         validateTranslation(input, output);

//       provider = "google";
//     }
//   }


//   // Merge translations with original timestamps
//   const translatedLyrics = lyrics.map(
//     (line, index) => ({
//       ...line,

//       translation:
//         translationMap.get(index) || ""
//     })
//   );

//   return {
//     provider,
//     lyrics: translatedLyrics
//   };
// }


export async function translateLyrics(lyrics) {

  const startTime = Date.now();

  const input = lyrics
    .map((line, index) => ({
      id: index,
      text: line.text
    }))
    .filter(line => line.text.trim() !== "");

  if (input.length === 0) {
    return {
      provider: "none",
      lyrics: lyrics.map(line => ({
        ...line,
        translation: ""
      }))
    };
  }

  const mode =
    process.env.TRANSLATION_PROVIDER || "auto";

  let translationMap;
  let provider;

  console.log("\n================================");
  console.log("[LyricBridge] Translation started");
  console.log("[LyricBridge] Mode:", mode);
  console.log("[LyricBridge] Total lines:", input.length);
  console.log("================================");


  // Google-only mode for development testing
  if (mode === "google") {

    console.warn(
      "[Translation] Google-only testing mode"
    );

    const output = await googleTranslate(input);

    translationMap =
      validateTranslation(input, output);

    provider = "google";

  } else {

    // Always try Gemini first
    try {

      console.log(
        "[Gemini] PRIMARY PROVIDER SELECTED"
      );

      console.log(
        "[Gemini] Model:",
        process.env.GEMINI_MODEL
      );

      const output = await geminiTranslate(input);

      translationMap =
        validateTranslation(input, output);

      provider = "gemini";

      console.log(
        "[Gemini] Translation successful"
      );

    } catch (error) {

      console.error(
        "[Gemini] Translation failed"
      );

      console.error(
        "[Gemini] Error status:",
        error.status || error.code || "Unknown"
      );

      console.error(
        "[Gemini] Reason:",
        error.message
      );

      if (
        mode === "gemini" ||
        !isFallbackEligible(error)
      ) {

        console.error(
          "[Translation] Fallback not permitted"
        );

        throw error;
      }

      console.warn(
        "[Fallback] Switching to Google Translate"
      );

      const output = await googleTranslate(input);

      translationMap =
        validateTranslation(input, output);

      provider = "google";

      console.log(
        "[Google Translate] Translation successful"
      );
    }
  }


  // Preserve original timestamps
  const translatedLyrics = lyrics.map(
    (line, index) => ({
      ...line,

      translation:
        translationMap.get(index) || ""
    })
  );


  // Final translation report
  console.log("\n================================");

  console.log(
    "[Translation] FINAL PROVIDER:",
    provider.toUpperCase()
  );

  console.log(
    "[Translation] Total processing time:",
    Date.now() - startTime,
    "ms"
  );

  console.log(
    "[Translation] Total translated lines:",
    input.length
  );

  console.log("================================");


  // Preview translation quality in development
  if (process.env.DEBUG_TRANSLATION === "true") {

    console.table(
      translatedLyrics
        .filter(line => line.text.trim())
        .slice(0, 10)
        .map(line => ({
          Time: line.start,
          Original: line.text,
          English: line.translation
        }))
    );

  }

  return {
    provider,
    lyrics: translatedLyrics
  };
}