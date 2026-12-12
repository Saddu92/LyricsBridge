import { spawn } from "node:child_process";
import redis from "../config/redis.js";
const CHUNK_DURATION = 29;
const CONCURRENCY = 3;
const SAMPLE_RATE = 16000;

const AUDIO_COOLDOWN_KEY = "lb:audio:youtube:cooldown:v1";
const AUDIO_COOLDOWN_SECONDS = 60 * 60;

let localCooldownUntil = 0;

function createCooldownError(seconds) {
  const minutes = Math.max(1, Math.ceil(seconds / 60));

  const error = new Error(
    `Audio synchronization temporarily unavailable. ` +
    `Try again in ${minutes} minutes.`
  );

  error.code = "YOUTUBE_RATE_LIMIT";
  error.retryAfter = seconds;

  return error;
}

// Check cooldown before downloading audio
async function checkAudioCooldown() {
  let remaining = Math.ceil(
    (localCooldownUntil - Date.now()) / 1000
  );

  try {
    const ttl = await redis.ttl(AUDIO_COOLDOWN_KEY);

    remaining = Math.max(remaining, ttl);

  } catch (error) {
    console.warn(
      "[Audio Cooldown] Redis check failed:",
      error.message
    );
  }

  if (remaining > 0) {
    console.log(
      `[Audio Cooldown] BLOCKED | ${remaining}s remaining`
    );

    throw createCooldownError(remaining);
  }
}

// Activate cooldown after YouTube rate limiting
async function activateAudioCooldown() {
  localCooldownUntil =
    Date.now() + AUDIO_COOLDOWN_SECONDS * 1000;

  try {
    await redis.set(
      AUDIO_COOLDOWN_KEY,
      "active",
      { ex: AUDIO_COOLDOWN_SECONDS }
    );
  } catch (error) {
    console.warn(
      "[Audio Cooldown] Redis save failed:",
      error.message
    );
  }

  console.warn(
    "[Audio Cooldown] ACTIVATED | 60 minutes"
  );
}

// ==========================================
// EXECUTE COMMAND IN MEMORY
// ==========================================

function run(command, args, input = null) {

  return new Promise((resolve, reject) => {

    const chunks = [];
    let stderr = "";
    let size = 0;

    console.log(`[Process] START | ${command}`);

    const proc = spawn(command, args, {
      stdio: ["pipe", "pipe", "pipe"]
    });

    const timer = setTimeout(() => {

      proc.kill();

      reject(new Error(`${command} timed out`));

    }, 90000);
   

    proc.stdout.on("data", chunk => {

      size += chunk.length;

      if (size > 64 * 1024 * 1024) {

        proc.kill();

        reject(new Error(
          `${command} output too large`
        ));

        return;
      }

      chunks.push(chunk);

    });

    proc.stderr.on("data", chunk => {

      stderr = (stderr + chunk.toString()).slice(-8000);

    });

    proc.on("error", error => {

      clearTimeout(timer);

      console.error(
        `[Process] SPAWN FAILED | ${command}`,
        error.message
      );

      reject(error);

    });

    proc.stdin.on("error", error => {

      // Wait for process exit if stdin closed early.
      if (error.code !== "EPIPE") {
        reject(error);
      }

    });

    proc.on("close", (code, signal) => {

      clearTimeout(timer);

      console.log(
        `[Process] EXIT | ${command} | Code: ${code} | Signal: ${signal}`
      );

      if (code !== 0) {

  console.error(
    `[Process] FAILED | ${command}`,
    stderr
  );

  const error = new Error(
    `${command} failed with exit code ${code}`
  );

  if (
    command === "yt-dlp" &&
    /rate.limit|too many requests|HTTP Error 429/i.test(stderr)
  ) {
    error.code = "YOUTUBE_RATE_LIMIT";
  }

  return reject(error);

}

      if (size === 0) {

        return reject(new Error(
          `${command} returned empty output`
        ));

      }

      console.log(
        `[Process] SUCCESS | ${command} | ${size} bytes`
      );

      resolve(Buffer.concat(chunks));

    });

    proc.stdin.end(input || undefined);

  });

}

// ==========================================
// CREATE WAV BUFFER
// ==========================================

function createWav(pcm) {
  const header = Buffer.alloc(44);

  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(SAMPLE_RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);

  return Buffer.concat([header, pcm]);
}

// ==========================================
// TRANSCRIBE SINGLE CHUNK
// ==========================================

async function transcribe(chunk, language, log) {
  const started = Date.now();

  const form = new FormData();

  form.append(
    "file",
    new Blob([createWav(chunk.pcm)], {
      type: "audio/wav",
    }),
    `chunk-${chunk.id}.wav`
  );

  form.append(
    "model",
    process.env.SARVAM_AUDIO_MODEL || "saaras:v4"
  );

  form.append("language_code", language);
  form.append("mode", "verbatim");
  form.append("timestamp_granularity", "word");

  log(
    `Chunk ${chunk.id} started (${chunk.start}s)`
  );

  const response = await fetch(
    "https://api.sarvam.ai/speech-to-text",
    {
      method: "POST",

      headers: {
        "api-subscription-key":
          process.env.SARVAM_API_KEY,
      },

      body: form,

      signal: AbortSignal.timeout(60000),
    }
  );

  const data = await response.json();

  if (!response.ok) {
    throw new Error(
      `${response.status}: ${JSON.stringify(data)}`
    );
  }

  const chunkDuration =
    chunk.pcm.length / (SAMPLE_RATE * 2);

  const words = (data.words || [])
    .filter(word =>
      typeof word.text === "string" &&
      Number.isFinite(word.start) &&
      Number.isFinite(word.end) &&
      word.start >= 0 &&
      word.end > word.start &&
      word.start < chunkDuration &&
      word.end <= chunkDuration + 0.1
    )
    .map(word => ({
      text: word.text,

      start: Number(
        (word.start + chunk.start).toFixed(3)
      ),

      end: Number(
        (
          Math.min(word.end, chunkDuration) +
          chunk.start
        ).toFixed(3)
      ),
    }));

  log(
    `Chunk ${chunk.id} DONE | ` +
    `${words.length} words | ` +
    `${((Date.now() - started) / 1000).toFixed(2)}s`
  );

  return {
    id: chunk.id,
    start: chunk.start,
    transcript: data.transcript,
    words,
  };
}

// ==========================================
// MAIN AUDIO TRANSCRIPTION SERVICE
// ==========================================

export async function transcribeVideoAudio({
  videoId,
  language,
  duration: expectedDuration,
  proxy = process.env.PROXY_URL,
}) {

  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId || "")) {
    throw new Error("Invalid video ID");
  }

  if (!language) {
    throw new Error("Missing transcription language");
  }

  if (
    !Number.isFinite(expectedDuration) ||
    expectedDuration <= 0 ||
    expectedDuration > 600
  ) {
    throw new Error(
      "Unsupported video duration (max 600s)"
    );
  }

  if (!process.env.SARVAM_API_KEY) {
    throw new Error("Missing Sarvam API key");
  }

  const URL =
    `https://www.youtube.com/watch?v=${videoId}`;

  const started = Date.now();

  const log = message => {
    console.log(
      `[Sarvam | ${videoId} | ` +
      `${((Date.now() - started) / 1000).toFixed(2)}s] ` +
      message
    );
  };

  // ========================================
  // 1. EXTRACT AUTHORIZED AUDIO
  // ========================================

  // log("Extracting audio");

  // const audio = await run("yt-dlp", [
  //   "--js-runtimes", "node",
  //   "-f", "bestaudio",
  //   "--no-playlist",
  //   "--max-filesize", "64M",
  //   "--no-progress",
  //   "-o", "-",
  //   URL,
  // ]);

  // log(
  //   `Audio extracted: ` +
  //   `${(audio.length / 1048576).toFixed(2)} MB`
  // );

log("Extracting audio");

const proxyUrl = process.env.PROXY_URL?.trim();

const isScrapeOpsAPI = proxyUrl?.includes(
  "@proxy.scrapeops.io:5353"
);

const proxyArgs = proxyUrl
  ? [
      "--proxy",
      proxyUrl,
      ...(isScrapeOpsAPI
        ? ["--no-check-certificates"]
        : [])
    ]
  : [];

log(`Network mode: ${proxyUrl ? "Proxy" : "Direct"}`);

await checkAudioCooldown();

let audio;

try {

  audio = await run("yt-dlp", [
    ...proxyArgs,

    "--js-runtimes", "node",

    // Reduce request frequency
    "--sleep-requests", "2",
    "--sleep-interval", "5",
    "--max-sleep-interval", "10",

    // Avoid excessive retries
    "--retries", "1",
    "--extractor-retries", "1",

   "-f", "bestaudio[abr<=70]/bestaudio",
    "--no-playlist",
    "--max-filesize", "64M",
    "--no-progress",
    "-o", "-",
    URL,
  ]);

} catch (error) {

  if (error.code === "YOUTUBE_RATE_LIMIT") {

    await activateAudioCooldown();

    throw createCooldownError(
      AUDIO_COOLDOWN_SECONDS
    );

  }

  throw error;

}

  // ========================================
  // 2. DECODE USING FFMPEG
  // ========================================

  const pcm = await run("ffmpeg", [
    "-hide_banner",
    "-loglevel", "error",
    "-i", "pipe:0",
    "-vn",
    "-ac", "1",
    "-ar", String(SAMPLE_RATE),
    "-f", "s16le",
    "pipe:1",
  ], audio);

  const duration =
    pcm.length / (SAMPLE_RATE * 2);

  log(`Audio duration: ${duration.toFixed(2)}s`);

  if (
    duration <= 0 ||
    duration > 600 ||
    Math.abs(duration - expectedDuration) > 3
  ) {
    throw new Error("Audio duration mismatch");
  }

  // ========================================
  // 3. CREATE 29-SECOND CHUNKS
  // ========================================

  const bytesPerChunk =
    CHUNK_DURATION * SAMPLE_RATE * 2;

  const chunks = [];

  for (
    let offset = 0;
    offset < pcm.length;
    offset += bytesPerChunk
  ) {
    chunks.push({
      id: chunks.length,

      start: offset / (SAMPLE_RATE * 2),

      pcm: pcm.subarray(
        offset,
        offset + bytesPerChunk
      ),
    });
  }

  log(`Total chunks: ${chunks.length}`);

  // ========================================
  // 4. PARALLEL TRANSCRIPTION
  // ========================================

  const results = [];
  const failed = [];

  for (
    let i = 0;
    i < chunks.length;
    i += CONCURRENCY
  ) {

    const group = chunks.slice(
      i,
      i + CONCURRENCY
    );

    const settled = await Promise.allSettled(
      group.map(chunk =>
        transcribe(chunk, language, log)
      )
    );

    settled.forEach((result, index) => {

      if (result.status === "fulfilled") {

        results.push(result.value);

      } else {

        failed.push(group[index].id);

        console.error(
          `[Chunk ${group[index].id} FAILED]`,
          result.reason.message
        );

      }

    });
  }

  // ========================================
  // 5. MERGE VIDEO-RELATIVE TIMESTAMPS
  // ========================================

  const words = results
    .flatMap(result => result.words)
    .sort((a, b) => a.start - b.start);

  if (!words.length) {
    throw new Error("No recognized words");
  }

  log(
    `Total words: ${words.length} | ` +
    `Failed chunks: ${failed.length}`
  );

  return {
    videoUrl: URL,
    language,
    duration,
    totalChunks: chunks.length,
    successfulChunks: results.length,
    failedChunks: failed,
    totalWords: words.length,
    chunks: results,
    words,
  };
}