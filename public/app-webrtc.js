const grid = document.getElementById("streamGrid");
const template = document.getElementById("webrtcCardTemplate");
const serverClock = document.getElementById("serverClock");
const mediaServerState = document.getElementById("mediaServerState");
const mediaServerPort = document.getElementById("mediaServerPort");
const mediaServerMessage = document.getElementById("mediaServerMessage");

const cards = new Map();

function buildStreamPageUrl(stream, port) {
  const query = new URLSearchParams({
    controls: "true",
    autoplay: "true",
    muted: "true",
    playsinline: "true",
  });

  return `${window.location.protocol}//${window.location.hostname}:${port}/${stream.path}?${query.toString()}`;
}

function ensureCard(stream, port) {
  const existing = cards.get(stream.id);

  if (existing) {
    return existing;
  }

  const node = template.content.cloneNode(true);
  const card = node.querySelector(".card");
  const label = node.querySelector(".card-label");
  const title = node.querySelector(".card-title");
  const badge = node.querySelector("[data-state]");
  const readers = node.querySelector("[data-readers]");
  const error = node.querySelector("[data-error]");
  const iframe = node.querySelector("iframe");
  const openLink = node.querySelector("[data-open]");

  label.textContent = stream.id === "main" ? "Primary stream" : "Secondary stream";
  title.textContent = stream.name;

  const streamUrl = buildStreamPageUrl(stream, port);
  iframe.src = streamUrl;
  openLink.href = streamUrl;

  grid.appendChild(node);

  const entry = {
    card,
    badge,
    readers,
    error,
    iframe,
    openLink,
    streamUrl,
  };

  cards.set(stream.id, entry);
  return entry;
}

function updateCard(stream, port) {
  const entry = ensureCard(stream, port);
  const nextUrl = buildStreamPageUrl(stream, port);

  if (entry.streamUrl !== nextUrl) {
    entry.streamUrl = nextUrl;
    entry.iframe.src = nextUrl;
    entry.openLink.href = nextUrl;
  }

  entry.readers.textContent = String(stream.readers || 0);
  entry.error.textContent =
    stream.state === "running"
      ? ""
      : stream.state === "standby"
        ? "Stream starts on demand. Opening the frame triggers ffmpeg + MediaMTX."
        : "Media server is not ready yet.";

  entry.badge.textContent = stream.state.toUpperCase();
  entry.badge.dataset.tone =
    stream.state === "running"
      ? "ok"
      : stream.state === "error"
        ? "error"
        : "waiting";
}

function updateMediaServer(server) {
  mediaServerState.textContent = server.state.toUpperCase();
  mediaServerPort.textContent = String(server.ports?.webrtc || 8889);
  mediaServerMessage.textContent = server.lastError || server.lastLog || "Ready";
}

async function refresh() {
  try {
    const response = await fetch("/api/webrtc/streams", { cache: "no-store" });
    const payload = await response.json();

    serverClock.textContent = new Date(payload.serverTime).toLocaleString("zh-CN", {
      hour12: false,
    });

    updateMediaServer(payload.mediaServer);

    for (const stream of payload.streams) {
      updateCard(stream, payload.mediaServer.ports?.webrtc || 8889);
    }
  } catch (error) {
    serverClock.textContent = "Status error";
    mediaServerMessage.textContent = error.message;
    console.error(error);
  }
}

refresh();
setInterval(refresh, 3000);
