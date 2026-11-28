import * as fs from "fs";
import { performance } from "perf_hooks";
import { AsciiRenderer } from "./ascii-renderer";
import { CHARSET_ORDER, getCharsetPreset } from "./charsets";
import { decodeSingleImageRgb, streamVideoRgbFrames } from "./ffmpeg";
import { applyAutoConsoleScale } from "./terminal-scaler";
import { PlayerSessionConfig } from "./types";

const sessionFile = process.argv[2];
if (!sessionFile || !fs.existsSync(sessionFile)) {
  process.stderr.write("缺少有效的播放会话配置文件。\n");
  process.exit(1);
}

const session = JSON.parse(fs.readFileSync(sessionFile, "utf8")) as PlayerSessionConfig;
try {
  fs.unlinkSync(sessionFile);
} catch {}

const { media, options, ffmpegPath, conctlPath } = session;
const preferredFontY = options.fontHeight ?? 4;

// 1. Auto-scale native terminal font & window dimensions to exact aspect ratio
const layout = applyAutoConsoleScale(conctlPath, media.width, media.height, preferredFontY);
const { cols, rows } = layout;

// Initialize pure-black background, bright crisp foreground, and hide cursor
process.stdout.write("\x1b[48;2;0;0;0m\x1b[38;2;242;242;242m\x1b[2J\x1b[H\x1b[?25l");

const renderer = new AsciiRenderer();
let paused = false;
let shuttingDown = false;
let currentStreamStop: (() => void) | null = null;
let replayRequested = false;
let cachedStaticRgb: Uint8Array | null = null;
let lastVideoRgb: Uint8Array | null = null;

function updateWindowTitle(extraStatus = ""): void {
  const preset = getCharsetPreset(options.charsetId);
  const modeTag = options.color ? "真彩" : options.invert ? "白底反相" : "高反差灰度";
  const suffix = extraStatus ? ` | ${extraStatus}` : "";
  const title = `ASCII 终端客户端 — ${media.fileName} [${cols}×${rows} 字符 | 字号 ${layout.fontX}×${layout.fontY}px | ${preset.name} | ${modeTag}]${suffix}  (快捷键: C切换字符集 / A真彩 / I反相 / Space暂停 / R重播 / Q退出)`;
  process.stdout.write(`\x1b]0;${title}\x07`);
}

function drawRgbFrame(rgb: Uint8Array): void {
  if (!options.color) {
    if (options.invert) {
      process.stdout.write("\x1b[48;2;245;245;245m\x1b[38;2;12;12;12m");
    } else {
      process.stdout.write("\x1b[48;2;0;0;0m\x1b[38;2;242;242;242m");
    }
  } else {
    process.stdout.write("\x1b[48;2;0;0;0m");
  }
  const frameStr = renderer.renderFrame(rgb, cols, rows, options);
  process.stdout.write("\x1b[H" + frameStr);
}

function cleanExit(): void {
  if (shuttingDown) return;
  shuttingDown = true;
  if (currentStreamStop) {
    currentStreamStop();
  }
  process.stdout.write("\x1b[0m\x1b[?25h");
  process.exit(0);
}

process.on("SIGINT", cleanExit);
process.on("SIGTERM", cleanExit);
process.on("SIGHUP", cleanExit);

if (process.stdin.isTTY) {
  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdin.on("data", (buf: Buffer) => {
    const code = buf[0];
    const ch = buf.toString("utf8").toLowerCase();

    if (code === 3 || code === 27 || ch === "q") {
      cleanExit();
      return;
    }

    if (ch === " ") {
      paused = !paused;
      updateWindowTitle(paused ? "已暂停" : "播放中");
      return;
    }

    if (ch === "c") {
      const idx = CHARSET_ORDER.indexOf(options.charsetId);
      options.charsetId = CHARSET_ORDER[(idx + 1) % CHARSET_ORDER.length];
      updateWindowTitle(paused ? "已暂停" : undefined);
      const activeRgb = cachedStaticRgb ?? lastVideoRgb;
      if (activeRgb) {
        drawRgbFrame(activeRgb);
      }
      return;
    }

    if (ch === "i") {
      options.invert = !options.invert;
      updateWindowTitle(paused ? "已暂停" : undefined);
      const activeRgb = cachedStaticRgb ?? lastVideoRgb;
      if (activeRgb) {
        drawRgbFrame(activeRgb);
      }
      return;
    }

    if (ch === "a") {
      options.color = !options.color;
      updateWindowTitle(paused ? "已暂停" : undefined);
      const activeRgb = cachedStaticRgb ?? lastVideoRgb;
      if (activeRgb) {
        drawRgbFrame(activeRgb);
      }
      return;
    }

    if (ch === "r" && media.kind === "video") {
      paused = false;
      replayRequested = true;
      if (currentStreamStop) {
        currentStreamStop();
      }
    }
  });
}

async function runImageMode(): Promise<void> {
  updateWindowTitle("解码渲染中...");
  cachedStaticRgb = await decodeSingleImageRgb(media.filePath, cols, rows, ffmpegPath);
  drawRgbFrame(cachedStaticRgb);
  updateWindowTitle("静态高分成品");
  // Keep terminal alive until user closes window or presses Q/Esc
  setInterval(() => {}, 60_000);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function playSingleVideoPass(fps: number): Promise<void> {
  const queue: Uint8Array[] = [];
  let streamEnded = false;
  let streamPaused = false;
  replayRequested = false;

  const stream = streamVideoRgbFrames(
    media.filePath,
    cols,
    rows,
    fps,
    (rgb) => {
      queue.push(rgb);
      if (queue.length >= 48 && !streamPaused) {
        streamPaused = true;
        stream.pause();
      }
    },
    ffmpegPath
  );

  currentStreamStop = stream.stop;
  stream.done
    .then(() => {
      streamEnded = true;
    })
    .catch(() => {
      streamEnded = true;
    });

  // Pre-buffer up to a few frames for instant jitter-free start
  const waitStart = performance.now();
  while (queue.length < 4 && !streamEnded && performance.now() - waitStart < 1200) {
    await sleep(10);
  }

  const frameIntervalMs = 1000 / fps;
  let timelineOrigin = performance.now();
  let renderedIndex = 0;

  while (!shuttingDown && !replayRequested) {
    if (paused) {
      await sleep(30);
      timelineOrigin = performance.now() - renderedIndex * frameIntervalMs;
      continue;
    }

    const rgb = queue.shift();
    if (!rgb) {
      if (streamEnded) {
        break;
      }
      await sleep(6);
      continue;
    }

    if (streamPaused && queue.length <= 20) {
      streamPaused = false;
      stream.resume();
    }

    const targetTime = timelineOrigin + renderedIndex * frameIntervalMs;
    const now = performance.now();

    // If behind by more than 1.5 frames and more frames are queued, skip drawing to keep real-time sync
    if (now - targetTime > frameIntervalMs * 1.5 && queue.length > 1) {
      renderedIndex++;
      continue;
    }

    if (targetTime > now + 1) {
      await sleep(targetTime - now);
    }

    lastVideoRgb = rgb;
    drawRgbFrame(rgb);
    renderedIndex++;

    if (renderedIndex % Math.max(1, Math.round(fps)) === 0) {
      const curSec = (renderedIndex / fps).toFixed(1);
      const totalSec = media.durationSec > 0 ? media.durationSec.toFixed(1) : "?";
      updateWindowTitle(`播放 ${curSec}s / ${totalSec}s @ ${fps}fps`);
    }
  }

  currentStreamStop = null;
}

async function runVideoMode(): Promise<void> {
  const fps = Math.min(
    30,
    Math.max(8, Math.round(options.targetFps || Math.min(24, media.fps || 20)))
  );
  updateWindowTitle(`缓冲启动 @ ${fps}fps...`);

  while (!shuttingDown) {
    await playSingleVideoPass(fps);
    if (shuttingDown) break;
    if (replayRequested || options.loop) {
      replayRequested = false;
      continue;
    }
    updateWindowTitle("播放完毕（按 R 重播 / C 切换字符集 / Q 退出）");
    while (!replayRequested && !shuttingDown) {
      await sleep(80);
    }
  }
}

(async () => {
  try {
    if (media.kind === "image") {
      await runImageMode();
    } else {
      await runVideoMode();
    }
  } catch (err) {
    const msg = err instanceof Error ? `${err.message}\n${err.stack}` : String(err);
    try {
      fs.writeFileSync(
        `${process.env.TEMP || "."}\\ascii_player_last_error.log`,
        msg,
        "utf8"
      );
    } catch {}
    process.stdout.write(`\x1b[0m\x1b[?25h\r\n渲染出错: ${msg}\r\n`);
    setTimeout(() => process.exit(1), 5000);
  }
})();
