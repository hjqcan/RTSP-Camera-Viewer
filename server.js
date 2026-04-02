const fs = require("fs");
const path = require("path");
const express = require("express");
const { spawn } = require("child_process");
const dotenv = require("dotenv");
const ffmpegPath = require("ffmpeg-static");
const { MediaMtxService } = require("./mediamtx");

const rootDir = __dirname;
dotenv.config({ path: path.join(rootDir, ".env") });

const app = express();
const port = Number(process.env.PORT || 3000);
const streamsRoot = path.join(rootDir, "streams");
const vendorHlsPath = require.resolve("hls.js/dist/hls.min.js");

const streamDefinitions = [
  {
    id: "main",
    name: process.env.MAIN_STREAM_NAME || "Main stream",
    url: process.env.MAIN_RTSP_URL,
    codec: process.env.MAIN_CODEC || "libx264",
  },
  {
    id: "sub",
    name: process.env.SUB_STREAM_NAME || "Sub stream",
    url: process.env.SUB_RTSP_URL,
    codec: process.env.SUB_CODEC || "libx264",
  },
].filter((stream) => stream.url);

if (!ffmpegPath) {
  throw new Error("ffmpeg-static did not resolve a binary path.");
}

if (streamDefinitions.length === 0) {
  console.error(
    [
      "No RTSP streams are configured.",
      "Copy .env.example to .env, then set MAIN_RTSP_URL and/or SUB_RTSP_URL.",
      "See README.md for camera URL examples and setup notes.",
    ].join("\n"),
  );
  process.exit(1);
}

function ensureCleanDirectory(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });

  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const target = path.join(dirPath, entry.name);

    if (entry.isDirectory()) {
      fs.rmSync(target, { recursive: true, force: true });
      continue;
    }

    fs.rmSync(target, { force: true });
  }
}

class HlsRelay {
  constructor(stream) {
    this.stream = stream;
    this.outputDir = path.join(streamsRoot, stream.id);
    this.manifestPath = path.join(this.outputDir, "index.m3u8");
    this.process = null;
    this.state = "idle";
    this.lastError = "";
    this.lastStartedAt = null;
    this.restartTimer = null;
    this.stopping = false;
  }

  getStatus() {
    const manifestIsFresh = this.isManifestFresh();
    const effectiveState =
      manifestIsFresh && (this.state === "starting" || this.state === "running")
        ? "running"
        : this.state;

    return {
      id: this.stream.id,
      name: this.stream.name,
      state: effectiveState,
      codec: this.stream.codec,
      manifest: `/hls/${this.stream.id}/index.m3u8`,
      lastStartedAt: this.lastStartedAt,
      lastError: this.lastError,
    };
  }

  isManifestFresh() {
    if (!fs.existsSync(this.manifestPath)) {
      return false;
    }

    const stats = fs.statSync(this.manifestPath);
    return Date.now() - stats.mtimeMs < 8000;
  }

  start() {
    if (this.process || this.stopping) {
      return;
    }

    ensureCleanDirectory(this.outputDir);
    this.state = "starting";
    this.lastStartedAt = new Date().toISOString();
    this.lastError = "";

    const child = spawn(ffmpegPath, this.buildArgs(), {
      windowsHide: true,
      stdio: ["ignore", "ignore", "pipe"],
    });

    this.process = child;

    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => {
      const lines = chunk
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);

      for (const line of lines) {
        if (/(error|failed|unable|invalid|timed out|refused|denied)/i.test(line)) {
          this.lastError = line;
        }
      }
    });

    child.on("error", (error) => {
      this.lastError = error.message;
      this.state = "error";
      this.process = null;
      this.scheduleRestart();
    });

    child.on("exit", (code, signal) => {
      this.process = null;

      if (this.stopping) {
        this.state = "stopped";
        return;
      }

      this.state = "restarting";
      this.lastError = `ffmpeg exited (code=${code ?? "null"}, signal=${signal ?? "null"})`;
      this.scheduleRestart();
    });
  }

  buildArgs() {
    const usesCopyCodec = this.stream.codec === "copy";

    return [
      "-hide_banner",
      "-loglevel",
      "warning",
      "-rtsp_transport",
      "tcp",
      "-fflags",
      "nobuffer",
      "-flags",
      "low_delay",
      "-i",
      this.stream.url,
      "-an",
      ...(usesCopyCodec
        ? ["-c:v", "copy"]
        : [
            "-vf",
            "scale=trunc(iw/2)*2:trunc(ih/2)*2",
            "-c:v",
            this.stream.codec,
            "-pix_fmt",
            "yuv420p",
            "-preset",
            "ultrafast",
            "-tune",
            "zerolatency",
            "-g",
            "30",
            "-keyint_min",
            "30",
            "-sc_threshold",
            "0",
          ]),
      "-f",
      "hls",
      "-hls_time",
      "1",
      "-hls_list_size",
      "5",
      "-hls_flags",
      "delete_segments+append_list+omit_endlist+program_date_time+independent_segments",
      "-hls_segment_filename",
      path.join(this.outputDir, "segment_%03d.ts"),
      this.manifestPath,
    ];
  }

  scheduleRestart() {
    if (this.restartTimer || this.stopping) {
      return;
    }

    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      this.start();
    }, 3000);
  }

  stop() {
    this.stopping = true;

    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }

    if (this.process) {
      this.process.kill("SIGTERM");
    }
  }

  restart() {
    this.stop();
    this.stopping = false;
    this.process = null;
    this.state = "starting";
    this.lastError = "";
    this.start();
  }
}

fs.mkdirSync(streamsRoot, { recursive: true });

const relays = new Map(
  streamDefinitions.map((stream) => [stream.id, new HlsRelay(stream)]),
);

for (const relay of relays.values()) {
  relay.start();
}

const mediaMtx = new MediaMtxService({
  rootDir,
  ffmpegBinaryPath: ffmpegPath,
  streams: streamDefinitions,
});

function buildWebRtcStreamState(stream, pathState) {
  const readers = Array.isArray(pathState?.readers) ? pathState.readers.length : 0;
  const ready = Boolean(pathState?.ready);

  return {
    id: stream.id,
    name: stream.name,
    codec: stream.codec,
    path: stream.id,
    state:
      mediaMtx.getStatus().state !== "running"
        ? mediaMtx.getStatus().state
        : ready
          ? "running"
          : "standby",
    readers,
    bytesReceived: Number(pathState?.bytesReceived || 0),
    sourceReady: ready,
  };
}

app.use(express.json());
app.use("/assets", express.static(path.join(rootDir, "public")));
app.use(
  "/hls",
  express.static(streamsRoot, {
    etag: false,
    cacheControl: false,
    setHeaders(res) {
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
      res.setHeader("Pragma", "no-cache");
      res.setHeader("Expires", "0");
      res.setHeader("Access-Control-Allow-Origin", "*");
    },
  }),
);

app.get("/vendor/hls.min.js", (_req, res) => {
  res.sendFile(vendorHlsPath);
});

app.get("/api/streams", (_req, res) => {
  res.json({
    serverTime: new Date().toISOString(),
    streams: Array.from(relays.values()).map((relay) => relay.getStatus()),
    mediaServer: mediaMtx.getStatus(),
  });
});

app.get("/api/webrtc/streams", async (_req, res) => {
  const pathStates = await mediaMtx.listPathStates();

  res.json({
    serverTime: new Date().toISOString(),
    mediaServer: mediaMtx.getStatus(),
    streams: streamDefinitions.map((stream) =>
      buildWebRtcStreamState(stream, pathStates.get(stream.id)),
    ),
  });
});

app.post("/api/streams/:id/restart", (req, res) => {
  const relay = relays.get(req.params.id);

  if (!relay) {
    res.status(404).json({ message: "Stream not found." });
    return;
  }

  relay.restart();
  res.json({ ok: true });
});

app.get("/", (_req, res) => {
  res.sendFile(path.join(rootDir, "public", "index.html"));
});

app.get("/webrtc", (_req, res) => {
  res.sendFile(path.join(rootDir, "public", "webrtc.html"));
});

async function bootstrap() {
  try {
    await mediaMtx.start();
  } catch (error) {
    mediaMtx.state = "error";
    mediaMtx.lastError = error.message;
  }

  const server = app.listen(port, () => {
    console.log(`RTSP camera viewer demo is running at http://localhost:${port}`);
  });

  function shutdown() {
    for (const relay of relays.values()) {
      relay.stop();
    }

    mediaMtx.stop();

    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1500).unref();
  }

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

bootstrap().catch((error) => {
  console.error(error);
  process.exit(1);
});
