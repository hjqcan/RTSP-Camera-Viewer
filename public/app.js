const grid = document.getElementById("streamGrid");
const template = document.getElementById("streamCardTemplate");
const serverClock = document.getElementById("serverClock");

const players = new Map();

function createPlayer(stream) {
  const node = template.content.cloneNode(true);
  const card = node.querySelector(".card");
  const label = node.querySelector(".card-label");
  const title = node.querySelector(".card-title");
  const badge = node.querySelector("[data-state]");
  const codec = node.querySelector("[data-codec]");
  const error = node.querySelector("[data-error]");
  const restartButton = node.querySelector("[data-restart]");
  const video = node.querySelector("video");

  label.textContent = stream.id === "main" ? "Primary stream" : "Secondary stream";
  title.textContent = stream.name;
  codec.textContent = stream.codec;
  card.dataset.streamId = stream.id;

  restartButton.addEventListener("click", async () => {
    restartButton.disabled = true;

    try {
      await fetch(`/api/streams/${stream.id}/restart`, { method: "POST" });
    } finally {
      setTimeout(() => {
        restartButton.disabled = false;
      }, 1500);
    }
  });

  grid.appendChild(node);

  const entry = {
    video,
    badge,
    error,
    codec,
    hls: null,
    manifest: stream.manifest,
  };

  players.set(stream.id, entry);
  attachSource(entry, stream.manifest);
  updateCard(stream);
}

function attachSource(entry, manifest) {
  const cacheBustedManifest = `${manifest}?t=${Date.now()}`;

  if (entry.hls) {
    entry.hls.destroy();
    entry.hls = null;
  }

  if (window.Hls?.isSupported()) {
    const hls = new Hls({
      liveSyncDurationCount: 2,
      liveMaxLatencyDurationCount: 5,
      maxLiveSyncPlaybackRate: 1.2,
    });

    hls.loadSource(cacheBustedManifest);
    hls.attachMedia(entry.video);
    hls.on(Hls.Events.ERROR, (_event, data) => {
      if (!data.fatal) {
        return;
      }

      entry.error.textContent = `Player error: ${data.details || "unknown"}`;

      if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
        hls.startLoad();
        return;
      }

      if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
        hls.recoverMediaError();
        return;
      }

      setTimeout(() => attachSource(entry, manifest), 1500);
    });

    entry.hls = hls;
    return;
  }

  if (entry.video.canPlayType("application/vnd.apple.mpegurl")) {
    entry.video.src = cacheBustedManifest;
  } else {
    entry.error.textContent = "This browser does not support HLS playback.";
  }
}

function updateCard(stream) {
  const entry = players.get(stream.id);

  if (!entry) {
    createPlayer(stream);
    return;
  }

  entry.codec.textContent = stream.codec;
  entry.error.textContent = stream.lastError || "";

  const upperState = stream.state.toUpperCase();
  entry.badge.textContent = upperState;
  entry.badge.dataset.tone =
    stream.state === "running"
      ? "ok"
      : stream.state === "error" || stream.state === "restarting"
        ? "error"
        : "waiting";

  if (entry.manifest !== stream.manifest) {
    entry.manifest = stream.manifest;
    attachSource(entry, stream.manifest);
  }
}

async function refreshStatus() {
  try {
    const response = await fetch("/api/streams", { cache: "no-store" });
    const payload = await response.json();

    serverClock.textContent = new Date(payload.serverTime).toLocaleString("zh-CN", {
      hour12: false,
    });

    for (const stream of payload.streams) {
      updateCard(stream);
    }
  } catch (error) {
    serverClock.textContent = "Status error";
    console.error(error);
  }
}

window.addEventListener("beforeunload", () => {
  for (const entry of players.values()) {
    entry.hls?.destroy();
  }
});

refreshStatus();
setInterval(refreshStatus, 3000);
