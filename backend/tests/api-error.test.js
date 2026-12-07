import test from "node:test";
import assert from "node:assert/strict";

import { classifyApiError } from "../utils/api-error.js";

test("classifies exhausted quota separately from temporary rate limits", () => {
  assert.equal(
    classifyApiError({
      status: 429,
      message: "RESOURCE_EXHAUSTED: quota exceeded"
    }).code,
    "QUOTA_EXHAUSTED"
  );

  assert.equal(
    classifyApiError({
      status: 429,
      message: "Too many requests"
    }).code,
    "RATE_LIMITED"
  );
});

test("classifies credentials, timeouts, network errors, and invalid AI output", () => {
  assert.deepEqual(
    classifyApiError(new Error("unexpected")).status,
    null
  );

  assert.equal(
    classifyApiError({
      message: "OPENROUTER_API_KEY is missing"
    }).code,
    "MISSING_API_KEY"
  );

  assert.equal(
    classifyApiError({
      status: 401,
      message: "API_KEY_INVALID"
    }).code,
    "INVALID_API_KEY"
  );

  assert.equal(
    classifyApiError({
      name: "TimeoutError",
      message: "request timed out"
    }).code,
    "TIMEOUT"
  );

  assert.equal(
    classifyApiError({
      code: "ECONNRESET",
      message: "connection reset"
    }).code,
    "NETWORK_ERROR"
  );

  assert.equal(
    classifyApiError({
      code: "AI_RESPONSE_INVALID",
      message: "Incomplete translation received"
    }).code,
    "AI_RESPONSE_INVALID"
  );
});
