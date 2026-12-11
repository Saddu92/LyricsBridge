import Sanscript from "../vendor/sanscript/sanscript.cjs";

const MIN_CONFIDENCE = 0.65;
const RECOVERY_CONFIDENCE = 0.55;
const ANCHOR_CONFIDENCE = 0.75;

// ==========================================
// 1. PRECOMPUTED PHONETIC COST MATRIX
// ==========================================

const phoneticGroups = [
  "kg",
  "td",
  "pb",
  "vw",
  "sz",
  "cj",
  "lr",
];

const COST = Array.from(
  { length: 26 },
  () => new Float64Array(26).fill(1)
);

for (let i = 0; i < 26; i++) {
  COST[i][i] = 0;
}

for (const group of phoneticGroups) {
  for (const a of group) {
    for (const b of group) {
      if (a !== b) {
        COST[a.charCodeAt(0) - 97]
            [b.charCodeAt(0) - 97] = 0.25;
      }
    }
  }
}

for (const a of "aeiou") {
  for (const b of "aeiou") {
    if (a !== b) {
      COST[a.charCodeAt(0) - 97]
          [b.charCodeAt(0) - 97] = 0.5;
    }
  }
}

// ==========================================
// 2. PHONETIC NORMALIZATION
// ==========================================

function normalize(text) {

  text = String(text || "")
    .normalize("NFC");

  // Remove brackets but preserve their content
  text = text.replace(/[()[\]{}]/g, " ");

  const scripts = [
    [/\p{Script=Malayalam}+/gu, "malayalam"],
    [/\p{Script=Tamil}+/gu, "tamil"],
    [/\p{Script=Telugu}+/gu, "telugu"],
    [/\p{Script=Kannada}+/gu, "kannada"],
    [/\p{Script=Devanagari}+/gu, "devanagari"],
  ];

  for (const [regex, script] of scripts) {

    text = text.replace(regex, word =>
      Sanscript.t(word, script, "iast")
    );

  }

  return text

    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()

    // Remove punctuation and spaces
    .replace(/[^a-z]/g, "")

    // Normalize common phonetic variations
    .replace(/dh/g, "d")
    .replace(/th/g, "t")
    .replace(/bh/g, "b")
    .replace(/kh/g, "k")
    .replace(/gh/g, "g")
    .replace(/ph/g, "f")
    .replace(/ch/g, "c")
    .replace(/sh/g, "s")
    .replace(/nj/g, "ny")

    // Normalize repeated characters
    .replace(/(.)\1+/g, "$1");
}

// ==========================================
// 3. OPTIMIZED WEIGHTED LEVENSHTEIN
// ==========================================

function similarity(
  a,
  b,
  threshold = MIN_CONFIDENCE
) {

  if (!a || !b) return 0;
  if (a === b) return 1;

  const maxLength = Math.max(
    a.length,
    b.length
  );

  const upperBound =
    Math.min(a.length, b.length) / maxLength;

  if (upperBound < threshold) {
    return 0;
  }

  let prev = new Float64Array(b.length + 1);
  let curr = new Float64Array(b.length + 1);

  for (let j = 0; j <= b.length; j++) {
    prev[j] = j;
  }

  for (let i = 1; i <= a.length; i++) {

    curr[0] = i;

    const costs =
      COST[a.charCodeAt(i - 1) - 97];

    for (let j = 1; j <= b.length; j++) {

      curr[j] = Math.min(
        prev[j] + 1,
        curr[j - 1] + 1,
        prev[j - 1] +
          costs[b.charCodeAt(j - 1) - 97]
      );

    }

    [prev, curr] = [curr, prev];
  }

  return Math.max(
    0,
    1 - prev[b.length] / maxLength
  );
}

// ==========================================
// 4. FIRST PASS — GLOBAL DP ALIGNMENT
// ==========================================

function alignLyrics(lines, words) {

  const n = lines.length;
  const m = words.length;

  const dp = Array.from(
    { length: n + 1 },
    () => Array(m + 1).fill(-Infinity)
  );

  const parent = Array.from(
    { length: n + 1 },
    () => Array(m + 1).fill(null)
  );

  dp[0][0] = 0;

  function update(i, j, score, previous) {

    if (score > dp[i][j]) {
      dp[i][j] = score;
      parent[i][j] = previous;
    }

  }

  for (let i = 0; i <= n; i++) {

    for (let j = 0; j <= m; j++) {

      const current = dp[i][j];

      if (!Number.isFinite(current)) continue;

      // Skip unrelated recognized word

      if (j < m) {
        update(i, j + 1, current - 0.08, {
          i,
          j,
          type: "skip-word",
        });
      }

      // Allow missing lyric lines

      if (i < n) {
        update(i + 1, j, current - 0.5, {
          i,
          j,
          type: "skip-line",
        });
      }

      if (i === n || j === m) continue;

      const line = lines[i];

      const maxWindow = Math.min(
        line.wordCount * 2 + 2,
        m - j
      );

      let candidate = "";

      for (
        let length = 1;
        length <= maxWindow;
        length++
      ) {

        const lastWord =
          words[j + length - 1];

        candidate += lastWord.normalized;

        const duration =
          lastWord.end - words[j].start;

        if (duration > 15) break;

        const confidence = similarity(
          line.normalized,
          candidate
        );

        if (confidence < MIN_CONFIDENCE) {
          continue;
        }

        update(
          i + 1,
          j + length,
          current + confidence,
          {
            i,
            j,
            type: "match",
            start: words[j].start,
            end: lastWord.end,
            confidence,
          }
        );

      }

    }

  }

  // ========================================
  // BACKTRACK BEST ALIGNMENT
  // ========================================

  const aligned = lines.map(line => ({
    text: line.text,
    originalTime: line.originalTime,
    start: null,
    end: null,
    confidence: 0,
    status: "unmatched",
  }));

  let i = n;
  let j = m;

  while (i > 0 || j > 0) {

    const p = parent[i][j];

    if (!p) break;

    if (p.type === "match") {

      aligned[i - 1] = {
        ...aligned[i - 1],

        start: p.start,

        end: p.end,

        confidence: Number(
          p.confidence.toFixed(3)
        ),

        status: "matched",
      };

    }

    i = p.i;
    j = p.j;

  }

  return aligned;
}

// ==========================================
// 5. SECOND PASS — CONTEXT-AWARE RECOVERY
// ==========================================

function recoverUnmatched(aligned, words) {

  const recovered = aligned.map(
    line => ({ ...line })
  );

  for (
    let i = 1;
    i < recovered.length - 1;
    i++
  ) {

    const line = recovered[i];

    if (line.status !== "unmatched") {
      continue;
    }

    const previous = recovered[i - 1];
    const next = recovered[i + 1];

    // Reliable neighboring anchors only

    if (
      previous.status !== "matched" ||
      next.status !== "matched" ||
      previous.confidence < ANCHOR_CONFIDENCE ||
      next.confidence < ANCHOR_CONFIDENCE
    ) {
      continue;
    }

    const lower = previous.end;
    const upper = next.start;

    if (
      upper <= lower ||
      upper - lower > 8
    ) {
      continue;
    }

    const localWords = words.filter(
      word =>
        word.start >= lower &&
        word.end <= upper
    );

    const target = normalize(line.text);

    if (!target || localWords.length === 0) {
      continue;
    }

    const candidates = [];

    for (
      let j = 0;
      j < localWords.length;
      j++
    ) {

      let candidate = "";

      for (
        let k = j;
        k < localWords.length;
        k++
      ) {

        candidate += localWords[k].normalized;

        const start = localWords[j].start;
        const end = localWords[k].end;

        if (end - start > 8) break;

        const confidence = similarity(
          target,
          candidate,
          RECOVERY_CONFIDENCE
        );

        if (
          confidence >= RECOVERY_CONFIDENCE
        ) {

          candidates.push({
            start,
            end,
            confidence,

            recognizedText: localWords
              .slice(j, k + 1)
              .map(word => word.text)
              .join(" "),
          });

        }

      }

    }

    candidates.sort(
      (a, b) => b.confidence - a.confidence
    );

    const best = candidates[0];

    if (!best) continue;

    // Reject ambiguous recovery candidates

    const alternative = candidates.find(
      candidate =>
        Math.abs(
          candidate.start - best.start
        ) > 0.4
    );

    if (
      alternative &&
      best.confidence -
        alternative.confidence < 0.08
    ) {

      console.log(
        "[RECOVERY REJECTED]",
        line.text,
        "| Ambiguous candidates"
      );

      continue;

    }

    recovered[i] = {
      ...line,

      start: best.start,

      end: best.end,

      confidence: Number(
        best.confidence.toFixed(3)
      ),

      status: "recovered",
    };

    console.log(
      "[RECOVERED]",
      line.text,
      "| Start:", best.start,
      "| End:", best.end,
      "| Confidence:", best.confidence.toFixed(3),
      "| Recognized:", best.recognizedText
    );

  }

  return recovered;
}

// ==========================================
// 6. MAIN ALIGNMENT SERVICE
// ==========================================

export function alignReferenceLyrics(
  referenceLyrics,
  recognizedWords,
  duration
) {

  const started = Date.now();

  // Prepare reference lyrics

  const lines = referenceLyrics.map(
    (line, id) => ({
      id,

      text: line.text.trim(),

      originalTime:
        line.start ??
        line.originalTime ??
        null,

      normalized: normalize(line.text),

      wordCount:
        line.text.trim().split(/\s+/).length,
    })
  );

  // Prepare recognized words

  const words = recognizedWords
    .filter(word =>
      typeof word.text === "string" &&
      Number.isFinite(word.start) &&
      Number.isFinite(word.end) &&
      word.start >= 0 &&
      word.end > word.start &&
      word.end <= duration
    )
    .map(word => ({
      ...word,
      normalized: normalize(word.text),
    }))
    .filter(word => word.normalized)
    .sort((a, b) => a.start - b.start);

  // Validate input size

  if (!lines.length || !words.length) {
    throw new Error(
      "No valid lyrics or recognized words"
    );
  }

  if (
    lines.length > 500 ||
    words.length > 2500 ||
    lines.some(
      line => line.normalized.length > 300
    )
  ) {
    throw new Error("Alignment input too large");
  }
console.log("[DP] INPUT", {
  referenceLines: lines.length,
  recognizedWords: words.length,

  emptyNormalizedLines:
    lines.filter(line => !line.normalized).length
});

  // First pass

  const firstPass = alignLyrics(lines, words);

  // Second pass

  const aligned = recoverUnmatched(
    firstPass,
    words
  ).map((line, id) => ({
    ...line,
    id,
  }));

  console.log("[DP] MATCH SUMMARY", {

  matched: aligned.filter(
    line => line.status === "matched"
  ).length,

  recovered: aligned.filter(
    line => line.status === "recovered"
  ).length,

  unmatched: aligned.filter(
    line => line.status === "unmatched"
  ).length

});

  // Calculate alignment statistics

  const directMatches = aligned.filter(
    line => line.status === "matched"
  ).length;

  const recovered = aligned.filter(
    line => line.status === "recovered"
  ).length;

  const coverage =
    (directMatches + recovered) / lines.length;

  const processingTimeMs =
    Date.now() - started;

  return {
    lyrics: aligned,

    stats: {
      totalLines: lines.length,
      recognizedWords: words.length,
      directMatches,
      recovered,
      coverage,
      processingTimeMs,
    },
  };
}