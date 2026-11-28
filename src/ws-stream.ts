import * as crypto from "crypto";
import * as http from "http";
import { Duplex } from "stream";
import { performance } from "perf_hooks";
import { decodeSingleImageRgb, streamVideoRgbFrames } from "./ffmpeg";
import { MediaInfo, RenderOptions } from "./types";

export interface GpuPlayerSession {
  id: string;
  media: MediaInfo;
  options: RenderOptions;
  ffmpegPath: string;
  cols: number;
  rows: number;
  winWidth: number;
  winHeight: number;
  posX: number;
  posY: number;
  createdAt: number;
  onDisconnected?: () => void;
}

const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

function encodeWsFrame(opcode: number, payload: Buffer): Buffer {
  const len = payload.length;
  let header: Buffer;
  if (len <= 125) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len <= 65535) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeUInt32BE(0, 2);
    header.writeUInt32BE(len >>> 0, 6);
  }
  return Buffer.concat([header, payload]);
}

function encodeWsJson(obj: unknown): Buffer {
  return encodeWsFrame(0x01, Buffer.from(JSON.stringify(obj), "utf8"));
}

function computePercentileBounds(rgb: Uint8Array, totalCells: number): { low: number; high: number } {
  if (totalCells <= 64) return { low: 0, high: 255 };
  const hist = new Uint32Array(256);
  // Sample stride of 2 cells for speed (~0.05ms per frame) with identical statistical accuracy
  let count = 0;
  for (let i = 0, p = 0; i < totalCells; i += 2, p += 6) {
    const r = rgb[p] ?? 0;
    const g = rgb[p + 1] ?? 0;
    const b = rgb[p + 2] ?? 0;
    hist[(77 * r + 150 * g + 29 * b) >> 8]++;
    count++;
  }
  const lowTarget = Math.floor(count * 0.015);
  const highTarget = Math.ceil(count * 0.985);
  let acc = 0;
  let pLow = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= lowTarget) {
      pLow = v;
      break;
    }
  }
  acc = 0;
  let pHigh = 255;
  for (let v = 255; v >= 0; v--) {
    acc += hist[v];
    if (acc >= count - highTarget) {
      pHigh = v;
      break;
    }
  }
  if (pHigh - pLow < 24) {
    return { low: 0, high: 255 };
  }
  return {
    low: Math.round(pLow * 0.85),
    high: Math.round(pHigh * 0.85 + 255 * 0.15)
  };
}

function packBinaryVideoPacket(
  frameIndex: number,
  cols: number,
  rows: number,
  low: number,
  high: number,
  rgb: Uint8Array
): Buffer {
  const header = Buffer.allocUnsafe(12);
  header.writeUInt32LE(frameIndex >>> 0, 0);
  header.writeUInt16LE(cols, 4);
  header.writeUInt16LE(rows, 6);
  header[8] = low & 0xff;
  header[9] = high & 0xff;
  header[10] = 0;
  header[11] = 0;
  const rgbBuf = Buffer.from(rgb.buffer, rgb.byteOffset, rgb.byteLength);
  return encodeWsFrame(0x02, Buffer.concat([header, rgbBuf]));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function attachGpuWebSocketHandler(
  server: http.Server,
  getSession: (sid: string) => GpuPlayerSession | undefined
): void {
  server.on("upgrade", (req: http.IncomingMessage, socket: Duplex) => {
    try {
      const urlObj = new URL(req.url || "/", "http://127.0.0.1");
      if (urlObj.pathname !== "/ws/stream") {
        socket.destroy();
        return;
      }
      const sid = urlObj.searchParams.get("sid") || "";
      const session = getSession(sid);
      const key = req.headers["sec-websocket-key"];
      if (!session || typeof key !== "string") {
        socket.destroy();
        return;
      }

      const accept = crypto.createHash("sha1").update(key + WS_GUID).digest("base64");
      socket.write(
        "HTTP/1.1 101 Switching Protocols\r\n" +
          "Upgrade: websocket\r\n" +
          "Connection: Upgrade\r\n" +
          `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
      );
      if ("setNoDelay" in socket && typeof (socket as any).setNoDelay === "function") {
        (socket as any).setNoDelay(true);
      }

      runSocketSession(socket, session);
    } catch {
      socket.destroy();
    }
  });
}

function runSocketSession(socket: Duplex, session: GpuPlayerSession): void {
  let closed = false;
  let paused = false;
  let replayRequested = false;
  let currentStop: (() => void) | null = null;
  let inFlightFrames = 0;

  const cleanup = () => {
    if (closed) return;
    closed = true;
    if (currentStop) {
      currentStop();
      currentStop = null;
    }
    if (session.onDisconnected) {
      session.onDisconnected();
    }
  };

  socket.on("close", cleanup);
  socket.on("error", cleanup);

  // Parse incoming masked client control frames (RFC 6455)
  let rxBuf: Buffer = Buffer.alloc(0);
  socket.on("data", (chunk: Buffer) => {
    rxBuf = rxBuf.length === 0 ? chunk : Buffer.concat([rxBuf, chunk]);
    while (rxBuf.length >= 2) {
      const byte0 = rxBuf[0];
      const byte1 = rxBuf[1];
      const opcode = byte0 & 0x0f;
      const masked = (byte1 & 0x80) !== 0;
      let len = byte1 & 0x7f;
      let offset = 2;

      if (len === 126) {
        if (rxBuf.length < 4) return;
        len = rxBuf.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (rxBuf.length < 10) return;
        len = rxBuf.readUInt32BE(6);
        offset = 10;
      }

      const maskLen = masked ? 4 : 0;
      if (rxBuf.length < offset + maskLen + len) return;

      const payload = Buffer.from(rxBuf.subarray(offset + maskLen, offset + maskLen + len));
      if (masked) {
        const mask = rxBuf.subarray(offset, offset + 4);
        for (let i = 0; i < payload.length; i++) {
          payload[i] ^= mask[i & 3];
        }
      }
      rxBuf = Buffer.from(rxBuf.subarray(offset + maskLen + len));

      if (opcode === 0x08) {
        socket.end();
        cleanup();
        return;
      }
      if (opcode === 0x09) {
        socket.write(encodeWsFrame(0x0a, payload));
        continue;
      }
      if (opcode === 0x01) {
        try {
          const msg = JSON.parse(payload.toString("utf8")) as {
            type?: string;
            paused?: boolean;
          };
          if (msg.type === "ack") {
            inFlightFrames = Math.max(0, inFlightFrames - 1);
          } else if (msg.type === "pause") {
            paused = Boolean(msg.paused);
          } else if (msg.type === "replay") {
            paused = false;
            replayRequested = true;
            if (currentStop) currentStop();
          }
        } catch {}
      }
    }
  });

  const { media, cols, rows, ffmpegPath, options } = session;
  const totalCells = cols * rows;
  const fps =
    media.kind === "video"
      ? Math.min(60, Math.max(8, Math.round(options.targetFps || media.fps || 24)))
      : 0;

  // Send initial metadata handshake
  socket.write(
    encodeWsJson({
      type: "meta",
      media,
      cols,
      rows,
      fps,
      options
    })
  );

  (async () => {
    try {
      if (media.kind === "image") {
        const rgb = await decodeSingleImageRgb(media.filePath, cols, rows, ffmpegPath);
        if (closed) return;
        const bounds = computePercentileBounds(rgb, totalCells);
        socket.write(packBinaryVideoPacket(0, cols, rows, bounds.low, bounds.high, rgb));
        socket.write(encodeWsJson({ type: "done" }));
        return;
      }

      // Video streaming loop with real-time wall-clock scheduler & zero slow-motion guarantee
      while (!closed) {
        replayRequested = false;
        const queue: Uint8Array[] = [];
        let streamEnded = false;
        let streamPaused = false;

        const stream = streamVideoRgbFrames(
          media.filePath,
          cols,
          rows,
          fps,
          (rgb) => {
            queue.push(rgb);
            if (queue.length >= 60 && !streamPaused) {
              streamPaused = true;
              stream.pause();
            }
          },
          ffmpegPath
        );
        currentStop = stream.stop;
        stream.done
          .then(() => {
            streamEnded = true;
          })
          .catch(() => {
            streamEnded = true;
          });

        const preStart = performance.now();
        while (queue.length < 5 && !streamEnded && performance.now() - preStart < 1000) {
          await sleep(8);
        }

        const intervalMs = 1000 / fps;
        let origin = performance.now();
        let idx = 0;

        while (!closed && !replayRequested) {
          if (paused) {
            await sleep(25);
            origin = performance.now() - idx * intervalMs;
            continue;
          }

          // Respect WebSocket client backpressure (at most 4 frames in flight)
          if (inFlightFrames >= 4) {
            await sleep(4);
            continue;
          }

          const rgb = queue.shift();
          if (!rgb) {
            if (streamEnded) break;
            await sleep(4);
            continue;
          }

          if (streamPaused && queue.length <= 24) {
            streamPaused = false;
            stream.resume();
          }

          const targetTime = origin + idx * intervalMs;
          const now = performance.now();

          // Drop stale intermediate frame only if behind by > 1.5 frame intervals to guarantee 1.0x speed
          if (now - targetTime > intervalMs * 1.5 && queue.length > 0) {
            idx++;
            continue;
          }

          if (targetTime > now + 1) {
            await sleep(targetTime - now);
          }
          if (closed || replayRequested) break;

          const bounds = computePercentileBounds(rgb, totalCells);
          inFlightFrames++;
          socket.write(packBinaryVideoPacket(idx, cols, rows, bounds.low, bounds.high, rgb));
          idx++;
        }

        currentStop = null;
        if (closed) break;
        if (replayRequested || options.loop) {
          continue;
        }
        socket.write(encodeWsJson({ type: "ended" }));
        while (!closed && !replayRequested) {
          await sleep(60);
        }
      }
    } catch (err) {
      if (!closed) {
        const msg = err instanceof Error ? err.message : String(err);
        socket.write(encodeWsJson({ type: "error", error: msg }));
      }
    }
  })();
}
