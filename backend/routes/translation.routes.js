// import express from "express";
// import {
//   translateLyrics
// } from "../services/translation.services.js";

// const router = express.Router();

// router.post("/", async (req, res) => {

//   try {
//     const { lyrics } = req.body;

//     if (
//       !Array.isArray(lyrics) ||
//       lyrics.length === 0 ||
//       lyrics.length > 300
//     ) {
//       return res.status(400).json({
//         success: false,
//         message: "Invalid lyrics array"
//       });
//     }

//     const isValid = lyrics.every(line =>
//       line &&
//       typeof line.text === "string" &&
//       line.text.length <= 1000 &&
//       Number.isFinite(line.start) &&
//       Number.isFinite(line.end) &&
//       line.start >= 0 &&
//       line.end >= line.start
//     );

//     if (!isValid) {
//       return res.status(400).json({
//         success: false,
//         message: "Invalid lyric format"
//       });
//     }

//     console.log(
//       "Translating lyrics:",
//       lyrics.length,
//       "lines"
//     );

//     const translatedLyrics =
//       await translateLyrics(lyrics);

//     return res.json({
//       success: true,
//       lyrics: translatedLyrics
//     });

//   } catch (error) {

//     console.error(
//       "Translation error:",
//       error.message
//     );

//     return res.status(500).json({
//       success: false,
//       message: "Unable to translate lyrics"
//     });
//   }
// });

// export default router;

import express from "express";

import { translateLyrics } from
  "../services/translation.services.js";

const router = express.Router();

router.post("/", async (req, res) => {

  try {

    const { lyrics } = req.body;

    if (
      !Array.isArray(lyrics) ||
      lyrics.length === 0 ||
      lyrics.length > 300
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid lyrics array"
      });
    }

    const isValid = lyrics.every(line =>
      line &&
      typeof line.text === "string" &&
      line.text.length <= 500 &&
      Number.isFinite(line.start) &&
      Number.isFinite(line.end) &&
      line.start >= 0 &&
      line.end >= line.start
    );

    if (!isValid) {
      return res.status(400).json({
        success: false,
        message: "Invalid lyric format"
      });
    }

    const startTime = Date.now();

    const result = await translateLyrics(lyrics);

    return res.json({
      success: true,

      provider: result.provider,

      processingTime: Date.now() - startTime,

      lyrics: result.lyrics
    });

  } catch (error) {

    console.error(
      "[Translation Error]",
      error.message
    );

    return res.status(503).json({
      success: false,

      message: "Translation unavailable",

      fallback: "original"
    });
  }
});

export default router;