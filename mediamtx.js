const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync, spawn } = require("child_process");
const AdmZip = require("adm-zip");
const tar = require("tar");

const DEFAULT_VERSION = process.env.MEDIAMTX_VERSION || "v1.17.1";
const DEFAULT_VENDOR_DIR = path.join(__dirname, "vendor", "mediamtx");

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function unique(values) {
  return Array.from(new Set(values.filter(Boolean)));
}

function getLocalIPv4Addresses() {
  const interfaces = os.networkInterfaces();
  const addresses = [];

  for (const entries of Object.values(interfaces)) {
    for (const entry of entries || []) {
      if (entry.family !== "IPv4" || entry.internal) {
        continue;
      }

      addresses.push(entry.address);
    }
  }

  return unique(addresses);
}

function buildCodecArgs(stream) {
  if (stream.codec === "copy") {
    return ["-c:v", "copy"];
  }

  return [
    "-vf",
    "scale=trunc(iw/2)*2:trunc(ih/2)*2",
    "-c:v",
    stream.codec || "libx264",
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
  ];
}

function quoteArgument(value) {
  return `"${String(value).replace(/"/g, '\\"')}"`;
}

function buildRunOnDemandCommand(stream, ffmpegBinaryPath, rtspPort) {
  const args = [
    quoteArgument(ffmpegBinaryPath),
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
    quoteArgument(stream.url),
    "-an",
    ...buildCodecArgs(stream),
    "-f",
    "rtsp",
    "-rtsp_transport",
    "tcp",
    quoteArgument(`rtsp://127.0.0.1:${rtspPort}/${stream.id}`),
  ];

  return args.join(" ");
}

function createConfigText({ ffmpegBinaryPath, ports, streams }) {
  const additionalHosts = unique(["127.0.0.1", "localhost", ...getLocalIPv4Addresses()]);
  const lines = [
    "logLevel: warn",
    "api: yes",
    `apiAddress: 127.0.0.1:${ports.api}`,
    "rtsp: yes",
    `rtspAddress: :${ports.rtsp}`,
    "rtmp: no",
    "srt: no",
    "hls: yes",
    `hlsAddress: :${ports.hls}`,
    "hlsVariant: lowLatency",
    "webrtc: yes",
    `webrtcAddress: :${ports.webrtc}`,
    `webrtcLocalUDPAddress: :${ports.webrtcUdp}`,
    "webrtcAllowOrigins: ['*']",
    "webrtcAdditionalHosts:",
    ...additionalHosts.map((host) => `  - ${host}`),
    "paths:",
  ];

  for (const stream of streams) {
    lines.push(`  ${stream.id}:`);
    lines.push("    runOnDemand: >-");
    lines.push(`      ${buildRunOnDemandCommand(stream, ffmpegBinaryPath, ports.rtsp)}`);
    lines.push("    runOnDemandRestart: yes");
    lines.push("    runOnDemandStartTimeout: 20s");
    lines.push("    runOnDemandCloseAfter: 10s");
  }

  return `${lines.join("\n")}\n`;
}

function resolveLinuxArmVariant() {
  const override = process.env.MEDIAMTX_LINUX_ARM_VARIANT;

  if (override === "armv6" || override === "armv7") {
    return override;
  }

  return "armv7";
}

function resolveReleaseAsset(version, platform = process.platform, arch = process.arch) {

  if (platform === "win32" && arch === "x64") {
    return {
      assetName: `mediamtx_${version}_windows_amd64.zip`,
      archiveType: "zip",
      binaryName: "mediamtx.exe",
    };
  }

  if (platform === "linux" && arch === "x64") {
    return {
      assetName: `mediamtx_${version}_linux_amd64.tar.gz`,
      archiveType: "tar.gz",
      binaryName: "mediamtx",
    };
  }

  if (platform === "linux" && arch === "arm64") {
    return {
      assetName: `mediamtx_${version}_linux_arm64.tar.gz`,
      archiveType: "tar.gz",
      binaryName: "mediamtx",
    };
  }

  if (platform === "linux" && arch === "arm") {
    return {
      assetName: `mediamtx_${version}_linux_${resolveLinuxArmVariant()}.tar.gz`,
      archiveType: "tar.gz",
      binaryName: "mediamtx",
    };
  }

  if (platform === "darwin" && arch === "x64") {
    return {
      assetName: `mediamtx_${version}_darwin_amd64.tar.gz`,
      archiveType: "tar.gz",
      binaryName: "mediamtx",
    };
  }

  if (platform === "darwin" && arch === "arm64") {
    return {
      assetName: `mediamtx_${version}_darwin_arm64.tar.gz`,
      archiveType: "tar.gz",
      binaryName: "mediamtx",
    };
  }

  throw new Error(
    `Unsupported MediaMTX platform: ${platform}/${arch}. Set up the binary manually in runtime/mediamtx/.`,
  );
}

async function extractArchive({ archiveType, archivePath, installDir }) {
  if (archiveType === "zip") {
    const zip = new AdmZip(archivePath);
    zip.extractAllTo(installDir, true);
    return;
  }

  if (archiveType === "tar.gz") {
    await tar.x({
      file: archivePath,
      cwd: installDir,
    });
    return;
  }

  throw new Error(`Unsupported archive type: ${archiveType}`);
}

function removeInstallArtifacts(installDir) {
  if (!fs.existsSync(installDir)) {
    return;
  }

  for (const entry of fs.readdirSync(installDir, { withFileTypes: true })) {
    const target = path.join(installDir, entry.name);

    if (entry.isDirectory()) {
      fs.rmSync(target, { recursive: true, force: true });
      continue;
    }

    fs.rmSync(target, { force: true });
  }
}

class MediaMtxService {
  constructor({ rootDir, ffmpegBinaryPath, streams }) {
    this.rootDir = rootDir;
    this.ffmpegBinaryPath = ffmpegBinaryPath;
    this.streams = streams.map((stream) => ({
      id: stream.id,
      name: stream.name,
      url: stream.url,
      codec: stream.codec,
    }));
    this.version = DEFAULT_VERSION;
    this.installDir = path.join(rootDir, "runtime", "mediamtx");
    this.vendorDir = process.env.MEDIAMTX_VENDOR_DIR || DEFAULT_VENDOR_DIR;
    this.releaseAsset = resolveReleaseAsset(this.version);
    this.binaryPath = path.join(this.installDir, this.releaseAsset.binaryName);
    this.archivePath = path.join(this.vendorDir, this.releaseAsset.assetName);
    this.versionMarkerPath = path.join(this.installDir, ".version");
    this.configPath = path.join(this.installDir, "mediamtx.yml");
    this.process = null;
    this.state = "idle";
    this.lastError = "";
    this.lastLog = "";
    this.ports = {
      rtsp: Number(process.env.MEDIAMTX_RTSP_PORT || 8554),
      hls: Number(process.env.MEDIAMTX_HLS_PORT || 8888),
      webrtc: Number(process.env.MEDIAMTX_WEBRTC_PORT || 8889),
      webrtcUdp: Number(process.env.MEDIAMTX_WEBRTC_UDP_PORT || 8189),
      api: Number(process.env.MEDIAMTX_API_PORT || 9997),
    };
  }

  getStatus() {
    return {
      state: this.state,
      lastError: this.lastError,
      lastLog: this.lastLog,
      ports: this.ports,
    };
  }

  async ensureInstalled() {
    ensureDir(this.installDir);
    const currentVersion = fs.existsSync(this.versionMarkerPath)
      ? fs.readFileSync(this.versionMarkerPath, "utf8").trim()
      : "";

    if (fs.existsSync(this.binaryPath) && currentVersion === this.version) {
      return;
    }

    if (!fs.existsSync(this.archivePath)) {
      throw new Error(
        `Missing local MediaMTX archive: vendor/mediamtx/${this.releaseAsset.assetName}.`,
      );
    }

    removeInstallArtifacts(this.installDir);
    await extractArchive({
      archiveType: this.releaseAsset.archiveType,
      archivePath: this.archivePath,
      installDir: this.installDir,
    });

    if (process.platform !== "win32") {
      fs.chmodSync(this.binaryPath, 0o755);
    }

    fs.writeFileSync(this.versionMarkerPath, `${this.version}\n`, "utf8");
  }

  writeConfig() {
    const configText = createConfigText({
      ffmpegBinaryPath: this.ffmpegBinaryPath,
      ports: this.ports,
      streams: this.streams,
    });

    fs.writeFileSync(this.configPath, configText, "utf8");
  }

  killOwnedProcesses() {
    if (process.platform === "win32") {
      const binaryPath = this.binaryPath.replace(/'/g, "''");
      const command = [
        "Get-CimInstance Win32_Process -Filter \"Name = 'mediamtx.exe'\"",
        `| Where-Object { $_.CommandLine -like '*${binaryPath}*' }`,
        "| ForEach-Object { Stop-Process -Id $_.ProcessId -Force }",
      ].join(" ");

      try {
        execFileSync("powershell.exe", ["-NoProfile", "-Command", command], {
          stdio: "ignore",
        });
      } catch {
        // Ignore when no previous process is found.
      }

      return;
    }

    try {
      const output = execFileSync("ps", ["-eo", "pid=,args="], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      });

      for (const line of output.split(/\r?\n/)) {
        const trimmed = line.trim();

        if (!trimmed || !trimmed.includes(this.binaryPath)) {
          continue;
        }

        const [pidText] = trimmed.split(/\s+/, 1);
        const pid = Number(pidText);

        if (!Number.isFinite(pid) || pid === process.pid) {
          continue;
        }

        try {
          process.kill(pid, "SIGTERM");
        } catch {
          // Ignore processes that disappear during cleanup.
        }
      }
    } catch {
      // Ignore cleanup failures on platforms without ps.
    }
  }

  async start() {
    if (this.process) {
      return;
    }

    this.killOwnedProcesses();
    await sleep(300);
    await this.ensureInstalled();
    this.writeConfig();

    this.state = "starting";
    this.lastError = "";
    this.lastLog = "";

    const child = spawn(this.binaryPath, [this.configPath], {
      cwd: this.installDir,
      windowsHide: process.platform === "win32",
      stdio: ["ignore", "pipe", "pipe"],
    });

    this.process = child;

    const captureLine = (line) => {
      const trimmed = line.trim();

      if (!trimmed) {
        return;
      }

      this.lastLog = trimmed;

      if (/(error|failed|panic|fatal|unable|denied|timed out)/i.test(trimmed)) {
        this.lastError = trimmed;
      }
    };

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");

    child.stdout.on("data", (chunk) => {
      for (const line of chunk.split(/\r?\n/)) {
        captureLine(line);
      }
    });

    child.stderr.on("data", (chunk) => {
      for (const line of chunk.split(/\r?\n/)) {
        captureLine(line);
      }
    });

    child.on("error", (error) => {
      this.process = null;
      this.state = "error";
      this.lastError = error.message;
    });

    child.on("exit", (code, signal) => {
      this.process = null;
      this.state = "stopped";

      if (code || signal) {
        this.lastError = `MediaMTX exited (code=${code ?? "null"}, signal=${signal ?? "null"})`;
      }
    });

    await this.waitUntilReady();
    this.state = "running";
  }

  async waitUntilReady() {
    for (let attempt = 0; attempt < 40; attempt += 1) {
      try {
        const response = await fetch(`http://127.0.0.1:${this.ports.api}/v3/paths/list`);

        if (response.ok) {
          return;
        }
      } catch {
        // Server is still starting.
      }

      await sleep(500);
    }

    throw new Error("MediaMTX control API did not become ready in time.");
  }

  async listPathStates() {
    try {
      const response = await fetch(`http://127.0.0.1:${this.ports.api}/v3/paths/list`, {
        headers: {
          "User-Agent": "HKCamera/1.0",
        },
      });

      if (!response.ok) {
        return new Map();
      }

      const payload = await response.json();
      const items = Array.isArray(payload.items) ? payload.items : [];
      return new Map(items.map((item) => [item.name, item]));
    } catch (error) {
      this.lastError = error.message;
      return new Map();
    }
  }

  stop() {
    if (!this.process) {
      return;
    }

    this.process.kill("SIGTERM");
  }
}

module.exports = {
  MediaMtxService,
  resolveReleaseAsset,
};
