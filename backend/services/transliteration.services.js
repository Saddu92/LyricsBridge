import Sanscript from "../vendor/sanscript/sanscript.cjs";


// ========================================
// SUPPORTED SCRIPTS
// ========================================

const SCRIPT_PATTERNS = {
  tamil: /[\u0B80-\u0BFF]/g,
  telugu: /[\u0C00-\u0C7F]/g,
  malayalam: /[\u0D00-\u0D7F]/g,
  kannada: /[\u0C80-\u0CFF]/g,
  devanagari: /[\u0900-\u097F]/g
};


// ========================================
// SCRIPT SPECIFIC NORMALIZATION
// ========================================

const SCRIPT_NORMALIZERS = {

  malayalam: {

    // Modern Chillu letters
    "ൺ": "ണ്",
    "ൻ": "ന്",
    "ർ": "ര്",
    "ൽ": "ല്",
    "ൾ": "ള്",
    "ൿ": "ക്",

    // Additional Chillu letters
    "ൔ": "മ്",
    "ൕ": "യ്",
    "ൖ": "ഴ്"

  },

  tamil: {},

  telugu: {},

  kannada: {},

  devanagari: {}

};


// ========================================
// DETECT SCRIPT
// ========================================

export function detectScript(text = "") {

  let detectedScript = null;
  let maxCount = 0;

  for (const [script, pattern] of Object.entries(
    SCRIPT_PATTERNS
  )) {

    const count = (text.match(pattern) || []).length;

    if (count > maxCount) {

      maxCount = count;
      detectedScript = script;

    }

  }

  return detectedScript;
}


// ========================================
// NORMALIZE SOURCE TEXT
// ========================================

function normalizeSourceText(text, script) {

  let normalized = text.normalize("NFC");

  const replacements =
    SCRIPT_NORMALIZERS[script] || {};

  for (const [original, replacement] of Object.entries(
    replacements
  )) {

    normalized = normalized
      .split(original)
      .join(replacement);

  }

  // Remove invisible joining characters
  // from the transliteration input only.

  normalized = normalized.replace(
    /[\u200C\u200D\uFEFF]/g,
    ""
  );

  return normalized;
}


// ========================================
// SIMPLIFY ROMANIZATION
// ========================================

function simplifyRomanization(text) {

  return text

    // Long vowels
    .replace(/ā/g, "aa")
    .replace(/ī/g, "ee")
    .replace(/ū/g, "oo")

    // Retroflex approximant
    // Important for Tamil and Malayalam
    .replace(/ḻ/g, "zh")

    // Other retroflex consonants
    .replace(/ḷ/g, "l")
    .replace(/ḍ/g, "d")
    .replace(/ṭ/g, "t")
    .replace(/ṇ/g, "n")
    .replace(/ṟ/g, "r")
    .replace(/ṉ/g, "n")

    // Nasal sounds
    .replace(/ṅ/g, "ng")
    .replace(/ñ/g, "ny")
    .replace(/ṃ|ṁ/g, "m")

    // Sibilants
    .replace(/ś|ṣ/g, "sh")

    // Vocalic sounds
    .replace(/ṝ/g, "rii")
    .replace(/ṛ/g, "ri")
    .replace(/ḹ/g, "lii")
    .replace(/ḷ/g, "l")

    // Visarga
    .replace(/ḥ/g, "h")

    // Remove remaining Romanization diacritics
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .normalize("NFC");

}


// ========================================
// TRANSLITERATE SINGLE SCRIPT SEGMENT
// ========================================

function transliterateSegment(text, script, onFailure) {

  try {

    const normalized = normalizeSourceText(
      text,
      script
    );

    const romanized = Sanscript.t(
      normalized,
      script,
      "iast"
    );

    return simplifyRomanization(romanized);

  } catch (error) {

    onFailure();

    console.error(
      `[Transliteration] ${script} error:`,
      error.message
    );

    return text;

  }

}


// ========================================
// TRANSLITERATE A COMPLETE LINE
// ========================================

export function transliterateText(
  text = "",
  onFailure = () => {}
) {

  if (!text.trim()) return text;

  let result = text;

  // Process each script independently.
  // This also supports mixed-language lyrics.

  for (const script of Object.keys(SCRIPT_PATTERNS)) {

    const pattern = SCRIPT_PATTERNS[script];

    const segmentPattern = new RegExp(
      `(?:${pattern.source}|[\\u200C\\u200D])+`,
      "g"
    );

    result = result.replace(
      segmentPattern,
      segment => transliterateSegment(
        segment,
        script,
        onFailure
      )
    );

  }

  // Check for characters that remain unconverted

  const remainingCharacters = result.match(
    /[\u0900-\u097F\u0B80-\u0D7F]/g
  );

if (remainingCharacters?.length) {

  onFailure();

  console.warn(
    `[Transliteration] WARNING | ${remainingCharacters.length} unconverted characters`
  );

}
  return result;

}


// ========================================
// TRANSLITERATE ALL LYRICS
// ========================================

export function transliterateLyrics(
  lyrics,
  metadata = {}
) {

  const startTime = Date.now();

  let failureCount = 0;

  const result = lyrics.map(line => ({

    ...line,

    transliteration: transliterateText(
      line.text,
      () => {
        failureCount++;
      }
    )

  }));

  const videoId = metadata.videoId || "unknown";

  if (failureCount) {
    console.error(
      `[Transliteration] FAILED | ${videoId} | Lines: ${lyrics.length} | Issues: ${failureCount} | Total: ${Date.now() - startTime}ms`
    );
  } else {
    console.log(
      `[Transliteration] DONE | ${videoId} | Lines: ${lyrics.length} | Total: ${Date.now() - startTime}ms`
    );
  }

  return result;

}