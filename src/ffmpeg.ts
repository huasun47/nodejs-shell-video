import { spawn, spawnSync } from "child_process";
import * as fs from "fs";
import * as https from "https";
import * as os from "os";
import * as path from "path";
import { MediaInfo, MediaKind } from "./types";

const IMAGE_EXTENSIONS = new Set([
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".bmp",
  ".tif",
  ".tiff"
]);

const VIDEO_EXTENSIONS = new Set([
  ".mp4",
  ".mkv",
  ".avi",
  ".mov",
  ".webm",
  ".flv",
  ".wmv",
  ".m4v",
  ".mpeg",
  ".mpg",
  ".ts",
  ".gif"
]);

export type FfmpegLifecycleStatus =
  | "searching"
  | "ready"
  | "missing"
  | "downloading"
  | "extracting"
  | "error";

export interface FfmpegRuntimeState {
  status: FfmpegLifecycleStatus;
  ffmpegPath: string | null;
  sourceLabel: string;
  progressPercent: number;
  downloadedBytes: number;
  totalBytes: number;
  message: string;
}

const APP_ROOT = path.resolve(__dirname, "..");
const INTERNAL_FFMPEG_DIR = path.join(APP_ROOT, "bin");
const INTERNAL_FFMPEG_EXE = path.join(INTERNAL_FFMPEG_DIR, "ffmpeg.exe");

const DOWNLOAD_MIRRORS = [
  "https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip",
  "https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip"
];

let cachedFfmpegPath: string | null = null;

export function getInternalFfmpegPath(): string {
  return INTERNAL_FFMPEG_EXE;
}

export function verifyFfmpegExecutable(exePath: string): boolean {
  try {
    if (!exePath || !fs.existsSync(exePath)) return false;
    const stat = fs.statSync(exePath);
    if (!stat.isFile() || stat.size < 100_000) return false;
    const res = spawnSync(exePath, ["-version"], {
      encoding: "utf8",
      windowsHide: true,
      timeout: 4000
    });
    const out = `${res.stdout || ""}\n${res.stderr || ""}`;
    return res.status === 0 && /ffmpeg version/i.test(out);
  } catch {
    return false;
  }
}

export function describeFfmpegSource(exePath: string): string {
  const norm = path.resolve(exePath);
  if (norm.toLowerCase() === INTERNAL_FFMPEG_EXE.toLowerCase()) {
    return "程序内置 (./bin/ffmpeg.exe)";
  }
  const parentDir = path.basename(path.dirname(norm));
  const grandParent = path.basename(path.dirname(path.dirname(norm)));
  if (parentDir.toLowerCase() === "ffmpeg" || parentDir.toLowerCase() === "bin") {
    return `${grandParent} (${norm})`;
  }
  return `${parentDir} (${norm})`;
}

function searchFfmpegInDirShallow(rootDir: string, maxDepth: number): string | null {
  const visit = (dir: string, depth: number): string | null => {
    if (depth > maxDepth) return null;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return null;
    }

    // Check direct ffmpeg.exe in current directory first
    for (const entry of entries) {
      if (entry.isFile() && entry.name.toLowerCase() === "ffmpeg.exe") {
        const candidate = path.join(dir, entry.name);
        if (verifyFfmpegExecutable(candidate)) {
          return candidate;
        }
      }
    }

    if (depth === maxDepth) return null;

    // Prioritize likely subfolder names first
    const dirs = entries.filter((e) => e.isDirectory());
    dirs.sort((a, b) => {
      const score = (name: string) => {
        const n = name.toLowerCase();
        if (n.includes("ffmpeg")) return 0;
        if (n === "bin" || n === "tools") return 1;
        if (
          n.includes("subtitle") ||
          n.includes("handbrake") ||
          n.includes("sharex") ||
          n.includes("obs") ||
          n.includes("potplayer") ||
          n.includes("lossless") ||
          n.includes("capcut")
        ) {
          return 2;
        }
        return 5;
      };
      return score(a.name) - score(b.name);
    });

    for (const sub of dirs) {
      const subName = sub.name.toLowerCase();
      if (
        subName === "windows" ||
        subName === "node_modules" ||
        subName === "$recycle.bin" ||
        subName === "system volume information" ||
        subName.startsWith(".")
      ) {
        continue;
      }
      const found = visit(path.join(dir, sub.name), depth + 1);
      if (found) return found;
    }
    return null;
  };

  return visit(rootDir, 0);
}

function queryRegistryInstallDirectories(): Promise<string[]> {
  return new Promise((resolve) => {
    const psScript = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$roots = @(
  'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
  'HKLM:\\Software\\Wow6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
  'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'
)
$dirs = New-Object System.Collections.Generic.HashSet[string]([System.StringComparer]::OrdinalIgnoreCase)
Get-ItemProperty $roots -ErrorAction SilentlyContinue | ForEach-Object {
  foreach ($raw in @($_.InstallLocation, $_.UninstallString, $_.DisplayIcon)) {
    if ([string]::IsNullOrWhiteSpace($raw)) { continue }
    $clean = $raw.Trim().Trim('"') -replace ',\\d+$',''
    if ($clean -match '^([A-Za-z]:\\\\[^"*?<>|]+)') {
      $p = $Matches[1].Trim()
      if (Test-Path -LiteralPath $p -PathType Leaf) {
        $p = Split-Path -Parent $p
      }
      if ($p -and (Test-Path -LiteralPath $p -PathType Container)) {
        [void]$dirs.Add($p)
      }
    }
  }
}
$dirs | ForEach-Object { Write-Output $_ }
`;
    const encoded = Buffer.from(psScript, "utf16le").toString("base64");
    const proc = spawn(
      "powershell.exe",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded],
      { windowsHide: true }
    );
    const chunks: Buffer[] = [];
    proc.stdout.on("data", (c: Buffer) => chunks.push(c));
    proc.on("close", () => {
      const lines = Buffer.concat(chunks)
        .toString("utf8")
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      resolve(lines);
    });
    proc.on("error", () => resolve([]));
  });
}

export async function discoverLocalFfmpeg(options?: {
  forceRescan?: boolean;
  simulateMissing?: boolean;
}): Promise<string | null> {
  if (options?.simulateMissing) {
    cachedFfmpegPath = null;
    return null;
  }

  if (!options?.forceRescan && cachedFfmpegPath && verifyFfmpegExecutable(cachedFfmpegPath)) {
    return cachedFfmpegPath;
  }

  // 1. App-internal ./bin/ffmpeg.exe
  if (verifyFfmpegExecutable(INTERNAL_FFMPEG_EXE)) {
    cachedFfmpegPath = INTERNAL_FFMPEG_EXE;
    return INTERNAL_FFMPEG_EXE;
  }

  // 2. Explicit FFMPEG_PATH env variable
  if (process.env.FFMPEG_PATH && verifyFfmpegExecutable(process.env.FFMPEG_PATH)) {
    cachedFfmpegPath = path.resolve(process.env.FFMPEG_PATH);
    return cachedFfmpegPath;
  }

  // 3. System PATH (where.exe ffmpeg)
  const whereRes = spawnSync("where.exe", ["ffmpeg"], { encoding: "utf8", windowsHide: true });
  if (whereRes.status === 0 && whereRes.stdout) {
    for (const rawLine of whereRes.stdout.split(/\r?\n/)) {
      const candidate = rawLine.trim();
      if (candidate && verifyFfmpegExecutable(candidate)) {
        cachedFfmpegPath = candidate;
        return candidate;
      }
    }
  }

  // 4. Common package manager locations (Scoop / WinGet / Chocolatey)
  const userProfile = process.env.USERPROFILE || os.homedir();
  const localAppData = process.env.LOCALAPPDATA || path.join(userProfile, "AppData", "Local");
  const appData = process.env.APPDATA || path.join(userProfile, "AppData", "Roaming");

  const pkgCandidates = [
    path.join(userProfile, "scoop", "apps", "ffmpeg", "current", "bin", "ffmpeg.exe"),
    path.join(userProfile, "scoop", "shims", "ffmpeg.exe"),
    path.join(localAppData, "Microsoft", "WinGet", "Links", "ffmpeg.exe"),
    "C:\\ProgramData\\chocolatey\\bin\\ffmpeg.exe"
  ];
  for (const c of pkgCandidates) {
    if (verifyFfmpegExecutable(c)) {
      cachedFfmpegPath = c;
      return c;
    }
  }

  const wingetPkgs = path.join(localAppData, "Microsoft", "WinGet", "Packages");
  if (fs.existsSync(wingetPkgs)) {
    const foundWinget = searchFfmpegInDirShallow(wingetPkgs, 3);
    if (foundWinget) {
      cachedFfmpegPath = foundWinget;
      return foundWinget;
    }
  }

  // 5. Installed desktop applications via Windows Registry Uninstall locations
  const regDirs = await queryRegistryInstallDirectories();
  const directSubPaths = [
    "ffmpeg.exe",
    path.join("ffmpeg", "ffmpeg.exe"),
    path.join("bin", "ffmpeg.exe"),
    path.join("tools", "ffmpeg.exe"),
    path.join("resources", "ffmpeg.exe"),
    path.join("resources", "bin", "ffmpeg.exe")
  ];

  for (const installDir of regDirs) {
    for (const rel of directSubPaths) {
      const candidate = path.join(installDir, rel);
      if (verifyFfmpegExecutable(candidate)) {
        cachedFfmpegPath = candidate;
        return candidate;
      }
    }
  }

  // 6. Common software directories across all local drives (C: .. Z:)
  const commonRoots: string[] = [
    path.join(appData, "Subtitle Edit"),
    path.join(localAppData, "Subtitle Edit"),
    path.join(localAppData, "Programs")
  ];

  for (let code = 67; code <= 90; code++) {
    const drive = `${String.fromCharCode(code)}:\\`;
    if (!fs.existsSync(drive)) continue;
    commonRoots.push(
      path.join(drive, "Program Files"),
      path.join(drive, "Program Files (x86)"),
      path.join(drive, "Programs"),
      path.join(drive, "User", "Programs"),
      path.join(drive, "Software"),
      path.join(drive, "Tools"),
      path.join(drive, "ffmpeg")
    );
  }

  const visited = new Set<string>();
  for (const root of commonRoots) {
    const key = root.toLowerCase();
    if (visited.has(key) || !fs.existsSync(root)) continue;
    visited.add(key);
    const found = searchFfmpegInDirShallow(root, 2);
    if (found) {
      cachedFfmpegPath = found;
      return found;
    }
  }

  cachedFfmpegPath = null;
  return null;
}

export function findFfmpegPath(): string {
  if (cachedFfmpegPath && verifyFfmpegExecutable(cachedFfmpegPath)) {
    return cachedFfmpegPath;
  }
  if (verifyFfmpegExecutable(INTERNAL_FFMPEG_EXE)) {
    cachedFfmpegPath = INTERNAL_FFMPEG_EXE;
    return INTERNAL_FFMPEG_EXE;
  }
  throw new Error("FFmpeg 尚未就绪，请等待本机搜索完成或在客户端内点击下载安装。");
}

function downloadFileWithRedirects(
  url: string,
  destZip: string,
  onProgress: (downloaded: number, total: number) => void,
  maxRedirects = 8
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (maxRedirects < 0) {
      reject(new Error("下载重定向次数过多"));
      return;
    }

    const req = https.get(
      url,
      {
        headers: { "User-Agent": "nodejs-shell-video/2.0" },
        timeout: 20000
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
          const nextUrl = new URL(res.headers.location, url).toString();
          res.resume();
          downloadFileWithRedirects(nextUrl, destZip, onProgress, maxRedirects - 1).then(
            resolve,
            reject
          );
          return;
        }

        if (status !== 200) {
          res.resume();
          reject(new Error(`HTTP ${status}`));
          return;
        }

        const total = parseInt(String(res.headers["content-length"] || "0"), 10) || 0;
        let downloaded = 0;
        const fileStream = fs.createWriteStream(destZip);

        res.on("data", (chunk: Buffer) => {
          downloaded += chunk.length;
          onProgress(downloaded, total);
        });

        res.pipe(fileStream);
        fileStream.on("finish", () => {
          fileStream.close();
          resolve();
        });
        fileStream.on("error", (err) => {
          fs.unlink(destZip, () => {});
          reject(err);
        });
      }
    );

    req.on("timeout", () => {
      req.destroy(new Error("连接下载服务器超时"));
    });
    req.on("error", reject);
  });
}

function extractFfmpegExeFromZip(zipPath: string, targetExePath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(path.dirname(targetExePath), { recursive: true });
    const psScript = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::OpenRead('${zipPath.replace(/'/g, "''")}')
try {
  $entry = $zip.Entries | Where-Object { $_.FullName -match '(^|/|\\\\)ffmpeg\\.exe$' } | Select-Object -First 1
  if (-not $entry) {
    throw '压缩包中未找到 ffmpeg.exe'
  }
  [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, '${targetExePath.replace(/'/g, "''")}', $true)
} finally {
  $zip.Dispose()
}
`;
    const encoded = Buffer.from(psScript, "utf16le").toString("base64");
    const proc = spawn(
      "powershell.exe",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded],
      { windowsHide: true }
    );
    const errChunks: Buffer[] = [];
    proc.stderr.on("data", (c: Buffer) => errChunks.push(c));
    proc.on("close", (code) => {
      if (code === 0 && fs.existsSync(targetExePath)) {
        resolve();
      } else {
        reject(new Error(Buffer.concat(errChunks).toString("utf8").trim() || "解压 ffmpeg.exe 失败"));
      }
    });
    proc.on("error", reject);
  });
}

export async function downloadAndInstallInternalFfmpeg(
  onUpdate: (patch: Partial<FfmpegRuntimeState>) => void
): Promise<string> {
  const tmpZip = path.join(os.tmpdir(), `ffmpeg_internal_${Date.now()}.zip`);
  let lastErr: Error | null = null;

  try {
    for (const mirrorUrl of DOWNLOAD_MIRRORS) {
      try {
        onUpdate({
          status: "downloading",
          progressPercent: 0,
          downloadedBytes: 0,
          totalBytes: 0,
          message: `正在连接下载源: ${new URL(mirrorUrl).hostname} ...`
        });

        await downloadFileWithRedirects(mirrorUrl, tmpZip, (downloaded, total) => {
          const pct = total > 0 ? Math.min(99, Math.round((downloaded / total) * 100)) : 0;
          const mbDone = (downloaded / (1024 * 1024)).toFixed(1);
          const mbTotal = total > 0 ? `${(total / (1024 * 1024)).toFixed(1)} MB` : "未知大小";
          onUpdate({
            status: "downloading",
            progressPercent: pct,
            downloadedBytes: downloaded,
            totalBytes: total,
            message: `正在下载 FFmpeg 组件: ${mbDone} MB / ${mbTotal}`
          });
        });

        lastErr = null;
        break;
      } catch (err) {
        lastErr = err instanceof Error ? err : new Error(String(err));
      }
    }

    if (lastErr) {
      throw new Error(`下载 FFmpeg 失败: ${lastErr.message}`);
    }

    onUpdate({
      status: "extracting",
      progressPercent: 99,
      message: "正在将 ffmpeg.exe 解压安装至程序内部 ./bin 目录..."
    });

    await extractFfmpegExeFromZip(tmpZip, INTERNAL_FFMPEG_EXE);

    if (!verifyFfmpegExecutable(INTERNAL_FFMPEG_EXE)) {
      throw new Error("安装后的 ffmpeg.exe 校验未通过");
    }

    cachedFfmpegPath = INTERNAL_FFMPEG_EXE;
    return INTERNAL_FFMPEG_EXE;
  } finally {
    if (fs.existsSync(tmpZip)) {
      try {
        fs.unlinkSync(tmpZip);
      } catch {}
    }
  }
}

export function isSupportedMediaFile(filePath: string): boolean {
  const ext = path.extname(filePath).toLowerCase();
  return IMAGE_EXTENSIONS.has(ext) || VIDEO_EXTENSIONS.has(ext);
}

function inferMediaKind(filePath: string, durationSec: number): MediaKind {
  const ext = path.extname(filePath).toLowerCase();
  if (IMAGE_EXTENSIONS.has(ext)) {
    return "image";
  }
  if (ext === ".gif") {
    return durationSec > 0.12 ? "video" : "image";
  }
  return "video";
}

export function probeMedia(filePath: string, ffmpegPath = findFfmpegPath()): MediaInfo {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`文件不存在: ${resolved}`);
  }

  const res = spawnSync(ffmpegPath, ["-hide_banner", "-i", resolved], {
    encoding: "utf8",
    windowsHide: true
  });

  const output = `${res.stdout || ""}\n${res.stderr || ""}`;

  let width = 0;
  let height = 0;
  const videoLines = output.split(/\r?\n/).filter((line) => line.includes("Video:"));
  for (const line of videoLines) {
    const dimMatch = line.match(/,\s*(\d{2,5})x(\d{2,5})(?:[\s,\[\/]|$)/);
    if (dimMatch) {
      width = parseInt(dimMatch[1], 10);
      height = parseInt(dimMatch[2], 10);
      break;
    }
  }

  if (!width || !height) {
    throw new Error(`无法从媒体文件解析画面分辨率: ${path.basename(resolved)}`);
  }

  let durationSec = 0;
  const durMatch = output.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (durMatch) {
    const hours = parseInt(durMatch[1], 10);
    const mins = parseInt(durMatch[2], 10);
    const secs = parseFloat(durMatch[3]);
    durationSec = hours * 3600 + mins * 60 + secs;
  }

  let fps = 20;
  const fpsMatch = output.match(/(\d+(?:\.\d+)?)\s*fps/);
  if (fpsMatch) {
    fps = parseFloat(fpsMatch[1]);
  }

  const kind = inferMediaKind(resolved, durationSec);
  if (kind === "image") {
    durationSec = 0;
    fps = 0;
  } else {
    fps = Math.min(30, Math.max(8, fps || 20));
  }

  return {
    filePath: resolved,
    fileName: path.basename(resolved),
    kind,
    width,
    height,
    durationSec,
    fps,
    aspectRatio: width / height
  };
}

export function decodeSingleImageRgb(
  filePath: string,
  cols: number,
  rows: number,
  ffmpegPath = findFfmpegPath()
): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const args = [
      "-v",
      "error",
      "-i",
      filePath,
      "-frames:v",
      "1",
      "-vf",
      `scale=${cols}:${rows}:flags=lanczos`,
      "-f",
      "rawvideo",
      "-pix_fmt",
      "rgb24",
      "pipe:1"
    ];

    const proc = spawn(ffmpegPath, args, { windowsHide: true });
    const chunks: Buffer[] = [];
    const errChunks: Buffer[] = [];

    proc.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
    proc.stderr.on("data", (chunk: Buffer) => errChunks.push(chunk));
    proc.on("error", reject);
    proc.on("close", (code) => {
      const full = Buffer.concat(chunks);
      const expected = cols * rows * 3;
      if (code !== 0 && full.length < expected) {
        const msg = Buffer.concat(errChunks).toString("utf8").trim();
        reject(new Error(`FFmpeg 解码图片失败 (code=${code}): ${msg}`));
        return;
      }
      resolve(new Uint8Array(full.buffer, full.byteOffset, Math.min(full.length, expected)));
    });
  });
}

export function generatePreviewDataUrl(
  filePath: string,
  ffmpegPath = findFfmpegPath()
): Promise<string> {
  return new Promise((resolve, reject) => {
    const args = [
      "-v",
      "error",
      "-i",
      filePath,
      "-frames:v",
      "1",
      "-vf",
      "scale='min(420,iw)':-2",
      "-f",
      "image2pipe",
      "-vcodec",
      "mjpeg",
      "-q:v",
      "4",
      "pipe:1"
    ];

    const proc = spawn(ffmpegPath, args, { windowsHide: true });
    const chunks: Buffer[] = [];
    proc.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
    proc.on("error", reject);
    proc.on("close", () => {
      const buf = Buffer.concat(chunks);
      if (buf.length === 0) {
        resolve("");
        return;
      }
      resolve(`data:image/jpeg;base64,${buf.toString("base64")}`);
    });
  });
}

export function streamVideoRgbFrames(
  filePath: string,
  cols: number,
  rows: number,
  fps: number,
  onFrame: (rgb: Uint8Array, frameIndex: number) => void,
  ffmpegPath = findFfmpegPath()
): { stop: () => void; pause: () => void; resume: () => void; done: Promise<number> } {
  const frameBytes = cols * rows * 3;
  const args = [
    "-v",
    "error",
    "-i",
    filePath,
    "-vf",
    `fps=${fps},scale=${cols}:${rows}:flags=lanczos`,
    "-f",
    "rawvideo",
    "-pix_fmt",
    "rgb24",
    "pipe:1"
  ];

  const proc = spawn(ffmpegPath, args, { windowsHide: true });
  let carry: Buffer = Buffer.alloc(0);
  let frameIndex = 0;

  const done = new Promise<number>((resolve, reject) => {
    const errChunks: Buffer[] = [];

    proc.stdout.on("data", (chunk: Buffer) => {
      carry = carry.length === 0 ? chunk : Buffer.concat([carry, chunk]);
      let offset = 0;
      while (carry.length - offset >= frameBytes) {
        const slice = carry.subarray(offset, offset + frameBytes);
        const frameCopy = new Uint8Array(slice);
        onFrame(frameCopy, frameIndex++);
        offset += frameBytes;
      }
      if (offset > 0) {
        carry = Buffer.from(carry.subarray(offset));
      }
    });

    proc.stderr.on("data", (chunk: Buffer) => errChunks.push(chunk));
    proc.on("error", reject);
    proc.on("close", (code) => {
      if (code !== 0 && frameIndex === 0) {
        reject(new Error(Buffer.concat(errChunks).toString("utf8").trim() || `FFmpeg exited ${code}`));
        return;
      }
      resolve(frameIndex);
    });
  });

  return {
    stop: () => {
      if (!proc.killed) {
        proc.kill();
      }
    },
    pause: () => {
      proc.stdout.pause();
    },
    resume: () => {
      proc.stdout.resume();
    },
    done
  };
}
