# RTSP Camera Viewer Demo

Open-source RTSP camera demo with two browser playback modes:

- `http://localhost:3000/` for HLS playback
- `http://localhost:3000/webrtc` for lower-latency WebRTC playback

开源 RTSP 摄像头演示项目，提供两种浏览器播放方式：

- `http://localhost:3000/`：HLS 播放页
- `http://localhost:3000/webrtc`：低延迟 WebRTC 播放页

## Overview / 概述

This project turns RTSP camera streams into a simple web demo. It keeps a
browser-friendly HLS page and a lower-latency WebRTC page backed by MediaMTX.

这个项目把 RTSP 摄像头流转换成一个简单的网页演示，保留兼容性更好的 HLS
页面，同时提供基于 MediaMTX 的低延迟 WebRTC 页面。

## Features / 功能

- HLS playback for broad browser compatibility
- WebRTC playback for lower latency
- Main stream and sub stream can be configured independently
- Bundled local MediaMTX archives for Windows x64, Linux x64, Linux arm64, and Linux armv7

- HLS 播放，兼容性更好
- WebRTC 播放，延迟更低
- 主码流和子码流可独立配置
- 仓库内置 Windows x64、Linux x64、Linux arm64、Linux armv7 的 MediaMTX 本地包

## Quick Start / 快速开始

```bash
npm install
cp .env.example .env
npm start
```

On Windows PowerShell, copy the config template with:

```powershell
Copy-Item .env.example .env
```

Windows PowerShell 下复制配置模板可使用：

```powershell
Copy-Item .env.example .env
```

Then edit `.env` and open the pages above.

然后编辑 `.env`，再打开上面的页面地址。

## Configuration / 配置

The recommended public config interface is `.env.example`.

推荐以 `.env.example` 作为公开配置入口。

Example:

```env
PORT=3000
MAIN_STREAM_NAME=Main stream
MAIN_RTSP_URL=rtsp://username:password@camera-ip:554/Streaming/Channels/101
MAIN_CODEC=libx264
SUB_STREAM_NAME=Sub stream
SUB_RTSP_URL=rtsp://username:password@camera-ip:554/Streaming/Channels/102
SUB_CODEC=libx264
MEDIAMTX_RTSP_PORT=8554
MEDIAMTX_HLS_PORT=8888
MEDIAMTX_WEBRTC_PORT=8889
MEDIAMTX_WEBRTC_UDP_PORT=8189
MEDIAMTX_API_PORT=9997
```

Supported environment variables:

- `PORT`
- `MAIN_STREAM_NAME`, `MAIN_RTSP_URL`, `MAIN_CODEC`
- `SUB_STREAM_NAME`, `SUB_RTSP_URL`, `SUB_CODEC`
- `MEDIAMTX_RTSP_PORT`
- `MEDIAMTX_HLS_PORT`
- `MEDIAMTX_WEBRTC_PORT`
- `MEDIAMTX_WEBRTC_UDP_PORT`
- `MEDIAMTX_API_PORT`
- `MEDIAMTX_LINUX_ARM_VARIANT`

If your camera already outputs browser-friendly H.264, try `MAIN_CODEC=copy`
and/or `SUB_CODEC=copy` to reduce CPU usage.

如果摄像头本身输出的是适合浏览器处理的 H.264，可以尝试设置
`MAIN_CODEC=copy` 和/或 `SUB_CODEC=copy` 来降低 CPU 占用。

## Platform Support / 平台支持

- Windows x64
- Linux x64
- Linux arm64
- Linux armv7
- Linux armv6 is supported if you add the matching MediaMTX archive and set `MEDIAMTX_LINUX_ARM_VARIANT=armv6`

- Windows x64
- Linux x64
- Linux arm64
- Linux armv7
- Linux armv6 也支持，但需要自行补充对应的 MediaMTX 包并设置 `MEDIAMTX_LINUX_ARM_VARIANT=armv6`

The project ships with local MediaMTX archives under `vendor/mediamtx/`.
Startup extracts the matching package into `runtime/mediamtx/` and does not
download from GitHub.

项目自带 `vendor/mediamtx/` 下的本地 MediaMTX 安装包。启动时只会从本地包
解压到 `runtime/mediamtx/`，不会去 GitHub 下载。

## Hikvision Quick Start / 海康快速接入

Many Hikvision cameras use:

```text
rtsp://username:password@camera-ip:554/Streaming/Channels/101
rtsp://username:password@camera-ip:554/Streaming/Channels/102
```

- `101` is commonly the main stream
- `102` is commonly the sub stream

很多海康摄像头常见路径如下：

- `101` 通常表示主码流
- `102` 通常表示子码流

## FAQ / 常见问题

### Which port should I open? / 需要开放哪些端口？

- `3000` for the web UI
- `8889` for WebRTC if browsers on other machines must connect directly

- `3000` 用于网页访问
- `8889` 用于 WebRTC；如果其他机器上的浏览器也要直接播放，需要放行这个端口

### The browser can open the page but shows no video / 页面能打开但没画面怎么办？

- Check that the RTSP URL is correct
- Confirm the camera is reachable from this machine
- Confirm TCP port `554` is open
- Review the terminal logs for FFmpeg or MediaMTX errors

- 检查 RTSP 地址是否正确
- 确认当前机器能访问摄像头
- 确认 `554` 端口可达
- 查看终端中的 FFmpeg / MediaMTX 错误日志

### Why does HLS feel slower than WebRTC? / 为什么 HLS 比 WebRTC 慢？

- HLS is designed for wider compatibility and usually buffers more
- WebRTC is designed for lower latency

- HLS 为了兼容性通常会有更多缓冲
- WebRTC 天生更偏向低延迟

## Security Notes / 安全提醒

- Do not commit real `.env` files
- Do not commit camera IP addresses, usernames, or passwords
- Rotate credentials immediately if they were ever committed or shared publicly

- 不要提交真实 `.env`
- 不要提交摄像头 IP、用户名、密码
- 如果这些信息曾经进过仓库或被公开，请立即轮换凭据

## Third-Party Notices / 第三方说明

See `THIRD_PARTY_NOTICES.md` for bundled archive and dependency notices.

第三方运行包和依赖说明见 `THIRD_PARTY_NOTICES.md`。
