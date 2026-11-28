import { startDesktopApp } from "./desktop-app";

const args = process.argv.slice(2);
const noOpen = args.includes("--no-open");
const simulateNoFfmpeg = args.includes("--simulate-no-ffmpeg");
const portEq = args.find((a) => a.startsWith("--port="));
const portIdx = args.indexOf("--port");
const port = portEq
  ? parseInt(portEq.split("=")[1], 10)
  : portIdx >= 0 && args[portIdx + 1]
    ? parseInt(args[portIdx + 1], 10)
    : 0;

startDesktopApp({ port, openWindow: !noOpen, simulateNoFfmpeg })
  .then(({ url }) => {
    console.log(`ASCII 终端视效客户端已启动: ${url}`);
  })
  .catch((err) => {
    console.error("启动客户端失败:", err instanceof Error ? err.message : err);
    process.exit(1);
  });
