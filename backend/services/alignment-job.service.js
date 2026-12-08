import { randomUUID, createHash } from "node:crypto";

import { alignWithSarvam } from
  "../providers/sarvam.alignment.provider.js";

import {
  getCachedSync,
  saveCachedSync
} from "./sync-cache.service.js";

import {
  validateAlignmentInput
} from "./alignment-validation.service.js";


// ==========================================
// CONFIGURATION
// ==========================================

const JOB_TTL = 30 * 60 * 1000;

const MAX_CONCURRENT_JOBS = 1;

const MAX_PENDING_JOBS = 20;


// ==========================================
// IN-MEMORY JOB STORAGE
// ==========================================

const jobs = new Map();

const activeJobs = new Map();

const jobQueue = [];

let runningJobs = 0;


// ==========================================
// GENERATE REQUEST IDENTITY
// ==========================================

function generateRequestKey(input) {

  const hash = createHash("sha256")
    .update(JSON.stringify({
      videoId: input.videoId,
      duration: input.duration,
      lyrics: input.lyrics.map(
        line => line.text.trim()
      )
    }))
    .digest("hex");

  return hash;

}


// ==========================================
// PUBLIC JOB RESPONSE
// ==========================================

function formatJob(job) {

  return {

    jobId: job.jobId,

    videoId: job.videoId,

    status: job.status,

    cached: job.cached,

    createdAt: job.createdAt,

    startedAt: job.startedAt,

    completedAt: job.completedAt,

    result: job.result,

    error: job.error

  };

}


// ==========================================
// PROCESS SINGLE JOB
// ==========================================

async function processJob(job) {

  job.status = "processing";

  job.startedAt = Date.now();
 console.log(
    `[Alignment Job] START | ${job.videoId} | Job: ${job.jobId}`
  );
  try {

   const result = await alignWithSarvam(
  job.input
);

   const cached = result.quality.coverage >= 0.65
  ? await saveCachedSync(job.videoId, result)
  : false;

    job.result = result;

    job.cached = cached;

    job.status = "completed";

    console.log(
      `[Alignment Job] COMPLETE | ${job.videoId} | Total: ${((Date.now() - job.createdAt) / 1000).toFixed(2)}s | Cached: ${cached}`
    );

 } catch (error) {

  job.status = "failed";

  job.error = error.code === "ENOENT"
  ? "Required executable not found"
  : error.message?.includes("Insufficient lyric coverage")
    ? "Insufficient lyric coverage"
    : "Alignment failed. Check server logs.";

console.error("[Alignment Error]", error);

  console.error(
    `[Alignment Job] FAILED | ${job.videoId}`
  );

  console.error("[Error Name]", error.name);

  console.error("[Error Message]", error.message);

  console.error("[Error Code]", error.code);

  console.error("[Error Stack]", error.stack);

  console.error(
    "[Processing Time]",
    ((Date.now() - job.createdAt) / 1000).toFixed(2),
    "seconds"
  );

} finally {

    job.completedAt = Date.now();

    job.input = null;

    activeJobs.delete(job.requestKey);

  }

}


// ==========================================
// PROCESS JOB QUEUE
// ==========================================

function processQueue() {

  while (

    runningJobs < MAX_CONCURRENT_JOBS &&

    jobQueue.length > 0

  ) {

    const job = jobQueue.shift();

    runningJobs++;

    processJob(job).finally(() => {

      runningJobs--;

      processQueue();

    });

  }

}


// ==========================================
// CREATE OR JOIN ALIGNMENT JOB
// ==========================================

export async function createAlignmentJob(input) {

  validateAlignmentInput(input);

  const requestKey = generateRequestKey(input);


  // Check synchronization cache

  const cached = await getCachedSync(
    input.videoId
  );

  if (
    cached &&
    Math.abs(cached.duration - input.duration) <= 1
  ) {

    return {

      jobId: null,

      videoId: input.videoId,

      status: "completed",

      cached: true,

      result: cached

    };

  }


  // Check for duplicate active requests

  if (activeJobs.has(requestKey)) {

    const existingJobId =
      activeJobs.get(requestKey);

    const existingJob =
      jobs.get(existingJobId);

    if (existingJob) {
      return {

        ...formatJob(existingJob),

        deduplicated: true

      };

    }

    activeJobs.delete(requestKey);

  }


  // Prevent unbounded queue growth

  if (jobQueue.length >= MAX_PENDING_JOBS) {

    throw new Error("Alignment queue is full");

  }


  // Create new job

  const jobId = randomUUID();

  const job = {

    jobId,

    requestKey,

    videoId: input.videoId,

    status: "queued",

    cached: false,

    input,

    result: null,

    error: null,

    createdAt: Date.now(),

    startedAt: null,

    completedAt: null

  };


  // Register before processing

  jobs.set(jobId, job);

  activeJobs.set(requestKey, jobId);

  jobQueue.push(job);

  processQueue();

  return formatJob(job);

}


// ==========================================
// GET JOB STATUS
// ==========================================

export function getAlignmentJob(jobId) {

  const job = jobs.get(jobId);

  if (!job) {
    return null;
  }

  return formatJob(job);

}


// ==========================================
// CLEANUP EXPIRED JOBS
// ==========================================

const cleanupTimer = setInterval(() => {

  const now = Date.now();

  for (const [jobId, job] of jobs) {

    if (

      job.completedAt !== null &&

      now - job.completedAt > JOB_TTL

    ) {

      jobs.delete(jobId);

    }

  }

}, 60 * 1000);

cleanupTimer.unref();