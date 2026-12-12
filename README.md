
# 🎵 LyricBridge

### Enjoy the music. Understand the meaning.

LyricBridge is a Chrome extension that brings synchronized lyrics,
English translations, and transliteration directly to YouTube.

Enjoy your favourite regional songs without constantly switching
tabs to search for their meaning.

![Version](https://img.shields.io/badge/version-v0.1.0--beta-blue)
![Platform](https://img.shields.io/badge/platform-Chrome-green)
![Status](https://img.shields.io/badge/status-Early%20Beta-orange)
![Backend](https://img.shields.io/badge/backend-Node.js-green)
![Cache](https://img.shields.io/badge/cache-Redis-red)
[![Download LyricBridge](https://img.shields.io/badge/Download-LyricBridge%20Beta-blue?style=for-the-badge&logo=googlechrome)](https://github.com/Saddu92/LyricsBridge/releases/tag/v0.1.0-beta)

---

## 💡 Why LyricBridge?

Music has no language barrier, but understanding the lyrics
can make the listening experience even more meaningful.

As someone who frequently listens to Tamil, Telugu and Malayalam
songs without necessarily understanding the language, I wanted
a way to enjoy music and understand its meaning simultaneously.

That's what inspired me to build LyricBridge.

---

## ✨ Features

- **Automatic Song Detection**  
  Detects the currently playing YouTube video and identifies
  the song using available video metadata.

- **Intelligent Lyrics Matching**  
  Retrieves and evaluates lyrics using song titles, movie titles,
  video duration and available language information.

- **English Translation**  
  Understand the meaning of regional songs without leaving YouTube.

- **Transliteration**  
  Read regional lyrics in English script and sing along.

- **AI-Assisted Synchronization**  
  Reuses suitable existing timestamps and performs additional
  alignment when synchronization is required.

- **Playlist Support**  
  Automatically detects video changes in YouTube playlists.

- **Redis Caching**  
  Reuses previously processed translations and synchronization
  results to reduce loading time and unnecessary API calls.

- **Multi-Provider Fallback**  
  Uses alternative translation providers when a provider
  becomes unavailable.

---

## 📥 Installation Guide

LyricBridge is currently available as an early beta
through GitHub Releases.
👉 [Download LyricBridge v0.1.0 Beta](https://github.com/Saddu92/LyricsBridge/releases/tag/v0.1.0-beta)

### Step 1 — Download the extension

1. Navigate to the **Releases** section of this repository.
2. Download `LyricBridge-v0.1.0-beta.zip`.
3. Extract the downloaded ZIP file.

> Do not select the ZIP file directly when installing the extension.

### Step 2 — Open Chrome Extensions

Open Google Chrome and enter the following address:

    chrome://extensions/

Alternatively, navigate to:

    Chrome Menu → Extensions → Manage Extensions

### Step 3 — Enable Developer Mode

Enable the **Developer mode** toggle located in the
top-right corner of the Extensions page.

### Step 4 — Load LyricBridge

1. Click **Load unpacked**.
2. Select the extracted extension folder containing `manifest.json`.
3. LyricBridge should now appear in your installed extensions.

### Step 5 — Enjoy Your Music

1. Open YouTube.
2. Play a supported song.
3. Allow LyricBridge to detect and process the lyrics.
4. Enjoy the translated and synchronized lyrics.

Previously processed songs should load faster.
New songs may require additional processing time.

---

## 🎬 Demo
[Watch the working demonstration and installation walkthrough](https://drive.google.com/file/d/1RZCzyZSwlZvmCDyrieyNQuRmW_iWwuLt/view?usp=sharing)

Watch the installation walkthrough and working demonstration
to see LyricBridge in action.

---

## 🎧 Songs You Can Try

Here are some songs from my testing playlist:

| Song |
|------|
| Alaaka Loova |
| Ada Bommale |
| Maate Vinadhuga |
| Malare |
| Manavaalan Thug |
| Inkem Inkem |
| Malare Kaayi |
| Appadi Podu |
| Sapta Sagaradaache Ello |
| Naakka Mukka |

And many more!

Availability depends on lyrics coverage, synchronization
compatibility and external API availability.

---

## 🌐 Language Support

LyricBridge primarily focuses on:

| Language | English Translation | Transliteration |
|----------|---------------------|-----------------|
| Tamil | ✅ | ✅ |
| Telugu | ✅ | ✅ |
| Malayalam | ✅ | ✅ |
| Kannada | Experimental | Experimental |

Translation quality and lyrics availability may vary
depending on the song.

---

## 🏗️ System Architecture

![LyricBridge System Architecture](assets/system-architecture.png)

LyricBridge follows a modular architecture that separates
client-side playback, lyrics retrieval, translation,
synchronization and caching.

### How It Works

1. The Chrome extension detects the active YouTube video
   and extracts its metadata.

2. The lyrics matching engine searches LRCLIB and evaluates
   available lyrics candidates.

3. Selected lyrics are processed through independent
   translation and synchronization workflows.

4. The backend checks Redis for previously processed results.

5. On a cache miss, the relevant processing service is invoked.

6. Existing timestamps are reused when suitable.
   AI-assisted alignment is invoked only when required.

7. Successful processing results are cached for future requests.

8. The Chrome extension renders lyrics according to
   the current YouTube playback position.

---

## ⚙️ Key Engineering Decisions

### Cache-First Processing

LyricBridge uses Upstash Redis to maintain reusable
translation and video-specific synchronization results.

**Cache Hit**

- Reuse existing processed results.
- Avoid repeated translation or alignment API calls.
- Reduce processing latency.

**Cache Miss**

- Invoke the required processing service.
- Validate successful results.
- Store results for future requests.

### Conditional AI Invocation

Not every song requires AI-based synchronization.

When suitable synchronized lyrics are already available,
LyricBridge reuses their timestamps.

Additional alignment may be triggered when timestamps
are missing or the lyrics timing does not match
the current video.

This reduces unnecessary API consumption.

### Parallel Processing

Translation and required synchronization can be processed
independently, avoiding unnecessary sequential waiting.

### Provider Fallback

The translation workflow supports alternative providers
to reduce dependency on a single external service.

### Client-Side Playback Synchronization

Once lyrics and timestamps are available, the extension
uses the video's current playback position to display
the appropriate lyric line locally.

Continuous AI requests are not required during playback.

---

## 🛠️ Tech Stack

### Chrome Extension

- JavaScript
- HTML
- CSS
- Chrome Extension APIs
- Manifest V3

### Backend

- Node.js
- Express.js
- REST APIs

### Caching

- Redis
- Upstash

### External Integrations

- LRCLIB — Lyrics retrieval
- Google Gemini — AI translation
- OpenRouter — Alternative AI translation models
- Google Translate — Translation fallback
- Sarvam AI — Audio-based alignment
- Sanscript — Transliteration

External provider availability may vary depending
on configuration and API quotas.

---

## 📁 Project Structure

    LyricBridge/
    │
    ├── extension/
    │   ├── manifest.json
    │   ├── background.js
    │   ├── content.js
    │   ├── player.js
    │   ├── lyrics.js
    │   ├── popup.html
    │   ├── popup.js
    │   ├── popup.css
    │   └── styles.css
    │
    ├── backend/
    │   ├── config/
    │   ├── providers/
    │   ├── routes/
    │   ├── services/
    │   ├── vendor/
    │   ├── index.js
    │   └── package.json
    │
    ├── assets/
    │   └── system-architecture.png
    │
    └── README.md

---

## ⚠️ Current Limitations

LyricBridge is currently an early beta and is not
a fully production-ready application.

### Lyrics Availability

LyricBridge depends on lyrics available through LRCLIB.

If suitable lyrics are unavailable, the extension
may not be able to process the song.

### Translation Accuracy

Some translations may convey literal meanings rather
than poetic expressions, cultural references or
the songwriter's intended interpretation.

### API Quotas

This project currently relies on free-tier external APIs.

You may occasionally encounter:

    Lyrics Found — Sync Not Available

This can happen because of API quota exhaustion,
alignment failures or synchronization limitations.

If new songs stop working after some time, external
API credits may have been exhausted.

Previously cached songs may continue to work as long
as the backend and Redis cache remain available.

### First-Time Processing

A song that has not been processed before may take
longer to load.

Please be patient while the required processing
is completed.

### Mobile Support

LyricBridge currently supports desktop Chrome.

Mobile devices are not supported at this stage.
I plan to explore possible mobile implementations
in the future.

---

## 🗺️ Future Roadmap

- [ ] Improve lyrics matching accuracy
- [ ] Improve synchronization for different video versions
- [ ] Improve contextual and poetic translations
- [ ] Expand regional language support
- [ ] Improve handling of songs with introductory dialogues
- [ ] Optimize API usage and processing latency
- [ ] Improve extension UI and customization
- [ ] Explore mobile compatibility
- [ ] Explore Chrome Web Store distribution

---

## 🐞 Feedback and Bug Reports

Your feedback can help improve LyricBridge.

If you encounter an issue, please create a GitHub Issue
with the following information:

- Song name
- YouTube video URL
- Expected behaviour
- Actual behaviour
- Screenshot, if available

Suggestions, feature requests and technical
improvement ideas are always welcome.

---

## 🙏 Acknowledgements

Thanks to LRCLIB, Upstash Redis and the external
translation and alignment providers that make
this project possible.

---

## 📜 Disclaimer

LyricBridge is an independent experimental project
and is not affiliated with YouTube or Google.

Lyrics and music belong to their respective copyright
owners. LyricBridge does not claim ownership of them.

---

## 👨‍💻 Developer

**Mohammad Saad Shaikh**

Built with curiosity, a love for music,
and a passion for software engineering.

If you find this project useful, consider giving
the repository a ⭐.

---

### Still wondering why this Kolaveri Di?

Now you can find out with LyricBridge! 🎶
