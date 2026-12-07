import test from "node:test";
import assert from "node:assert/strict";

import {
  generateCacheKey,
  generateLegacyCacheKey,
  getCachedTranslation,
  getCachedTranslationInvalidReason,
  saveCachedTranslation
} from "../services/cache.services.js";
import { translateLyrics } from "../services/translation.services.js";

test("normalizes equivalent lyric text and preserves the legacy key lookup", () => {
  const firstLyrics = [{ text: "line  one" }];
  const secondLyrics = [{ text: "line one" }];

  assert.equal(
    generateCacheKey(firstLyrics),
    generateCacheKey(secondLyrics)
  );
  assert.notEqual(
    generateLegacyCacheKey(firstLyrics),
    generateLegacyCacheKey(secondLyrics)
  );
});

test("reads and reuses a saved translation across consecutive requests", async t => {
  const oldBypass = process.env.BYPASS_TRANSLATION_CACHE;
  process.env.BYPASS_TRANSLATION_CACHE = "false";

  t.after(() => {
    if (oldBypass === undefined) {
      delete process.env.BYPASS_TRANSLATION_CACHE;
    } else {
      process.env.BYPASS_TRANSLATION_CACHE = oldBypass;
    }
  });

  const store = new Map();
  let getCount = 0;
  const setOptions = [];
  const redisClient = {
    async get(key) {
      getCount++;
      return store.get(key) || null;
    },
    async set(key, value, options) {
      store.set(key, value);
      setOptions.push(options);
      return "OK";
    }
  };

  const lyrics = [{
    start: 0,
    end: 2,
    text: "hello"
  }];
  const key = generateCacheKey(lyrics);

  assert.equal(await saveCachedTranslation(key, {
    provider: "openrouter",
    translationStatus: "success",
    lyrics: [{
      ...lyrics[0],
      translation: "hello there"
    }]
  }, redisClient), true);

  assert.deepEqual(setOptions[0], { ex: 30 * 24 * 60 * 60 });

  const first = await translateLyrics(
    lyrics,
    {},
    { cacheClient: redisClient }
  );
  const second = await translateLyrics(
    lyrics,
    {},
    { cacheClient: redisClient }
  );

  assert.equal(first.cached, true);
  assert.equal(second.cached, true);
  assert.equal(first.lyrics[0].translation, "hello there");
  assert.equal(second.lyrics[0].translation, "hello there");
  assert.equal(getCount, 2);
  assert.equal(setOptions.length, 1);
});

test("reports cache entries with invalid shape instead of accepting them", () => {
  const lyrics = [{ text: "hello" }];

  assert.equal(
    getCachedTranslationInvalidReason(
      {
        provider: "openrouter",
        translations: []
      },
      lyrics
    ),
    "line count mismatch"
  );

  assert.equal(
    getCachedTranslationInvalidReason(
      {
        provider: "openrouter",
        translations: [""]
      },
      lyrics
    ),
    "empty translation at line 0"
  );
});

test("distinguishes a Redis read failure from a cache miss", async () => {
  const redisClient = {
    async get() {
      throw new Error("offline");
    }
  };

  assert.deepEqual(
    await getCachedTranslation(
      "lb:translation:test",
      redisClient
    ),
    {
      value: null,
      readFailed: true
    }
  );
});
