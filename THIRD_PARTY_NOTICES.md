# Third-Party Notices

This demo depends on several third-party projects. Review their licenses before
redistribution in your own environment.

## Bundled runtime archives

### MediaMTX

- Project: MediaMTX
- Upstream: https://github.com/bluenviron/mediamtx
- Version: v1.17.1
- License: MIT
- Distribution in this repository: prebuilt archives under `vendor/mediamtx/`

## Runtime-installed components

### ffmpeg-static

- Project: ffmpeg-static
- Upstream: https://github.com/eugeneware/ffmpeg-static
- Version: 5.3.0
- Package license: GPL-3.0-or-later
- Usage in this project: provides the local FFmpeg executable used for RTSP to
  HLS and RTSP to MediaMTX relay workflows

### HLS.js

- Project: HLS.js
- Upstream: https://github.com/video-dev/hls.js
- Version: 1.6.15
- License: Apache-2.0
- Usage in this project: browser-side HLS playback

### Express

- Project: Express
- Upstream: https://expressjs.com/
- Version: 5.2.1
- License: MIT
- Usage in this project: HTTP server and API routes
