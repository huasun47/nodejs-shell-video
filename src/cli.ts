import { CHARSET_ORDER } from "./charsets";
import { launchDirectGpuCliSession } from "./desktop-app";
import { discoverLocalFfmpeg, probeMedia } from "./ffmpeg";
import { launchAutoScaledTerminalSession } from "./terminal-scaler";
import { CharsetId, RenderOptions } from "./types";

function printHelp(): void {
  console.log(`用法:
  npm run play -- <图片或视频路径> [--charset fine70|contrast16|blocks|legacy] [--color] [--invert] [--no-loop] [--conhost]
`);
}

const args = process.argv.slice(2);
if (args.length === 0 || args.includes("--help") || args.includes("-h")) {
  printHelp();
  process.exit(0);
}

const filePath = args.find((a) => !a.startsWith("--"));
if (!filePath) {
  printHelp();
  process.exit(1);
}

const charsetIdx = args.indexOf("--charset");
const rawCharset = (charsetIdx >= 0 ? args[charsetIdx + 1] : "fine70") as CharsetId;
const charsetId: CharsetId = CHARSET_ORDER.includes(rawCharset) ? rawCharset : "fine70";
const useConhost = args.includes("--conhost");

const options: RenderOptions = {
  charsetId,
  invert: args.includes("--invert"),
  autoContrast: !args.includes("--no-contrast"),
  sharpen: 0.45,
  gamma: 0.68,
  color: args.includes("--color"),
  loop: !args.includes("--no-loop"),
  rendererMode: useConhost ? "conhost" : "gpu"
};

(async () => {
  console.log("正在自动搜索本机 FFmpeg...");
  const ffmpegPath = await discoverLocalFfmpeg();
  if (!ffmpegPath) {
    console.error(
      "未在本机搜索到可用的 FFmpeg。请先运行 npm start（或打开 AsciiVideoClient.exe）点击下载安装到程序内部 ./bin 目录。"
    );
    process.exit(1);
  }

  const media = probeMedia(filePath, ffmpegPath);

  if (useConhost) {
    const { pid } = launchAutoScaledTerminalSession(media, options, ffmpegPath);
    console.log(
      `已在传统 conhost 终端启动渲染: ${media.fileName} (${media.width}x${media.height}) [PID=${pid}]`
    );
  } else {
    await launchDirectGpuCliSession(media, options, ffmpegPath);
    console.log(
      `已在 WebGL2 GPU 硬件加速终端启动渲染: ${media.fileName} (${media.width}x${media.height}, ${media.kind})`
    );
  }
})();
