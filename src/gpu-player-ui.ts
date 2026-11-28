import { CHARSET_ORDER, CHARSETS } from "./charsets";

export function renderGpuPlayerHtml(sid: string): string {
  const presetsJson = JSON.stringify(CHARSET_ORDER.map((id) => CHARSETS[id]));

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>ASCII GPU 终端客户端 — 初始化中...</title>
  <link rel="icon" type="image/png" sizes="256x256" href="/icon.png" />
  <link rel="shortcut icon" href="/favicon.ico" />
  <link rel="manifest" href="/manifest.webmanifest" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: #000;
      user-select: none;
      font-family: "Consolas", "Cascadia Mono", monospace;
    }
    canvas#glCanvas {
      width: 100vw;
      height: 100vh;
      display: block;
      cursor: grab;
    }
    canvas#glCanvas:active {
      cursor: grabbing;
    }
    .hud {
      position: fixed;
      bottom: 12px;
      right: 14px;
      background: rgba(8, 12, 20, 0.82);
      border: 1px solid rgba(56, 189, 248, 0.35);
      color: #e2e8f0;
      padding: 6px 12px;
      border-radius: 8px;
      font-size: 12px;
      pointer-events: none;
      opacity: 0;
      transition: opacity 0.25s ease;
      backdrop-filter: blur(6px);
    }
    .hud.show {
      opacity: 1;
    }
  </style>
</head>
<body>
  <canvas id="glCanvas"></canvas>
  <div class="hud" id="hudToast"></div>

  <script>
    const SID = ${JSON.stringify(sid)};
    const PRESETS = ${presetsJson};

    const canvas = document.getElementById("glCanvas");
    const hudToast = document.getElementById("hudToast");
    let hudTimer = null;

    function showToast(text) {
      hudToast.textContent = text;
      hudToast.classList.add("show");
      if (hudTimer) clearTimeout(hudTimer);
      hudTimer = setTimeout(() => hudToast.classList.remove("show"), 1800);
    }

    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: "high-performance",
      preserveDrawingBuffer: true
    });

    if (!gl) {
      document.body.innerHTML = "<div style='color:#f87171;padding:24px;'>当前环境不支持 WebGL2 硬件加速。</div>";
      throw new Error("WebGL2 unavailable");
    }

    const vsSource = \`#version 300 es
    precision highp float;
    const vec2 POS[6] = vec2[6](
      vec2(-1.0, -1.0), vec2( 1.0, -1.0), vec2(-1.0,  1.0),
      vec2(-1.0,  1.0), vec2( 1.0, -1.0), vec2( 1.0,  1.0)
    );
    out vec2 v_uv;
    void main() {
      vec2 p = POS[gl_VertexID];
      v_uv = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5);
      gl_Position = vec4(p, 0.0, 1.0);
    }\`;

    const fsSource = \`#version 300 es
    precision highp float;
    in vec2 v_uv;
    out vec4 outColor;

    uniform sampler2D u_frameTex;
    uniform sampler2D u_glyphAtlas;
    uniform vec2 u_gridSize;
    uniform int u_rampLen;
    uniform float u_effLow;
    uniform float u_effHigh;
    uniform float u_gamma;
    uniform float u_sharpen;
    uniform int u_colorMode;
    uniform int u_invert;
    uniform float u_zoom;
    uniform vec2 u_pan;

    float calcLum(vec3 c) {
      return dot(c, vec3(0.299, 0.587, 0.114));
    }

    void main() {
      vec2 uv = (v_uv - 0.5) / u_zoom + 0.5 + u_pan;
      if (uv.x < 0.0 || uv.x >= 1.0 || uv.y < 0.0 || uv.y >= 1.0) {
        outColor = vec4(0.0, 0.0, 0.0, 1.0);
        return;
      }

      vec2 gridPos = uv * u_gridSize;
      ivec2 maxCell = ivec2(u_gridSize) - ivec2(1);
      ivec2 cell = clamp(ivec2(floor(gridPos)), ivec2(0), maxCell);
      vec2 cellUv = fract(gridPos);

      vec3 rgb = texelFetch(u_frameTex, cell, 0).rgb;
      float lum = calcLum(rgb);

      if (u_sharpen > 0.005) {
        float lL = calcLum(texelFetch(u_frameTex, clamp(cell + ivec2(-1, 0), ivec2(0), maxCell), 0).rgb);
        float lR = calcLum(texelFetch(u_frameTex, clamp(cell + ivec2( 1, 0), ivec2(0), maxCell), 0).rgb);
        float lU = calcLum(texelFetch(u_frameTex, clamp(cell + ivec2( 0,-1), ivec2(0), maxCell), 0).rgb);
        float lD = calcLum(texelFetch(u_frameTex, clamp(cell + ivec2( 0, 1), ivec2(0), maxCell), 0).rgb);
        float avg4 = 0.25 * (lL + lR + lU + lD);
        lum = clamp(lum + (lum - avg4) * u_sharpen, 0.0, 1.0);
      }

      float span = max(0.02, u_effHigh - u_effLow);
      float norm = clamp((lum - u_effLow) / span, 0.0, 1.0);
      norm = pow(norm, u_gamma);
      if (u_invert == 1 && u_colorMode == 0) {
        norm = 1.0 - norm;
      }

      int idx = clamp(int(floor(norm * float(u_rampLen - 1) + 0.5)), 0, u_rampLen - 1);

      int colIdx = idx & 15;
      int rowIdx = idx >> 4;
      vec2 safeUv = clamp(cellUv, vec2(0.035, 0.02), vec2(0.965, 0.98));
      vec2 atlasUv = (vec2(float(colIdx), float(rowIdx)) + safeUv) / vec2(16.0, 8.0);

      vec2 dFdxAtlas = dFdx(gridPos) / vec2(16.0, 8.0);
      vec2 dFdyAtlas = dFdy(gridPos) / vec2(16.0, 8.0);
      float glyph = textureGrad(u_glyphAtlas, atlasUv, dFdxAtlas, dFdyAtlas).r;

      if (u_colorMode == 1) {
        // Full 24-bit RGB with optical brightness compensation for sparse ASCII stroke coverage
        vec3 vivid = min(vec3(1.0), pow(max(rgb, vec3(0.0)), vec3(0.76)) * 1.38);
        vec3 bg = u_invert == 1 ? vec3(0.96) : vec3(0.0);
        vec3 fg = u_invert == 1 ? rgb * 0.85 : vivid;
        outColor = vec4(mix(bg, fg, glyph), 1.0);
      } else {
        vec3 bg = u_invert == 1 ? vec3(0.96) : vec3(0.0);
        vec3 fg = u_invert == 1 ? vec3(0.04) : vec3(0.95);
        outColor = vec4(mix(bg, fg, glyph), 1.0);
      }
    }\`;

    function compileShader(type, src) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        throw new Error(gl.getShaderInfoLog(s) || "Shader compile failed");
      }
      return s;
    }

    const prog = gl.createProgram();
    gl.attachShader(prog, compileShader(gl.VERTEX_SHADER, vsSource));
    gl.attachShader(prog, compileShader(gl.FRAGMENT_SHADER, fsSource));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(prog) || "Program link failed");
    }
    gl.useProgram(prog);

    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

    const uLoc = {
      frameTex: gl.getUniformLocation(prog, "u_frameTex"),
      glyphAtlas: gl.getUniformLocation(prog, "u_glyphAtlas"),
      gridSize: gl.getUniformLocation(prog, "u_gridSize"),
      rampLen: gl.getUniformLocation(prog, "u_rampLen"),
      effLow: gl.getUniformLocation(prog, "u_effLow"),
      effHigh: gl.getUniformLocation(prog, "u_effHigh"),
      gamma: gl.getUniformLocation(prog, "u_gamma"),
      sharpen: gl.getUniformLocation(prog, "u_sharpen"),
      colorMode: gl.getUniformLocation(prog, "u_colorMode"),
      invert: gl.getUniformLocation(prog, "u_invert"),
      zoom: gl.getUniformLocation(prog, "u_zoom"),
      pan: gl.getUniformLocation(prog, "u_pan")
    };

    // Texture 0: Supersampled Mipmapped Consolas Glyph Atlas (512x512, 16x8 cells of 32x64)
    const atlasTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, atlasTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.uniform1i(uLoc.glyphAtlas, 0);

    // Texture 1: Streaming 24-bit RGB24 Video/Image Frame Texture
    const frameTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, frameTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.uniform1i(uLoc.frameTex, 1);

    const atlasCanvas = document.createElement("canvas");
    atlasCanvas.width = 512;
    atlasCanvas.height = 512;
    const atlasCtx = atlasCanvas.getContext("2d");

    function buildGlyphAtlas(charsetId) {
      const preset = PRESETS.find((p) => p.id === charsetId) || PRESETS[0];
      const chars = Array.from(preset.ramp);
      atlasCtx.fillStyle = "#000000";
      atlasCtx.fillRect(0, 0, 512, 512);
      atlasCtx.font = "bold 46px Consolas, 'Cascadia Mono', monospace";
      atlasCtx.textAlign = "center";
      atlasCtx.textBaseline = "middle";

      for (let i = 0; i < chars.length && i < 128; i++) {
        const ch = chars[i];
        const cx = (i & 15) * 32;
        const cy = (i >> 4) * 64;
        if (ch === " ") continue;
        // Exact monotonic luminance blocks for shade characters
        if (ch === "░") {
          atlasCtx.fillStyle = "rgb(64,64,64)";
          atlasCtx.fillRect(cx + 1, cy + 1, 30, 62);
        } else if (ch === "▒") {
          atlasCtx.fillStyle = "rgb(132,132,132)";
          atlasCtx.fillRect(cx + 1, cy + 1, 30, 62);
        } else if (ch === "▓") {
          atlasCtx.fillStyle = "rgb(196,196,196)";
          atlasCtx.fillRect(cx + 1, cy + 1, 30, 62);
        } else if (ch === "█") {
          atlasCtx.fillStyle = "rgb(255,255,255)";
          atlasCtx.fillRect(cx, cy, 32, 64);
        } else {
          atlasCtx.fillStyle = "#ffffff";
          atlasCtx.fillText(ch, cx + 16, cy + 33);
        }
      }

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, atlasTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlasCanvas);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.uniform1i(uLoc.rampLen, chars.length);
      return preset;
    }

    let state = {
      media: null,
      cols: 1,
      rows: 1,
      texAllocated: false,
      hasFrame: false,
      effLow: 0,
      effHigh: 255,
      targetFps: 24,
      measuredFps: 0,
      frameIdx: 0,
      paused: false,
      zoom: 1.0,
      panX: 0.0,
      panY: 0.0,
      options: {
        charsetId: "fine70",
        color: false,
        invert: false,
        autoContrast: true,
        sharpen: 0.45,
        gamma: 0.68
      }
    };

    function syncCanvasResolution() {
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(1, Math.round(window.innerWidth * dpr));
      const h = Math.max(1, Math.round(window.innerHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, canvas.width, canvas.height);
    }

    function drawCurrentFrame() {
      if (!state.hasFrame) return;
      syncCanvasResolution();

      const lowNorm = state.options.autoContrast ? state.effLow / 255.0 : 0.0;
      const highNorm = state.options.autoContrast ? state.effHigh / 255.0 : 1.0;
      const baseGamma = state.options.gamma || 0.68;
      const effGamma = state.options.charsetId === "blocks"
        ? Math.min(1.15, baseGamma * 1.22)
        : baseGamma;

      gl.uniform2f(uLoc.gridSize, state.cols, state.rows);
      gl.uniform1f(uLoc.effLow, lowNorm);
      gl.uniform1f(uLoc.effHigh, highNorm);
      gl.uniform1f(uLoc.gamma, effGamma);
      gl.uniform1f(uLoc.sharpen, state.options.sharpen || 0.0);
      gl.uniform1i(uLoc.colorMode, state.options.color ? 1 : 0);
      gl.uniform1i(uLoc.invert, state.options.invert ? 1 : 0);
      gl.uniform1f(uLoc.zoom, state.zoom);
      gl.uniform2f(uLoc.pan, state.panX, state.panY);

      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    function updateTitle(statusExtra = "") {
      if (!state.media) return;
      const preset = PRESETS.find((p) => p.id === state.options.charsetId) || PRESETS[0];
      const modeStr = state.options.color ? "GPU 24-bit 满血真彩" : state.options.invert ? "白底反相" : "高反差灰度";
      const zoomStr = state.zoom > 1.01 ? \` | 缩放 \${state.zoom.toFixed(1)}x\` : "";
      const suffix = statusExtra ? \` | \${statusExtra}\` : "";
      document.title = \`ASCII GPU 终端 — \${state.media.fileName} [\${state.cols}×\${state.rows} | \${preset.name} | \${modeStr}\${zoomStr}]\${suffix}  (A:真彩 C:字符集 I:反相 滚轮:放大 Space:暂停 R:重播 Q:退出)\`;
    }

    window.addEventListener("resize", () => drawCurrentFrame());

    // Interactive Mouse Wheel Zoom & Drag Pan (inspect individual micro-ASCII glyphs at 60fps!)
    canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
      const nextZoom = Math.min(14.0, Math.max(1.0, state.zoom * factor));
      if (nextZoom <= 1.005) {
        state.zoom = 1.0;
        state.panX = 0.0;
        state.panY = 0.0;
      } else {
        state.zoom = nextZoom;
      }
      updateTitle();
      drawCurrentFrame();
      showToast(\`GPU 无损缩放: \${state.zoom.toFixed(2)}x（按 0 复位）\`);
    }, { passive: false });

    let dragging = false;
    let lastX = 0, lastY = 0;
    canvas.addEventListener("mousedown", (e) => {
      if (state.zoom <= 1.0) return;
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
    });
    window.addEventListener("mousemove", (e) => {
      if (!dragging) return;
      const dx = (e.clientX - lastX) / Math.max(1, window.innerWidth);
      const dy = (e.clientY - lastY) / Math.max(1, window.innerHeight);
      lastX = e.clientX;
      lastY = e.clientY;
      const maxPan = 0.5 - 0.5 / state.zoom;
      state.panX = Math.max(-maxPan, Math.min(maxPan, state.panX - dx / state.zoom));
      state.panY = Math.max(-maxPan, Math.min(maxPan, state.panY - dy / state.zoom));
      drawCurrentFrame();
    });
    window.addEventListener("mouseup", () => { dragging = false; });

    const wsProto = location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(\`\${wsProto}//\${location.host}/ws/stream?sid=\${encodeURIComponent(SID)}\`);
    ws.binaryType = "arraybuffer";

    let fpsFrames = 0;
    let fpsClock = performance.now();

    ws.onmessage = (ev) => {
      if (typeof ev.data === "string") {
        const msg = JSON.parse(ev.data);
        if (msg.type === "meta") {
          state.media = msg.media;
          state.cols = msg.cols;
          state.rows = msg.rows;
          state.targetFps = msg.fps || 24;
          state.options = Object.assign(state.options, msg.options || {});
          buildGlyphAtlas(state.options.charsetId);

          // Auto-scale GPU terminal window to exact media aspect ratio & center in monitor work area
          try {
            const availW = window.screen.availWidth || 1707;
            const availH = window.screen.availHeight || 1019;
            const availLeft = window.screen.availLeft || 0;
            const availTop = window.screen.availTop || 0;
            const chromeW = Math.max(0, (window.outerWidth || 980) - (window.innerWidth || 964));
            const chromeH = Math.max(28, (window.outerHeight || 700) - (window.innerHeight || 661));
            const maxClientW = Math.floor((availW - chromeW) * 0.88);
            const maxClientH = Math.floor((availH - chromeH) * 0.88);
            const aspect = Math.max(0.1, state.media.width / Math.max(1, state.media.height));

            let clientW, clientH;
            if (maxClientH * aspect <= maxClientW) {
              clientH = maxClientH;
              clientW = Math.round(clientH * aspect);
            } else {
              clientW = maxClientW;
              clientH = Math.round(clientW / aspect);
            }
            const targetOuterW = clientW + chromeW;
            const targetOuterH = clientH + chromeH;
            const targetX = availLeft + Math.max(0, Math.round((availW - targetOuterW) / 2));
            const targetY = availTop + Math.max(0, Math.round((availH - targetOuterH) / 2));
            window.resizeTo(targetOuterW, targetOuterH);
            window.moveTo(targetX, targetY);
          } catch {}

          updateTitle(state.media.kind === "image" ? "解码中..." : "缓冲启动...");
        } else if (msg.type === "done") {
          updateTitle("GPU 静态高分成品");
        } else if (msg.type === "ended") {
          updateTitle("播放完毕（按 R 重播）");
        }
        return;
      }

      // Binary RGB24 frame packet
      const buf = ev.data;
      const dv = new DataView(buf);
      const frameIndex = dv.getUint32(0, true);
      const cols = dv.getUint16(4, true);
      const rows = dv.getUint16(6, true);
      state.effLow = dv.getUint8(8);
      state.effHigh = dv.getUint8(9);
      state.frameIdx = frameIndex;

      const rgbBytes = new Uint8Array(buf, 12, cols * rows * 3);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, frameTex);
      if (!state.texAllocated || state.cols !== cols || state.rows !== rows) {
        state.cols = cols;
        state.rows = rows;
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, cols, rows, 0, gl.RGB, gl.UNSIGNED_BYTE, rgbBytes);
        state.texAllocated = true;
      } else {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, cols, rows, gl.RGB, gl.UNSIGNED_BYTE, rgbBytes);
      }

      state.hasFrame = true;
      drawCurrentFrame();
      ws.send(JSON.stringify({ type: "ack", frame: frameIndex }));

      if (state.media && state.media.kind === "video") {
        fpsFrames++;
        const now = performance.now();
        if (now - fpsClock >= 600) {
          state.measuredFps = (fpsFrames * 1000) / (now - fpsClock);
          fpsFrames = 0;
          fpsClock = now;
          const curSec = (frameIndex / Math.max(1, state.targetFps)).toFixed(1);
          const totalSec = state.media.durationSec > 0 ? state.media.durationSec.toFixed(1) : "?";
          updateTitle(\`播放 \${curSec}s/\${totalSec}s @ \${state.measuredFps.toFixed(1)} FPS\`);
        }
      }
    };

    window.addEventListener("keydown", (e) => {
      const k = e.key.toLowerCase();
      if (e.key === "Escape" || k === "q") {
        ws.close();
        window.close();
        return;
      }
      if (k === "a") {
        state.options.color = !state.options.color;
        updateTitle(state.paused ? "已暂停" : "");
        drawCurrentFrame();
        showToast(state.options.color ? "已开启: WebGL2 24-bit 满血真彩" : "已切换: 高反差黑白字符");
        return;
      }
      if (k === "c") {
        const idx = PRESETS.findIndex((p) => p.id === state.options.charsetId);
        const next = PRESETS[(idx + 1) % PRESETS.length];
        state.options.charsetId = next.id;
        buildGlyphAtlas(next.id);
        updateTitle(state.paused ? "已暂停" : "");
        drawCurrentFrame();
        showToast("字符集: " + next.name);
        return;
      }
      if (k === "i") {
        state.options.invert = !state.options.invert;
        updateTitle(state.paused ? "已暂停" : "");
        drawCurrentFrame();
        showToast(state.options.invert ? "白底反相模式" : "黑底高反差模式");
        return;
      }
      if (k === "0") {
        state.zoom = 1.0;
        state.panX = 0.0;
        state.panY = 0.0;
        updateTitle();
        drawCurrentFrame();
        showToast("缩放已复位 1.0x");
        return;
      }
      if (e.key === " ") {
        e.preventDefault();
        state.paused = !state.paused;
        ws.send(JSON.stringify({ type: "pause", paused: state.paused }));
        updateTitle(state.paused ? "已暂停" : "播放中");
        showToast(state.paused ? "已暂停" : "继续播放");
        return;
      }
      if (k === "r" && state.media && state.media.kind === "video") {
        state.paused = false;
        ws.send(JSON.stringify({ type: "replay" }));
        showToast("从头重播");
      }
    });
  </script>
</body>
</html>`;
}
