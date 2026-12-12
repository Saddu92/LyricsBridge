import { spawn } from "node:child_process";

const CHUNK_DURATION = 29;
const CONCURRENCY = 3;
const SAMPLE_RATE = 16000;

const AUDIO_TIMEOUT = 180000;
const FFMPEG_TIMEOUT = 90000;

// ==========================================
// EXECUTE COMMAND IN MEMORY
// ==========================================

function run(command, args, input = null) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let stderr = "";
    let size = 0;

    const timeoutMs = command === "yt-dlp" ? AUDIO_TIMEOUT : FFMPEG_TIMEOUT;

    console.log(`[Process] START | ${command}`);

    console.log(`[Process] TIMEOUT LIMIT | ${command} | ${timeoutMs / 1000}s`);

    const proc = spawn(command, args, {
      stdio: ["pipe", "pipe", "pipe"],
    });

    const timer = setTimeout(() => {
      console.error(`[Process] TIMEOUT | ${command} | ${timeoutMs / 1000}s`);

      proc.kill();

      const error = new Error(
        `${command} timed out after ${timeoutMs / 1000} seconds`,
      );

      error.code = "PROCESS_TIMEOUT";

      reject(error);
    }, timeoutMs);

    // ======================================
    // COLLECT PROCESS OUTPUT
    // ======================================

    proc.stdout.on("data", (chunk) => {
      size += chunk.length;

      if (size > 64 * 1024 * 1024) {
        clearTimeout(timer);

        proc.kill();

        reject(new Error(`${command} output too large`));

        return;
      }

      chunks.push(chunk);
    });

    // ======================================
    // COLLECT ERROR OUTPUT
    // ======================================

   const processStarted = Date.now();

proc.stderr.on("data", chunk => {

  const message = chunk.toString();

  stderr = (stderr + message).slice(-8000);

  const elapsed = (
    (Date.now() - processStarted) / 1000
  ).toFixed(2);

  if (command === "yt-dlp") {

    console.log(
      `[YT-DLP | ${elapsed}s] ${message.trim()}`
    );

  }

});

    // ======================================
    // HANDLE PROCESS ERRORS
    // ======================================

    proc.on("error", (error) => {
      clearTimeout(timer);

      console.error(`[Process] SPAWN FAILED | ${command}`, error.message);

      reject(error);
    });

    proc.stdin.on("error", (error) => {
      if (error.code !== "EPIPE") {
        clearTimeout(timer);

        proc.kill();

        reject(error);
      }
    });

    // ======================================
    // HANDLE PROCESS COMPLETION
    // ======================================

    proc.on("close", (code, signal) => {
      clearTimeout(timer);

      console.log(
        `[Process] EXIT | ${command} | ` + `Code: ${code} | Signal: ${signal}`,
      );

      if (code !== 0) {
        console.error(`[Process] FAILED | ${command}`, stderr);

        const error = new Error(`${command} failed with exit code ${code}`);

        // Detect YouTube rate limiting
        if (
          command === "yt-dlp" &&
          /rate.limit|too many requests|HTTP Error 429/i.test(stderr)
        ) {
          error.code = "YOUTUBE_RATE_LIMIT";

          error.message =
            "YouTube is temporarily rate-limiting audio requests. Please try again later.";
        }

        return reject(error);
      }

      if (size === 0) {
        return reject(new Error(`${command} returned empty output`));
      }

      console.log(`[Process] SUCCESS | ${command} | ${size} bytes`);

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
    `chunk-${chunk.id}.wav`,
  );

  form.append("model", process.env.SARVAM_AUDIO_MODEL || "saaras:v4");

  form.append("language_code", language);
  form.append("mode", "verbatim");
  form.append("timestamp_granularity", "word");

  log(`Chunk ${chunk.id} started (${chunk.start}s)`);

  const response = await fetch("https://api.sarvam.ai/speech-to-text", {
    method: "POST",

    headers: {
      "api-subscription-key": process.env.SARVAM_API_KEY,
    },

    body: form,

    signal: AbortSignal.timeout(60000),
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(`${response.status}: ${JSON.stringify(data)}`);
  }

  const chunkDuration = chunk.pcm.length / (SAMPLE_RATE * 2);

  const words = (data.words || [])

    .filter(
      (word) =>
        typeof word.text === "string" &&
        Number.isFinite(word.start) &&
        Number.isFinite(word.end) &&
        word.start >= 0 &&
        word.end > word.start &&
        word.start < chunkDuration &&
        word.end <= chunkDuration + 0.1,
    )

    .map((word) => ({
      text: word.text,

      start: Number((word.start + chunk.start).toFixed(3)),

      end: Number((Math.min(word.end, chunkDuration) + chunk.start).toFixed(3)),
    }));

  log(
    `Chunk ${chunk.id} DONE | ` +
      `${words.length} words | ` +
      `${((Date.now() - started) / 1000).toFixed(2)}s`,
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
  // ========================================
  // VALIDATE INPUT
  // ========================================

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
    throw new Error("Unsupported video duration (max 600s)");
  }

  if (!process.env.SARVAM_API_KEY) {
    throw new Error("Missing Sarvam API key");
  }

  const URL = `https://www.youtube.com/watch?v=${videoId}`;

  const started = Date.now();

  const log = (message) => {
    console.log(
      `[Sarvam | ${videoId} | ` +
        `${((Date.now() - started) / 1000).toFixed(2)}s] ` +
        message,
    );
  };

  // ========================================
  // 1. EXTRACT AUTHORIZED AUDIO
  // ========================================

  log("Extracting audio");

  const proxyUrl = proxy?.trim();

  const proxyArgs = proxyUrl ? ["--proxy", proxyUrl] : [];

  log(`Network mode: ${proxyUrl ? "Proxy" : "Direct"}`);

  log("Audio format: Prefer bitrate <= 70 kbps");

  const audio = await run("yt-dlp", [
    ...proxyArgs,

    "--js-runtimes",
    "node",

    // Reduce request frequency
    "--sleep-requests",
    "2",
    "--sleep-interval",
    "5",
    "--max-sleep-interval",
    "10",

    // Limit retries
    "--retries",
    "1",
    "--extractor-retries",
    "1",

    // Prefer lower-bitrate audio
    "-f",
    "bestaudio[abr<=70]/bestaudio",

    "--no-playlist",

    "--max-filesize",
    "64M",

    "--no-progress",

    "-o",
    "-",

    URL,
  ]);

  log(`Audio extracted: ` + `${(audio.length / 1048576).toFixed(2)} MB`);

  // ========================================
  // 2. DECODE USING FFMPEG
  // ========================================

  const pcm = await run(
    "ffmpeg",
    [
      "-hide_banner",

      "-loglevel",
      "error",

      "-i",
      "pipe:0",

      "-vn",

      "-ac",
      "1",

      "-ar",
      String(SAMPLE_RATE),

      "-f",
      "s16le",

      "pipe:1",
    ],
    audio,
  );

  const duration = pcm.length / (SAMPLE_RATE * 2);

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

  const bytesPerChunk = CHUNK_DURATION * SAMPLE_RATE * 2;

  const chunks = [];

  for (let offset = 0; offset < pcm.length; offset += bytesPerChunk) {
    chunks.push({
      id: chunks.length,

      start: offset / (SAMPLE_RATE * 2),

      pcm: pcm.subarray(
        offset,

        offset + bytesPerChunk,
      ),
    });
  }

  log(`Total chunks: ${chunks.length}`);

  // ========================================
  // 4. PARALLEL TRANSCRIPTION
  // ========================================

  const results = [];

  const failed = [];

  for (let i = 0; i < chunks.length; i += CONCURRENCY) {
    const group = chunks.slice(
      i,

      i + CONCURRENCY,
    );

    const settled = await Promise.allSettled(
      group.map((chunk) => transcribe(chunk, language, log)),
    );

    settled.forEach((result, index) => {
      if (result.status === "fulfilled") {
        results.push(result.value);
      } else {
        failed.push(group[index].id);

        console.error(
          `[Chunk ${group[index].id} FAILED]`,

          result.reason.message,
        );
      }
    });
  }

  // ========================================
  // 5. MERGE VIDEO-RELATIVE TIMESTAMPS
  // ========================================

  const words = results

    .flatMap((result) => result.words)

    .sort((a, b) => a.start - b.start);

  if (!words.length) {
    throw new Error("No recognized words");
  }

  log(`Total words: ${words.length} | ` + `Failed chunks: ${failed.length}`);

  // ========================================
  // 6. RETURN TRANSCRIPTION
  // ========================================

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
