import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const contentScriptUrl = new URL(
  "../../extension/content.js",
  import.meta.url
);

test("reuses a successful translation for identical provisional lyric text", async () => {
  const source = await readFile(contentScriptUrl, "utf8");
  const messages = [];
  const videoId = "abcdefghijk";

  const context = {
    URL,
    URLSearchParams,
    Date,
    console: {
      log() {},
      info() {},
      warn() {},
      error() {}
    },
    chrome: {
      runtime: {
        id: "test",
        sendMessage: async message => {
          messages.push(message);
          return {
            success: true,
            provider: "google",
            cached: true,
            processingTime: 1,
            lyrics: message.lyrics.map(line => ({
              ...line,
              translation: "translated",
              transliteration: "romanized"
            }))
          };
        }
      },
      storage: {
        local: {
          get: async defaults => defaults
        },
        onChanged: {
          addListener() {}
        }
      }
    },
    window: {
      location: {
        href: `https://www.youtube.com/watch?v=${videoId}`
      },
      addEventListener() {},
      removeEventListener() {}
    },
    document: {
      getElementById() {
        return null;
      }
    },
    setInterval() {
      return 1;
    },
    clearInterval() {},
    setTimeout,
    clearTimeout
  };

  vm.createContext(context);
  vm.runInContext(source, context);
  vm.runInContext(`
    currentVideoId = "${videoId}";
    requestVersion = 1;
    lyrics = [{ start: 0, end: 2, text: "hello" }];
  `, context);

  await vm.runInContext(
    `requestTranslation({ videoId: "${videoId}" }, 1, lyrics)`,
    context
  );

  await vm.runInContext(
    `requestTranslation({ videoId: "${videoId}" }, 1, lyrics)`,
    context
  );

  assert.equal(messages.length, 1);
  assert.equal(
    vm.runInContext("lyrics[0].translation", context),
    "translated"
  );
});

test("keeps an in-flight provisional translation valid when alignment reuses it", async () => {
  const source = await readFile(contentScriptUrl, "utf8");
  const messages = [];
  let resolveMessage;
  const videoId = "abcdefghijk";

  const context = {
    URL,
    URLSearchParams,
    Date,
    console: {
      log() {},
      info() {},
      warn() {},
      error() {}
    },
    chrome: {
      runtime: {
        id: "test",
        sendMessage: message => {
          messages.push(message);
          return new Promise(resolve => {
            resolveMessage = resolve;
          });
        }
      },
      storage: {
        local: {
          get: async defaults => defaults
        },
        onChanged: {
          addListener() {}
        }
      }
    },
    window: {
      location: {
        href: `https://www.youtube.com/watch?v=${videoId}`
      },
      addEventListener() {},
      removeEventListener() {}
    },
    document: {
      getElementById() {
        return null;
      }
    },
    setInterval() {
      return 1;
    },
    clearInterval() {},
    setTimeout,
    clearTimeout
  };

  vm.createContext(context);
  vm.runInContext(source, context);
  vm.runInContext(`
    currentVideoId = "${videoId}";
    requestVersion = 1;
    lyrics = [{ start: 0, end: 2, text: "hello" }];
  `, context);

  const provisionalRequest = vm.runInContext(
    `requestTranslation({ videoId: "${videoId}" }, 1, lyrics)`,
    context
  );
  await vm.runInContext(
    `requestTranslation({ videoId: "${videoId}" }, 1, lyrics)`,
    context
  );

  assert.equal(messages.length, 1);
  resolveMessage({
    success: true,
    provider: "google",
    cached: true,
    processingTime: 1,
    lyrics: messages[0].lyrics.map(line => ({
      ...line,
      translation: "translated",
      transliteration: "romanized"
    }))
  });
  await provisionalRequest;

  assert.equal(
    vm.runInContext("lyrics[0].translation", context),
    "translated"
  );
  assert.equal(
    vm.runInContext("translationStatus", context),
    "success"
  );
});

test("preserves provisional translations when only alignment timestamps change", async () => {
  const source = await readFile(contentScriptUrl, "utf8");
  const context = {
    URL,
    URLSearchParams,
    Date,
    console: {
      log() {},
      info() {},
      warn() {},
      error() {}
    },
    chrome: {
      runtime: { id: "test" },
      storage: {
        local: { get: async defaults => defaults },
        onChanged: { addListener() {} }
      }
    },
    window: {
      location: { href: "https://www.youtube.com/watch?v=abcdefghijk" },
      addEventListener() {},
      removeEventListener() {}
    },
    document: { getElementById: () => null },
    setInterval: () => 1,
    clearInterval() {},
    setTimeout,
    clearTimeout
  };

  vm.createContext(context);
  vm.runInContext(source, context);

  const merged = vm.runInContext(`preserveTranslations(
    [{ start: 2, end: 4, text: "hello" }],
    [{ start: 0, end: 2, text: "hello", translation: "translated", transliteration: "romanized" }]
  )`, context);

  assert.equal(merged[0].start, 2);
  assert.equal(merged[0].translation, "translated");
  assert.equal(merged[0].transliteration, "romanized");
});
