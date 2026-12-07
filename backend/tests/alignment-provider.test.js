import test from "node:test";
import assert from "node:assert/strict";

import {
  parseGeminiAlignmentResponse
} from "../providers/gemini-alignment.provider.js";

test("parses and validates a single Gemini alignment response", () => {
  const referenceLyrics = Array.from(
    { length: 5 },
    (_, id) => ({ id, text: `line ${id}` })
  );

  const response = {
    a: referenceLyrics.map((line, index) => [
      line.id,
      index,
      index + 1,
      false
    ])
  };

  const parsed = parseGeminiAlignmentResponse(
    JSON.stringify(response),
    referenceLyrics,
    10
  );

  assert.equal(parsed.lyrics.length, referenceLyrics.length);
  assert.equal(parsed.quality.coverage, 1);
});

test("reports invalid Gemini alignment JSON with a safe error code", () => {
  assert.throws(
    () => parseGeminiAlignmentResponse(
      "{not json",
      [{ id: 0, text: "line" }],
      10
    ),
    error => error.code === "ALIGNMENT_VALIDATION_FAILED"
  );
});
