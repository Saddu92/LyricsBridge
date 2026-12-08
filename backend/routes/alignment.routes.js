import express from "express";

import {
  createAlignmentJob,
  getAlignmentJob
} from "../services/alignment-job.service.js";

import {
  getCachedSync
} from "../services/sync-cache.service.js";

import {
  validateAlignmentInput
} from "../services/alignment-validation.service.js";

const router = express.Router();


// 1. Check synchronization cache

router.get("/cache/:videoId", async (req, res) => {

  const { videoId } = req.params;

  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {

    return res.status(400).json({
      success: false,
      message: "Invalid video ID"
    });

  }

  try {

    const cached = await getCachedSync(videoId);

    return res.json({
      success: true,
      cached: Boolean(cached),
      result: cached || null
    });

  } catch (error) {

    console.error(
      "[Alignment API]",
      error.message
    );

    return res.status(500).json({
      success: false,
      message: "Unable to check synchronization cache"
    });

  }

});


// 2. Create alignment job

router.post("/jobs", async (req, res) => {

  console.log(
  "[Alignment API] REQUEST RECEIVED |",
  req.body?.videoId
);
  const input = {

    videoId: req.body?.videoId,

    duration: req.body?.duration,

    lyrics: req.body?.lyrics,

    metadata: req.body?.metadata || {}

  };

  try {

    validateAlignmentInput(input);

  } catch (error) {

    return res.status(400).json({
      success: false,
      message: error.message
    });

  }

  try {

    const job = await createAlignmentJob(input);

    return res.status(
      job.status === "completed" ? 200 : 202
    ).json({
      success: true,
      ...job
    });

  } catch (error) {

    console.error(
      "[Alignment API]",
      error.message
    );

    if (error.message === "Alignment queue is full") {

      return res.status(429).json({
        success: false,
        message: "Alignment queue is full"
      });

    }

    return res.status(500).json({
      success: false,
      message: "Unable to create alignment job"
    });

  }

});


// 3. Get alignment job status

router.get("/jobs/:jobId", (req, res) => {

  const job = getAlignmentJob(req.params.jobId);

  if (!job) {

    return res.status(404).json({
      success: false,
      message: "Alignment job not found"
    });

  }

  return res.json({
    success: true,
    ...job
  });

});


export default router;