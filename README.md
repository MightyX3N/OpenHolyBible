# OpenHolyBible

A self-hosted Bible reading app for your browser. Run it with Docker on your own server and read every openly licensed Bible translation, with a real page-turning book, an AI helper and read-aloud.

- **Read like a book** — chapters run on from page to page like a printed Bible; turn pages with a 3D page curl by dragging (mouse or touch), clicking the page edge or the arrow keys, or choose slide / scroll. On phones and tablets the page fills the screen and a tap brings the buttons back.
- **Many translations** — every translation from the [Free Use Bible API](https://bible.helloao.org) whose licence is clear, downloaded to your server so reading works offline. Licensed translations (NIV, ESV, NLT …) through your own [API.Bible](https://scripture.api.bible) key.
- **AI helper** — explains verses and pages, gives references that are checked against the stored text, “good to know” notes, and can simplify or translate a page (always marked, with a notice that it may not be 100% correct). Works with Ollama (local), any OpenAI-compatible API, or Anthropic.
- **Library** — every Bible and book on bookshelves with their covers, search by title, author or language, and “Continue reading” where you left off in each.
- **Real books** — chapters, parts, headings, poetry, footnotes (tap the mark), italics and pictures are kept, with a contents panel to jump around.
- **Add your own** — EPUB ebooks, Bible files (USFM, USX, USFX, OSIS, Zefania XML, also zipped) and PDFs. EPUBs and Bible files keep the structure marked in the file; Printed Bibles in PDF are read from their page layout: book titles, chapter numbers, verse numbers, two columns, headings, poetry and the lettered footnotes at the foot of each page, checked against the number of verses in every chapter. Other PDFs are read from their bookmarks, text sizes and indents (scanned pages with OCR). A book's ISBN, found on its copyright page or typed in, fetches its real title, publisher and cover from [Open Library](https://openlibrary.org). The AI checks whether it is a Bible, a Christian book or something else, but you decide.
- **Read aloud** — public-domain human recordings where they exist (BSB: Barry Hays, Bob Souer, Jordan Gilbert; KJV), otherwise a natural AI voice (Kokoro). Generated audio is saved and shared, with a storage limit, and admins can pre-generate whole books.
- **Accounts** — private (invite links and QR codes, profile picker) or public (open sign-up, optional approval). Every profile keeps its own reading place, bookmarks, highlights, notes and settings. Parents can add child profiles with a PIN.
- **Groups and limits** — limit AI questions, voice minutes and upload size per group, give a group its own shelf (for example a Kids group with kid-friendly AI), or lock a book to a group.
- **API and webhooks** — scoped API keys and signed webhooks, so a donation or payment system (or anything else) can add people to groups. Docs at `/api/docs` on your server.
- **Apps for Android, Windows, Linux and Mac** — they work on their own, with profiles (optional PIN) on the device. Connecting to your server is optional and adds the AI helper, AI voices and syncing of reading places, bookmarks and settings.
- **Installable** — the web app works as a PWA. Interface in English and Danish.

## Quick start

```sh
mkdir openholybible && cd openholybible
curl -O https://raw.githubusercontent.com/MightyX3N/OpenHolyBible/main/docker-compose.yml
docker compose up -d
```

Open `http://your-server:8080` and follow the setup (server mode, admin account, AI, translations).

The compose file starts three containers:

| Service | What it does | Needed? |
|---|---|---|
| `openholybible` | The app (port 8080, data in `./data`) | Yes |
| `ollama` | Local AI for the helper. Downloads `qwen2.5:3b` (~2 GB) on first start | Optional — or use an online AI, or none |
| `kokoro` | AI voice for read-aloud (CPU) | Optional — human recordings work without it |

Remove a service from the file if you don't want it. The AI address in setup is `http://ollama:11434`; the voice engine is found automatically at `http://kokoro:8880` (change it in Admin › Read aloud).

### Only the app

```sh
docker run -d --name openholybible -p 8080:8080 -v ./data:/data ghcr.io/mightyx3n/openholybible:latest
```

### Settings

| Variable | Default | |
|---|---|---|
| `PORT` | `8080` | Port inside the container |
| `DATA_DIR` | `/data` | Database, uploads and audio |
| `COOKIE_SECURE` | `false` | Set `true` when served over https (behind a reverse proxy) |
| `KOKORO_URL` | `http://kokoro:8880` | Voice engine looked for during setup |
| `LOG_LEVEL` | `warn` | `info` to log every request |

Everything else is set in the app under **Admin**.

### Updating

```sh
docker compose pull && docker compose up -d
```

## Apps

Download them from the [releases](https://github.com/MightyX3N/OpenHolyBible/releases): an APK for Android (pick `arm64-v8a` for almost every phone), a zip or setup for Windows, an AppImage for Linux and a dmg for Mac.

The apps run the OpenHolyBible server inside themselves, only for that device (Node.js for Mobile Apps on Android, Electron on the desktop). On first start, choose **On this device only** or **Connect to a server**; you can connect later from Settings. When connecting, each profile on the device can be added to your server account, linked to a profile there, or kept on the device.

Building them: `apps/desktop` (`node stage.js && npx electron-builder`) and `apps/android` (`node stage.js && npx cap sync android`, then Gradle). Release builds run on GitHub Actions when `apps/VERSION` changes on main (or a `v*` tag is pushed); Android signing needs two repository secrets: `ANDROID_KEYSTORE_BASE64` and `ANDROID_KEYSTORE_PASSWORD`.

## Licences

OpenHolyBible's own code is released into the public domain under the [Unlicense](LICENSE) — use it for anything.

Bible texts, recordings and voices keep their own licences, and the app shows them:

- Translations come from the Free Use Bible API; only ones with a clear licence are offered, and the rules follow each licence (for example, no AI rewrite or AI voice when a licence forbids changes, and non-commercial texts can't be locked to a group that can be bought).
- API.Bible texts are only shown through your own key, cached as their terms allow, and never sent to the AI.
- Human recordings are public domain from OpenBible.com. The Kokoro voice model is Apache 2.0.
- For files you upload, you are responsible for having the rights.

Bundled fonts (Literata, Inter, EB Garamond) are under the SIL Open Font License. The page curl is [StPageFlip](https://github.com/Nodlik/StPageFlip) (MIT). Other libraries keep their own licences (MIT, Apache 2.0 and similar).

## Development

```sh
cd server && npm install && npm start          # API on :8080 (DATA_DIR defaults to ./data)
cd web && npm install && npm run dev           # interface with hot reload
```

`docker build .` builds the image. GitHub Actions builds and publishes `ghcr.io/mightyx3n/openholybible` for amd64 and arm64 on every push to `main`.
