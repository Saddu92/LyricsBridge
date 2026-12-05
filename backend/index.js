import "dotenv/config";
import express from "express";
import cors from "cors";

import translationRoutes from
  "./routes/translation.routes.js";

const app = express();

app.use(cors());

app.use(express.json({
  limit: "256kb"
}));

app.get("/", (req, res) => {
  res.json({
    success: true,
    message: "LyricBridge API is running"
  });
});

app.use(
  "/api/translate",
  translationRoutes
);

const PORT = process.env.PORT || 5000;

app.listen(PORT, "127.0.0.1", () => {

  console.log(
    `LyricBridge running on port ${PORT}`
  );

  console.log(
    `Translation mode: ${
      process.env.TRANSLATION_PROVIDER || "auto"
    }`
  );
});