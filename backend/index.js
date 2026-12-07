import "dotenv/config";

import express from "express";
import cors from "cors";
import rateLimit from "express-rate-limit";


import translationRoutes from "./routes/translation.routes.js";
import alignmentRoutes from "./routes/alignment.routes.js";

const app = express();

const PORT = process.env.PORT || 5000;


// Trust Render's reverse proxy

if (process.env.NODE_ENV === "production") {
  app.set("trust proxy", 1);
}


// Middleware

app.disable("x-powered-by");

app.use(cors());

app.use(express.json({
  limit: "256kb"
}));


// General API rate limiter

const apiLimiter = rateLimit({

  windowMs: 60 * 1000,

  limit: 120,

  standardHeaders: "draft-7",

  legacyHeaders: false,

  message: {
    success: false,
    error: "Too many requests. Please try again later."
  }

});


// Alignment job creation limiter

const alignmentLimiter = rateLimit({

  windowMs: 60 * 1000,

  limit: 5,

  standardHeaders: "draft-7",

  legacyHeaders: false,

  message: {
    success: false,
    error: "Too many synchronization requests."
  }

});


// Translation limiter

const translationLimiter = rateLimit({

  windowMs: 60 * 1000,

  limit: 15,

  standardHeaders: "draft-7",

  legacyHeaders: false,

  message: {
    success: false,
    error: "Too many translation requests."
  }

});


// Health check

app.get("/", (req, res) => {

  res.json({
    success: true,
    message: "LyricBridge backend is running"
  });

});


// Apply general rate limiter


app.use("/api", apiLimiter);



// Limit only alignment job creation

app.post(
  "/api/alignment/jobs",
  alignmentLimiter
);


// Translation routes

app.use(
  "/api/translate",
  translationLimiter,
  translationRoutes
);


// Alignment routes

app.use(
  "/api/alignment",
  alignmentRoutes
);


// Start server

app.listen(PORT, "0.0.0.0", () => {

  console.log(
    `LyricBridge running on port ${PORT}`
  );

  console.log(
    "Translation mode:",
    process.env.TRANSLATION_PROVIDER || "auto"
  );

});