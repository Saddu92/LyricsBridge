// // import {

// //   detectScript,
// //   transliterateText,
// //   transliterateLyrics

// // } from "../backend/services/transliteration.services.js";


// // const samples = [

// //   "മലരേ",

// //   "உயிரே",

// //   "ప్రేమ",

// //   "ಪ್ರೀತಿ",

// //   "नमस्ते",

// //   "Malare",

// //   "Hello World",

// //   ""

// // ];


// // console.table(

// //   samples.map(text => ({

// //     original: text,

// //     script: detectScript(text) || "Latin / Unknown",

// //     transliteration: transliterateText(text)

// //   }))

// // );


// // // Test timestamp preservation

// // const lyrics = [

// //   {
// //     start: 10,
// //     end: 15,
// //     text: "മലരേ"
// //   },

// //   {
// //     start: 15,
// //     end: 20,
// //     text: "உயிரே"
// //   }

// // ];


// // console.log(
// //   JSON.stringify(
// //     transliterateLyrics(lyrics),
// //     null,
// //     2
// //   )
// // );



// import "dotenv/config";

// import {
//   translateWithOpenRouter
// } from "./providers/openrouter.provider.js";
// const lines = [

//   {
//     id: 0,
//     text: "തെളിമാനം മഴവില്ലിൻ നിറമണിയും നേരം"
//   },

//   {
//     id: 1,
//     text: "നിറമാർന്നൊരു കനവെന്നിൽ തെളിയുന്ന പോലെ"
//   }

// ];


// async function test() {

//   try {

//     console.log(
//       "Testing OpenRouter translation..."
//     );

//     const startTime = Date.now();

//     const translations =
//       await translateWithOpenRouter(lines);

//     const result = lines.map(line => ({

//       id: line.id,

//       original: line.text,

//       translation: translations.find(
//         item => item.id === line.id
//       )?.translation

//     }));

//     console.table(result);

//     console.log(
//       "Total time:",
//       Date.now() - startTime,
//       "ms"
//     );

//     console.log("TEST PASSED");

//   } catch (error) {

//     console.error("TEST FAILED");

//     console.error("Status:", error.status);

//     console.error("Message:", error.message);

//   }

// }


// test();



import redis from "./config/redis.js";

async function testRedis() {

  try {

    console.log("[Redis] Testing connection...");

    const startTime = Date.now();

    // Test connectivity

    const pong = await redis.ping();

    console.log("[Redis] Ping:", pong);


    // Store test data

    await redis.set(
      "lb:test",
      "LyricBridge Redis working",
      { ex: 60 }
    );


    // Retrieve test data

    const value = await redis.get("lb:test");

    console.log("[Redis] Value:", value);


    // Check expiration time

    const ttl = await redis.ttl("lb:test");

    console.log("[Redis] TTL:", ttl, "seconds");


    console.log(
      "[Redis] Processing time:",
      Date.now() - startTime,
      "ms"
    );

    console.log("[Redis] TEST PASSED");

  } catch (error) {

    console.error("[Redis] TEST FAILED");

    console.error("[Redis] Error:", error.message);

    process.exitCode = 1;

  }

}

testRedis();