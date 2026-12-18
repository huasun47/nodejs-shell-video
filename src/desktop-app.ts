import { execFileSync, spawn, spawnSync } from "child_process";
import * as fs from "fs";
import * as http from "http";
import * as os from "os";
import * as path from "path";
import { CHARSET_ORDER, CHARSETS } from "./charsets";
import {
  describeFfmpegSource,
  discoverLocalFfmpeg,
  downloadAndInstallInternalFfmpeg,
  FfmpegRuntimeState,
  generatePreviewDataUrl,
  isSupportedMediaFile,
  probeMedia
} from "./ffmpeg";
import { renderGpuPlayerHtml } from "./gpu-player-ui";
import {
  ensureConsoleHelper,
  estimateGridDimensions,
  launchAutoScaledTerminalSession
} from "./terminal-scaler";
import { MediaInfo, RenderOptions } from "./types";
import { renderDesktopHtml } from "./ui";
import { attachGpuWebSocketHandler, GpuPlayerSession } from "./ws-stream";

let activeTerminalPid = 0;
const gpuSessions = new Map<string, GpuPlayerSession>();

function findEdgeExecutable(): string | undefined {
  const edgeCandidates = [
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"
  ];
  return edgeCandidates.find((p) => fs.existsSync(p));
}

function stopActiveTerminal(): void {
  if (activeTerminalPid > 0) {
    try {
      spawnSync("taskkill.exe", ["/PID", String(activeTerminalPid), "/T", "/F"], {
        windowsHide: true,
        stdio: "ignore"
      });
    } catch {}
    activeTerminalPid = 0;
  }
  try {
    spawnSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-Command",
        "Get-CimInstance Win32_Process -Filter \"Name = 'node.exe' OR Name = 'msedge.exe'\" | Where-Object { $_.CommandLine -match 'terminal-player\\.js|nodejs-shell-video-gpu-player' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
      ],
      { windowsHide: true, stdio: "ignore" }
    );
  } catch {}
}

function launchGpuPlayerWindow(
  port: number,
  media: MediaInfo,
  options: RenderOptions,
  ffmpegPath: string,
  onDisconnected?: () => void
): { pid: number; sid: string } {
  const conctlPath = ensureConsoleHelper();
  const grid = estimateGridDimensions(media.width, media.height, 4);
  const winWidth = Math.max(420, grid.cols * 2 + 16);
  const winHeight = Math.max(260, grid.rows * 4 + 39);
  const posX = Math.max(20, Math.round((1707 - winWidth) / 2));
  const posY = Math.max(20, Math.round((1019 - winHeight) / 2));

  const sid = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  gpuSessions.set(sid, {
    id: sid,
    media,
    options,
    ffmpegPath,
    cols: grid.cols,
    rows: grid.rows,
    winWidth,
    winHeight,
    posX,
    posY,
    createdAt: Date.now(),
    onDisconnected: () => {
      gpuSessions.delete(sid);
      if (onDisconnected) onDisconnected();
    }
  });

  const url = `http://127.0.0.1:${port}/gpu-player?sid=${sid}`;
  const edgeExe = findEdgeExecutable();

  if (edgeExe) {
    const out = execFileSync(
      conctlPath,
      [
        "--open-app",
        edgeExe,
        url,
        "",
        String(winWidth),
        String(winHeight),
        String(posX),
        String(posY)
      ],
      { encoding: "utf8", windowsHide: true }
    );
    const pid = parseInt(out.trim(), 10) || 0;
    return { pid, sid };
  }

  spawn("cmd.exe", ["/c", "start", "", url], { windowsHide: true, stdio: "ignore" });
  return { pid: 0, sid };
}

function discoverBuiltInSamples(): Array<{ label: string; filePath: string; kind: "image" | "video" }> {
  const assetsRoot = path.resolve(__dirname, "..", "assets");
  if (!fs.existsSync(assetsRoot)) return [];

  const found: Array<{ label: string; filePath: string; kind: "image" | "video" }> = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (isSupportedMediaFile(full)) {
        const ext = path.extname(full).toLowerCase();
        const isVideo = [".mp4", ".mkv", ".avi", ".mov", ".webm", ".gif"].includes(ext);
        found.push({
          label: entry.name,
          filePath: full,
          kind: isVideo ? "video" : "image"
        });
      }
    }
  };
  walk(assetsRoot);
  return found;
}

function pickNativeMediaFile(): Promise<string> {
  return new Promise((resolve) => {
    const psScript = `
Add-Type -AssemblyName System.Windows.Forms
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$dlg = New-Object System.Windows.Forms.OpenFileDialog
$dlg.Title = "选择单个图片或视频文件"
$dlg.Multiselect = $false
$dlg.Filter = "图片与视频文件 (*.jpg;*.jpeg;*.png;*.webp;*.bmp;*.gif;*.mp4;*.mkv;*.avi;*.mov;*.webm)|*.jpg;*.jpeg;*.png;*.webp;*.bmp;*.gif;*.mp4;*.mkv;*.avi;*.mov;*.webm|所有文件 (*.*)|*.*"
$res = $dlg.ShowDialog($owner)
$owner.Dispose()
if ($res -eq [System.Windows.Forms.DialogResult]::OK) {
  [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
  Write-Output $dlg.FileName
}
`;
    const encoded = Buffer.from(psScript, "utf16le").toString("base64");
    const proc = spawn(
      "powershell.exe",
      ["-NoProfile", "-Sta", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded],
      { windowsHide: true }
    );
    const chunks: Buffer[] = [];
    proc.stdout.on("data", (c: Buffer) => chunks.push(c));
    proc.on("close", () => {
      resolve(Buffer.concat(chunks).toString("utf8").trim());
    });
    proc.on("error", () => resolve(""));
  });
}

function readJsonBody<T>(req: http.IncomingMessage): Promise<T> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve((raw ? JSON.parse(raw) : {}) as T);
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

export async function startDesktopApp(options?: {
  port?: number;
  openWindow?: boolean;
  simulateNoFfmpeg?: boolean;
}): Promise<{
  port: number;
  url: string;
  server: http.Server;
}> {
  ensureConsoleHelper();
  let actualPort = options?.port ?? 0;

  const ffmpegState: FfmpegRuntimeState = {
    status: "searching",
    ffmpegPath: null,
    sourceLabel: "",
    progressPercent: 0,
    downloadedBytes: 0,
    totalBytes: 0,
    message: "正在本机自动搜索 FFmpeg 程序..."
  };

  let discoveryTaskRunning = false;
  let installTaskRunning = false;

  const triggerLocalSearch = (forceRescan = false) => {
    if (discoveryTaskRunning || installTaskRunning) return;
    discoveryTaskRunning = true;
    ffmpegState.status = "searching";
    ffmpegState.ffmpegPath = null;
    ffmpegState.sourceLabel = "";
    ffmpegState.message = "正在本机磁盘与已安装软件中自动搜索 FFmpeg...";

    discoverLocalFfmpeg({
      forceRescan,
      simulateMissing: Boolean(options?.simulateNoFfmpeg)
    })
      .then((found) => {
        if (found) {
          ffmpegState.status = "ready";
          ffmpegState.ffmpegPath = found;
          ffmpegState.sourceLabel = describeFfmpegSource(found);
          ffmpegState.progressPercent = 100;
          ffmpegState.message = `FFmpeg 已就绪: ${ffmpegState.sourceLabel}`;
        } else {
          ffmpegState.status = "missing";
          ffmpegState.ffmpegPath = null;
          ffmpegState.sourceLabel = "";
          ffmpegState.progressPercent = 0;
          ffmpegState.message = "未在本机搜索到 FFmpeg，请点击右侧按钮自动下载安装到程序内部（生效前所有功能已禁用）。";
        }
      })
      .catch((err) => {
        ffmpegState.status = "missing";
        ffmpegState.ffmpegPath = null;
        ffmpegState.message = `搜索出错: ${err instanceof Error ? err.message : String(err)}`;
      })
      .finally(() => {
        discoveryTaskRunning = false;
      });
  };

  // Start automatic local search immediately on server boot
  triggerLocalSearch(false);

  const requireActiveFfmpeg = (res: http.ServerResponse): string | null => {
    if (ffmpegState.status !== "ready" || !ffmpegState.ffmpegPath) {
      sendJson(res, 403, {
        ok: false,
        error: "FFmpeg 尚未生效，所有操作已锁定。请等待本机搜索完成或下载安装 FFmpeg。"
      });
      return null;
    }
    return ffmpegState.ffmpegPath;
  };

  const server = http.createServer(async (req, res) => {
    try {
      const urlObj = new URL(req.url || "/", "http://127.0.0.1");

      if (req.method === "GET" && urlObj.pathname === "/") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(renderDesktopHtml());
        return;
      }

      if (req.method === "GET" && urlObj.pathname === "/gpu-player") {
        const sid = urlObj.searchParams.get("sid") || "";
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(renderGpuPlayerHtml(sid));
        return;
      }

      if (req.method === "GET" && urlObj.pathname === "/icon.png") {
        const iconPng = path.resolve(__dirname, "..", "resources", "app-icon.png");
        if (fs.existsSync(iconPng)) {
          res.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "no-cache" });
          fs.createReadStream(iconPng).pipe(res);
          return;
        }
      }

      if (req.method === "GET" && urlObj.pathname === "/favicon.ico") {
        const iconIco = path.resolve(__dirname, "..", "resources", "app-icon.ico");
        if (fs.existsSync(iconIco)) {
          res.writeHead(200, { "Content-Type": "image/x-icon", "Cache-Control": "no-cache" });
          fs.createReadStream(iconIco).pipe(res);
          return;
        }
      }

      if (req.method === "GET" && urlObj.pathname === "/manifest.webmanifest") {
        sendJson(res, 200, {
          name: "ASCII 终端视效客户端",
          short_name: "ASCII 视效",
          start_url: "/",
          display: "standalone",
          background_color: "#0b0e14",
          theme_color: "#0b0e14",
          icons: [
            { src: "/icon.png", sizes: "256x256", type: "image/png" },
            { src: "/favicon.ico", sizes: "64x64 48x48 32x32 16x16", type: "image/x-icon" }
          ]
        });
        return;
      }

      if (req.method === "GET" && urlObj.pathname === "/api/status") {
        sendJson(res, 200, {
          ok: true,
          ffmpeg: ffmpegState,
          presets: CHARSET_ORDER.map((id) => CHARSETS[id]),
          samples: discoverBuiltInSamples()
        });
        return;
      }

      if (req.method === "POST" && urlObj.pathname === "/api/ffmpeg/rescan") {
        if (installTaskRunning) {
          sendJson(res, 409, { ok: false, error: "正在下载安装 FFmpeg 中，请稍候" });
          return;
        }
        triggerLocalSearch(true);
        sendJson(res, 200, { ok: true, ffmpeg: ffmpegState });
        return;
      }

      if (req.method === "POST" && urlObj.pathname === "/api/ffmpeg/install") {
        if (installTaskRunning) {
          sendJson(res, 200, { ok: true, ffmpeg: ffmpegState });
          return;
        }
        installTaskRunning = true;
        ffmpegState.status = "downloading";
        ffmpegState.progressPercent = 0;
        ffmpegState.message = "正在准备下载官方 FFmpeg 组件...";

        downloadAndInstallInternalFfmpeg((patch) => {
          Object.assign(ffmpegState, patch);
        })
          .then((installedPath) => {
            ffmpegState.status = "ready";
            ffmpegState.ffmpegPath = installedPath;
            ffmpegState.sourceLabel = describeFfmpegSource(installedPath);
            ffmpegState.progressPercent = 100;
            ffmpegState.message = `已安装至程序内部并生效: ${ffmpegState.sourceLabel}`;
          })
          .catch((err) => {
            ffmpegState.status = "error";
            ffmpegState.ffmpegPath = null;
            ffmpegState.message = err instanceof Error ? err.message : String(err);
          })
          .finally(() => {
            installTaskRunning = false;
          });

        sendJson(res, 200, { ok: true, ffmpeg: ffmpegState });
        return;
      }

      if (req.method === "POST" && urlObj.pathname === "/api/pick-file") {
        if (!requireActiveFfmpeg(res)) return;
        const picked = await pickNativeMediaFile();
        sendJson(res, 200, { ok: Boolean(picked), filePath: picked });
        return;
      }

      if (req.method === "POST" && urlObj.pathname === "/api/upload") {
        if (!requireActiveFfmpeg(res)) return;
        const rawName = decodeURIComponent(String(req.headers["x-file-name"] || "input.bin"));
        const safeName = path.basename(rawName);
        if (!isSupportedMediaFile(safeName)) {
          sendJson(res, 400, { ok: false, error: `不支持的文件格式: ${safeName}` });
          return;
        }
        const uploadDir = path.join(os.tmpdir(), "nodejs-shell-video-uploads");
        fs.mkdirSync(uploadDir, { recursive: true });
        const dest = path.join(uploadDir, `${Date.now()}_${safeName}`);
        await new Promise<void>((resolve, reject) => {
          const ws = fs.createWriteStream(dest);
          req.pipe(ws);
          ws.on("finish", () => resolve());
          ws.on("error", reject);
        });
        sendJson(res, 200, { ok: true, filePath: dest });
        return;
      }

      if (req.method === "POST" && urlObj.pathname === "/api/inspect") {
        const activeFfmpeg = requireActiveFfmpeg(res);
        if (!activeFfmpeg) return;
        const body = await readJsonBody<{ filePath?: string }>(req);
        if (!body.filePath) {
          sendJson(res, 400, { ok: false, error: "未提供文件路径" });
          return;
        }
        const media = probeMedia(body.filePath, activeFfmpeg);
        const previewUrl = await generatePreviewDataUrl(media.filePath, activeFfmpeg);
        const estimatedGrid = estimateGridDimensions(media.width, media.height, 4);
        sendJson(res, 200, { ok: true, media, previewUrl, estimatedGrid });
        return;
      }

      if (req.method === "POST" && urlObj.pathname === "/api/launch") {
        const activeFfmpeg = requireActiveFfmpeg(res);
        if (!activeFfmpeg) return;
        const body = await readJsonBody<{ filePath?: string; options?: Partial<RenderOptions> }>(req);
        if (!body.filePath) {
          sendJson(res, 400, { ok: false, error: "请先选择图片或视频文件" });
          return;
        }

        const media = probeMedia(body.filePath, activeFfmpeg);
        const renderOptions: RenderOptions = {
          charsetId: body.options?.charsetId ?? "fine70",
          invert: Boolean(body.options?.invert),
          autoContrast: body.options?.autoContrast !== false,
          sharpen: typeof body.options?.sharpen === "number" ? body.options.sharpen : 0.45,
          gamma: typeof body.options?.gamma === "number" ? body.options.gamma : 0.68,
          color: Boolean(body.options?.color),
          loop: body.options?.loop !== false,
          rendererMode: body.options?.rendererMode ?? "gpu"
        };

        stopActiveTerminal();

        if (renderOptions.rendererMode === "conhost") {
          const launched = launchAutoScaledTerminalSession(media, renderOptions, activeFfmpeg);
          activeTerminalPid = launched.pid;
          sendJson(res, 200, { ok: true, pid: launched.pid, mode: "conhost" });
          return;
        }

        const launchedGpu = launchGpuPlayerWindow(actualPort, media, renderOptions, activeFfmpeg);
        activeTerminalPid = launchedGpu.pid;
        sendJson(res, 200, { ok: true, pid: launchedGpu.pid, sid: launchedGpu.sid, mode: "gpu" });
        return;
      }

      if (req.method === "POST" && urlObj.pathname === "/api/stop") {
        stopActiveTerminal();
        sendJson(res, 200, { ok: true });
        return;
      }

      if (req.method === "POST" && urlObj.pathname === "/api/heartbeat") {
        markUiAlive();
        sendJson(res, 200, { ok: true });
        return;
      }

      if (req.method === "POST" && urlObj.pathname === "/api/shutdown") {
        scheduleUiShutdown();
        sendJson(res, 200, { ok: true });
        return;
      }

      sendJson(res, 404, { ok: false, error: "Not found" });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      sendJson(res, 500, { ok: false, error: msg });
    }
  });

  attachGpuWebSocketHandler(server, (sid) => gpuSessions.get(sid));

  const listenPort = options?.port ?? 0;
  await new Promise<void>((resolve) => {
    server.listen(listenPort, "127.0.0.1", () => resolve());
  });

  const addr = server.address();
  actualPort = typeof addr === "object" && addr ? addr.port : listenPort;
  const appUrl = `http://127.0.0.1:${actualPort}`;

  let uiConnected = false;
  let lastHeartbeatAt = Date.now();
  let shutdownTimer: NodeJS.Timeout | null = null;
  let heartbeatWatchdog: NodeJS.Timeout | null = null;

  const triggerShutdown = () => {
    if (shutdownTimer) clearTimeout(shutdownTimer);
    if (heartbeatWatchdog) clearInterval(heartbeatWatchdog);
    stopActiveTerminal();
    server.close();
    process.exit(0);
  };

  const markUiAlive = () => {
    uiConnected = true;
    lastHeartbeatAt = Date.now();
    if (shutdownTimer) {
      clearTimeout(shutdownTimer);
      shutdownTimer = null;
    }
  };

  const scheduleUiShutdown = () => {
    if (options?.openWindow === false) return;
    if (shutdownTimer) clearTimeout(shutdownTimer);
    shutdownTimer = setTimeout(() => {
      triggerShutdown();
    }, 1500);
  };

  if (options?.openWindow !== false) {
    openStandaloneDesktopWindow(appUrl);
    heartbeatWatchdog = setInterval(() => {
      if (uiConnected && Date.now() - lastHeartbeatAt > 15000) {
        triggerShutdown();
      }
    }, 3000);
  }

  return { port: actualPort, url: appUrl, server };
}

export async function launchDirectGpuCliSession(
  media: MediaInfo,
  options: RenderOptions,
  ffmpegPath: string
): Promise<void> {
  const { port, server } = await startDesktopApp({ port: 0, openWindow: false });
  launchGpuPlayerWindow(port, media, options, ffmpegPath, () => {
    server.close();
    process.exit(0);
  });
}

function openStandaloneDesktopWindow(url: string): void {
  const edgeExe = findEdgeExecutable();

  if (edgeExe) {
    const child = spawn(
      edgeExe,
      [
        `--app=${url}`,
        "--window-size=980,785",
        "--no-first-run",
        "--no-default-browser-check"
      ],
      { detached: true, stdio: "ignore", windowsHide: true }
    );
    child.unref();
    return;
  }

  spawn("cmd.exe", ["/c", "start", "", url], { windowsHide: true, stdio: "ignore" });
}
