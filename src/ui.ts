export function renderDesktopHtml(): string {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>ASCII 终端视效客户端</title>
  <link rel="icon" type="image/png" sizes="256x256" href="/icon.png" />
  <link rel="shortcut icon" href="/favicon.ico" />
  <link rel="manifest" href="/manifest.webmanifest" />
  <style>
    :root {
      --bg: #0b0e14;
      --panel: #131822;
      --panel-border: #222b3c;
      --accent: #38bdf8;
      --text: #e2e8f0;
      --muted: #94a3b8;
      --success: #34d399;
      --warning: #fbbf24;
      --danger: #f87171;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: "Segoe UI", "Microsoft YaHei UI", system-ui, sans-serif;
      background: radial-gradient(circle at top right, #162032 0%, var(--bg) 55%);
      color: var(--text);
      min-height: 100vh;
      padding: 18px 24px;
      user-select: none;
    }
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 14px;
      padding-bottom: 13px;
      border-bottom: 1px solid var(--panel-border);
      gap: 14px;
    }
    .brand-row {
      display: flex;
      align-items: center;
      gap: 13px;
    }
    .app-logo {
      width: 42px;
      height: 42px;
      border-radius: 10px;
      box-shadow: 0 4px 14px rgba(56, 189, 248, 0.25);
      flex-shrink: 0;
    }
    .title-group h1 {
      font-size: 19.5px;
      font-weight: 700;
      letter-spacing: 0.3px;
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .badge {
      font-size: 11px;
      font-weight: 600;
      padding: 3px 8px;
      border-radius: 999px;
      background: rgba(56, 189, 248, 0.14);
      color: var(--accent);
      border: 1px solid rgba(56, 189, 248, 0.3);
    }
    .subtitle {
      font-size: 12.5px;
      color: var(--muted);
      margin-top: 3px;
    }

    /* FFmpeg Gate Banner */
    .ffmpeg-banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      padding: 11px 16px;
      border-radius: 11px;
      margin-bottom: 16px;
      border: 1px solid var(--panel-border);
      background: #111827;
      transition: all 0.2s ease;
    }
    .ffmpeg-banner.searching {
      border-color: rgba(56, 189, 248, 0.35);
      background: rgba(56, 189, 248, 0.08);
    }
    .ffmpeg-banner.ready {
      border-color: rgba(52, 211, 153, 0.3);
      background: rgba(52, 211, 153, 0.08);
    }
    .ffmpeg-banner.missing, .ffmpeg-banner.error {
      border-color: rgba(251, 191, 36, 0.45);
      background: rgba(251, 191, 36, 0.09);
    }
    .ffmpeg-info {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .ffmpeg-text {
      font-size: 13px;
      font-weight: 600;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .ffmpeg-banner.searching .ffmpeg-text { color: var(--accent); }
    .ffmpeg-banner.ready .ffmpeg-text { color: var(--success); }
    .ffmpeg-banner.missing .ffmpeg-text { color: var(--warning); }
    .ffmpeg-banner.error .ffmpeg-text { color: var(--danger); }

    .progress-track {
      width: 100%;
      height: 6px;
      background: rgba(15, 23, 42, 0.85);
      border-radius: 999px;
      overflow: hidden;
      display: none;
    }
    .progress-fill {
      height: 100%;
      width: 0%;
      background: linear-gradient(90deg, #38bdf8, #34d399);
      transition: width 0.2s ease;
    }
    .ffmpeg-actions {
      display: flex;
      gap: 8px;
      flex-shrink: 0;
    }
    .btn-install {
      background: linear-gradient(135deg, #f59e0b, #ea580c);
      color: #fff;
      padding: 8px 14px;
      border-radius: 8px;
      font-size: 12.5px;
      font-weight: 700;
      box-shadow: 0 3px 12px rgba(234, 88, 12, 0.35);
    }
    .btn-install:hover:not(:disabled) {
      filter: brightness(1.08);
    }

    /* Global Disabled Lock Fieldset */
    fieldset#mainFieldset {
      border: none;
      min-width: 0;
      transition: opacity 0.22s ease, filter 0.22s ease;
    }
    fieldset#mainFieldset:disabled {
      opacity: 0.4;
      filter: grayscale(0.45);
      pointer-events: none;
      cursor: not-allowed;
    }

    .grid {
      display: grid;
      grid-template-columns: 1.08fr 0.92fr;
      gap: 18px;
    }
    .card {
      background: var(--panel);
      border: 1px solid var(--panel-border);
      border-radius: 14px;
      padding: 17px;
      display: flex;
      flex-direction: column;
      gap: 13px;
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.3);
    }
    .card-title {
      font-size: 14px;
      font-weight: 600;
      color: #f8fafc;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .dropzone {
      border: 1.5px dashed #334155;
      border-radius: 12px;
      background: rgba(15, 23, 42, 0.55);
      min-height: 215px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 16px;
      text-align: center;
      transition: all 0.18s ease;
      position: relative;
      overflow: hidden;
    }
    .dropzone.dragover {
      border-color: var(--accent);
      background: rgba(56, 189, 248, 0.08);
    }
    .preview-box {
      width: 100%;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 10px;
    }
    .preview-img {
      max-width: 100%;
      max-height: 165px;
      border-radius: 8px;
      border: 1px solid #2d3748;
      object-fit: contain;
      background: #05070a;
    }
    .file-meta {
      font-size: 12.5px;
      color: var(--text);
      line-height: 1.5;
    }
    .file-meta span.dim {
      color: var(--accent);
      font-weight: 600;
    }
    .btn-row {
      display: flex;
      gap: 10px;
      flex-wrap: wrap;
    }
    button {
      cursor: pointer;
      border: none;
      border-radius: 9px;
      font-family: inherit;
      font-size: 13px;
      font-weight: 600;
      padding: 8px 14px;
      transition: all 0.15s ease;
    }
    button:disabled {
      opacity: 0.45;
      cursor: not-allowed !important;
      box-shadow: none !important;
    }
    .btn-secondary {
      background: #1e293b;
      color: var(--text);
      border: 1px solid #334155;
    }
    .btn-secondary:hover:not(:disabled) {
      background: #293548;
      border-color: #475569;
    }
    .btn-primary {
      background: linear-gradient(135deg, #0284c7, #2563eb);
      color: #fff;
      padding: 12px 18px;
      font-size: 14.5px;
      flex: 1;
      box-shadow: 0 4px 16px rgba(37, 99, 235, 0.35);
    }
    .btn-primary:hover:not(:disabled) {
      filter: brightness(1.1);
      transform: translateY(-1px);
    }
    .btn-danger {
      background: rgba(248, 113, 113, 0.12);
      color: var(--danger);
      border: 1px solid rgba(248, 113, 113, 0.3);
    }
    .btn-danger:hover:not(:disabled) {
      background: rgba(248, 113, 113, 0.22);
    }
    .samples {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .samples-label {
      font-size: 12px;
      color: var(--muted);
    }
    .sample-pills {
      display: flex;
      flex-wrap: wrap;
      gap: 7px;
    }
    .pill {
      font-size: 11.5px;
      padding: 4px 10px;
      border-radius: 999px;
      background: #182234;
      color: #cbd5e1;
      border: 1px solid #293548;
    }
    .pill:hover:not(:disabled) {
      border-color: var(--accent);
      color: #fff;
    }
    .field {
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .field label {
      font-size: 12.5px;
      color: #cbd5e1;
      display: flex;
      justify-content: space-between;
    }
    select, input[type="range"] {
      width: 100%;
    }
    select {
      background: #0f1520;
      color: var(--text);
      border: 1px solid #2d3a4f;
      border-radius: 8px;
      padding: 7px 10px;
      font-size: 13px;
      outline: none;
    }
    select:focus {
      border-color: var(--accent);
    }
    .preset-desc {
      font-size: 11.5px;
      color: var(--muted);
      line-height: 1.4;
    }
    .toggles {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
    }
    .check-item {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 12.5px;
      background: #0f1520;
      border: 1px solid #232e42;
      padding: 8px 10px;
      border-radius: 8px;
      cursor: pointer;
    }
    .check-item input {
      accent-color: var(--accent);
      width: 15px;
      height: 15px;
    }
    .auto-box {
      background: rgba(56, 189, 248, 0.07);
      border: 1px solid rgba(56, 189, 248, 0.22);
      border-radius: 10px;
      padding: 9px 12px;
      font-size: 12px;
      line-height: 1.5;
      color: #cbd5e1;
    }
    .auto-box strong {
      color: var(--accent);
    }
    .status-bar {
      margin-top: 12px;
      font-size: 12.5px;
      color: var(--muted);
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .status-bar.ok { color: var(--success); }
    .status-bar.err { color: var(--danger); }
  </style>
</head>
<body>
  <div class="header">
    <div class="brand-row">
      <img src="/icon.png" alt="App Icon" class="app-logo" />
      <div class="title-group">
        <h1>ASCII 终端视效客户端 <span class="badge">WebGL2 GPU 加速</span></h1>
        <div class="subtitle">支持单张图片与单个视频 · 输出分辨率自动计算 · 显卡着色器满血 24-bit 零画质损失实时渲染</div>
      </div>
    </div>
  </div>

  <!-- FFmpeg Auto-Discovery & Internal Download Banner -->
  <div class="ffmpeg-banner searching" id="ffmpegBanner">
    <div class="ffmpeg-info">
      <div class="ffmpeg-text" id="ffmpegText">🔍 正在本机自动搜索 FFmpeg 程序...（生效前所有操作已禁用）</div>
      <div class="progress-track" id="ffmpegProgressTrack">
        <div class="progress-fill" id="ffmpegProgressFill"></div>
      </div>
    </div>
    <div class="ffmpeg-actions">
      <button class="btn-install" id="installFfmpegBtn" style="display: none;">⬇️ 下载并安装 FFmpeg 到程序内部</button>
      <button class="btn-secondary" id="rescanFfmpegBtn" style="display: none;">🔄 重新搜索本机</button>
    </div>
  </div>

  <!-- Everything inside mainFieldset is strictly disabled until FFmpeg is verified & ready -->
  <fieldset id="mainFieldset" disabled>
    <div class="grid">
      <div class="card">
        <div class="card-title">
          <span>1. 选择单个图片或视频</span>
          <button type="button" class="btn-secondary" id="pickBtn">浏览本地文件...</button>
        </div>

        <div class="dropzone" id="dropzone">
          <div id="emptyHint">
            <div style="font-size: 32px; margin-bottom: 8px;">🎬 / 🖼️</div>
            <div style="font-size: 13.5px; font-weight: 600; margin-bottom: 4px;">点击上方“浏览本地文件”或直接拖拽单个图片/视频到此处</div>
            <div style="font-size: 12px; color: var(--muted);">支持 JPG / PNG / WebP / BMP / MP4 / MKV / MOV / AVI / GIF</div>
          </div>
          <div class="preview-box" id="previewBox" style="display: none;">
            <img class="preview-img" id="previewImg" alt="预览" />
            <div class="file-meta" id="fileMeta"></div>
          </div>
        </div>

        <div class="samples">
          <div class="samples-label">项目内置素材一键载入测试：</div>
          <div class="sample-pills" id="samplePills"></div>
        </div>

        <div class="auto-box" id="scaleSummary">
          <strong>自动终端微缩引擎：</strong>选择媒体文件后，程序将根据屏幕工作区与源画面比例自动计算高密度字符网格，并自动适配终端窗口比例与居中位置，无需手动调整。
        </div>
      </div>

      <div class="card">
        <div class="card-title">
          <span>2. 字符集与画面细节参数</span>
        </div>

        <div class="field">
          <label for="rendererSelect">终端渲染引擎</label>
          <select id="rendererSelect">
            <option value="gpu" selected>⚡ WebGL2 显卡着色器终端（推荐 · 满血 24-bit 真彩零损高速）</option>
            <option value="conhost">🖥️ 传统系统 conhost 控制台（CPU GDI 渲染）</option>
          </select>
        </div>

        <div class="field">
          <label for="charsetSelect">由暗到亮字符集方案</label>
          <select id="charsetSelect"></select>
          <div class="preset-desc" id="charsetDesc"></div>
        </div>

        <div class="field">
          <label>
            <span>局部边缘锐化强度（提升五官与轮廓细节）</span>
            <span id="sharpenVal">0.45</span>
          </label>
          <input type="range" id="sharpenRange" min="0" max="1" step="0.05" value="0.45" />
        </div>

        <div class="field">
          <label>
            <span>明暗 Gamma 微调（数值越小画面越通透明亮）</span>
            <span id="gammaVal">0.68</span>
          </label>
          <input type="range" id="gammaRange" min="0.40" max="1.40" step="0.02" value="0.68" />
        </div>

        <div class="toggles">
          <label class="check-item">
            <input type="checkbox" id="autoContrastChk" checked />
            <span>自动对比度拉伸</span>
          </label>
          <label class="check-item">
            <input type="checkbox" id="colorChk" />
            <span>24-bit 彩色字符画</span>
          </label>
          <label class="check-item">
            <input type="checkbox" id="invertChk" />
            <span>白底反相模式</span>
          </label>
          <label class="check-item">
            <input type="checkbox" id="loopChk" checked />
            <span>视频循环播放</span>
          </label>
        </div>

        <div style="margin-top: auto; padding-top: 6px; display: flex; flex-direction: column; gap: 9px;">
          <div class="btn-row">
            <button type="button" class="btn-primary" id="launchBtn" disabled>⚡ 在自适应 GPU 终端窗口中输出成品</button>
            <button type="button" class="btn-danger" id="stopBtn" style="display: none;">关闭终端</button>
          </div>
          <div style="font-size: 11.5px; color: var(--muted);">
            快捷键：<code>A</code> 24-bit真彩 · <code>C</code> 切换字符集 · <code>I</code> 反相 · <code>鼠标滚轮</code> 无损放大细节 · <code>Space</code> 暂停 · <code>Q</code> 退出
          </div>
        </div>
      </div>
    </div>
  </fieldset>

  <div class="status-bar" id="statusBar">等待 FFmpeg 环境就绪...</div>

  <script>
    let ffmpegReady = false;
    let currentFilePath = "";
    let currentMedia = null;
    let presets = [];
    let pollTimer = null;

    const mainFieldset = document.getElementById("mainFieldset");
    const ffmpegBanner = document.getElementById("ffmpegBanner");
    const ffmpegText = document.getElementById("ffmpegText");
    const ffmpegProgressTrack = document.getElementById("ffmpegProgressTrack");
    const ffmpegProgressFill = document.getElementById("ffmpegProgressFill");
    const installFfmpegBtn = document.getElementById("installFfmpegBtn");
    const rescanFfmpegBtn = document.getElementById("rescanFfmpegBtn");

    const samplePills = document.getElementById("samplePills");
    const charsetSelect = document.getElementById("charsetSelect");
    const charsetDesc = document.getElementById("charsetDesc");
    const sharpenRange = document.getElementById("sharpenRange");
    const sharpenVal = document.getElementById("sharpenVal");
    const gammaRange = document.getElementById("gammaRange");
    const gammaVal = document.getElementById("gammaVal");
    const pickBtn = document.getElementById("pickBtn");
    const dropzone = document.getElementById("dropzone");
    const emptyHint = document.getElementById("emptyHint");
    const previewBox = document.getElementById("previewBox");
    const previewImg = document.getElementById("previewImg");
    const fileMeta = document.getElementById("fileMeta");
    const scaleSummary = document.getElementById("scaleSummary");
    const launchBtn = document.getElementById("launchBtn");
    const stopBtn = document.getElementById("stopBtn");
    const statusBar = document.getElementById("statusBar");

    function setStatus(msg, cls = "") {
      statusBar.textContent = msg;
      statusBar.className = "status-bar " + cls;
    }

    function applyFfmpegState(ff) {
      const st = ff.status;
      ffmpegReady = st === "ready";

      // Lock EVERYTHING until FFmpeg is ready
      mainFieldset.disabled = !ffmpegReady;
      launchBtn.disabled = !ffmpegReady || !currentFilePath;

      if (st === "ready") {
        ffmpegBanner.className = "ffmpeg-banner ready";
        ffmpegText.textContent = "✓ " + ff.message;
        ffmpegText.title = ff.ffmpegPath || "";
        ffmpegProgressTrack.style.display = "none";
        installFfmpegBtn.style.display = "none";
        rescanFfmpegBtn.style.display = "none";
        if (!currentFilePath) {
          setStatus("FFmpeg 已生效，请选择单个图片或视频文件。", "ok");
        }
        if (pollTimer) {
          clearInterval(pollTimer);
          pollTimer = null;
        }
        return;
      }

      if (st === "searching") {
        ffmpegBanner.className = "ffmpeg-banner searching";
        ffmpegText.textContent = "🔍 " + ff.message;
        ffmpegProgressTrack.style.display = "none";
        installFfmpegBtn.style.display = "none";
        rescanFfmpegBtn.style.display = "none";
        setStatus("正在本机搜索 FFmpeg，生效前所有控件已禁用...");
        ensurePolling();
        return;
      }

      if (st === "downloading" || st === "extracting") {
        ffmpegBanner.className = "ffmpeg-banner searching";
        ffmpegText.textContent = "⏳ " + ff.message;
        ffmpegProgressTrack.style.display = "block";
        ffmpegProgressFill.style.width = (ff.progressPercent || 0) + "%";
        installFfmpegBtn.style.display = "inline-block";
        installFfmpegBtn.disabled = true;
        installFfmpegBtn.textContent = st === "extracting"
          ? "正在解压安装..."
          : \`下载中 \${ff.progressPercent || 0}%\`;
        rescanFfmpegBtn.style.display = "none";
        setStatus("正在安装内置 FFmpeg，安装生效前所有控件保持禁用...");
        ensurePolling();
        return;
      }

      // missing or error
      ffmpegBanner.className = "ffmpeg-banner " + (st === "error" ? "error" : "missing");
      ffmpegText.textContent = "⚠️ " + ff.message;
      ffmpegProgressTrack.style.display = "none";
      installFfmpegBtn.style.display = "inline-block";
      installFfmpegBtn.disabled = false;
      installFfmpegBtn.textContent = "⬇️ 下载并安装 FFmpeg 到程序内部";
      rescanFfmpegBtn.style.display = "inline-block";
      rescanFfmpegBtn.disabled = false;
      setStatus("未检测到生效的 FFmpeg，界面所有功能处于禁用锁定状态。", "err");
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    }

    function ensurePolling() {
      if (pollTimer) return;
      pollTimer = setInterval(async () => {
        try {
          const res = await fetch("/api/status");
          const data = await res.json();
          if (data.ffmpeg) applyFfmpegState(data.ffmpeg);
        } catch {}
      }, 350);
    }

    installFfmpegBtn.addEventListener("click", async () => {
      installFfmpegBtn.disabled = true;
      rescanFfmpegBtn.style.display = "none";
      const res = await fetch("/api/ffmpeg/install", { method: "POST" });
      const data = await res.json();
      if (data.ffmpeg) applyFfmpegState(data.ffmpeg);
      ensurePolling();
    });

    rescanFfmpegBtn.addEventListener("click", async () => {
      rescanFfmpegBtn.disabled = true;
      const res = await fetch("/api/ffmpeg/rescan", { method: "POST" });
      const data = await res.json();
      if (data.ffmpeg) applyFfmpegState(data.ffmpeg);
      ensurePolling();
    });

    sharpenRange.addEventListener("input", () => {
      sharpenVal.textContent = Number(sharpenRange.value).toFixed(2);
    });
    gammaRange.addEventListener("input", () => {
      gammaVal.textContent = Number(gammaRange.value).toFixed(2);
    });
    charsetSelect.addEventListener("change", () => {
      const p = presets.find((x) => x.id === charsetSelect.value);
      if (p) charsetDesc.textContent = p.description;
    });

    async function init() {
      const res = await fetch("/api/status");
      const data = await res.json();

      presets = data.presets || [];
      charsetSelect.innerHTML = "";
      for (const p of presets) {
        const opt = document.createElement("option");
        opt.value = p.id;
        opt.textContent = p.name;
        charsetSelect.appendChild(opt);
      }
      if (presets[0]) charsetDesc.textContent = presets[0].description;

      samplePills.innerHTML = "";
      for (const s of data.samples || []) {
        const pill = document.createElement("button");
        pill.type = "button";
        pill.className = "pill";
        pill.textContent = (s.kind === "video" ? "🎬 " : "🖼️ ") + s.label;
        pill.onclick = () => {
          if (!ffmpegReady) return;
          inspectFile(s.filePath);
        };
        samplePills.appendChild(pill);
      }

      if (data.ffmpeg) {
        applyFfmpegState(data.ffmpeg);
      }
    }

    async function inspectFile(filePath) {
      if (!ffmpegReady) return;
      setStatus("正在解析媒体信息与生成缩略图...");
      const res = await fetch("/api/inspect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filePath })
      });
      const data = await res.json();
      if (!data.ok) {
        setStatus(data.error || "解析文件失败", "err");
        return;
      }
      currentFilePath = data.media.filePath;
      currentMedia = data.media;

      emptyHint.style.display = "none";
      previewBox.style.display = "flex";
      if (data.previewUrl) {
        previewImg.src = data.previewUrl;
        previewImg.style.display = "block";
      } else {
        previewImg.style.display = "none";
      }

      const typeLabel = currentMedia.kind === "image" ? "静态图片" : "视频动画";
      const extraInfo = currentMedia.kind === "video"
        ? \` · 时长 \${currentMedia.durationSec.toFixed(1)}s · \${Math.round(currentMedia.fps)} FPS\`
        : "";
      fileMeta.innerHTML =
        \`<div><strong>\${currentMedia.fileName}</strong>（\${typeLabel}）</div>\` +
        \`<div>源分辨率: <span class="dim">\${currentMedia.width} × \${currentMedia.height}</span>\${extraInfo}</div>\`;

      scaleSummary.innerHTML =
        \`<strong>自动缩放方案已计算：</strong>预计输出约 <strong>\${data.estimatedGrid.cols} 列 × \${data.estimatedGrid.rows} 行</strong> 高密度字符网格（微字号 <code>\${data.estimatedGrid.fontX}×\${data.estimatedGrid.fontY}px</code>），终端窗口将严格按 <code>\${currentMedia.width}:\${currentMedia.height}</code> 比例自动缩放居中。\`;

      launchBtn.disabled = !ffmpegReady;
      setStatus("已就绪: " + currentMedia.fileName, "ok");
    }

    pickBtn.addEventListener("click", async () => {
      if (!ffmpegReady) return;
      pickBtn.disabled = true;
      setStatus("请在弹出的系统文件选择框中选择单个图片或视频...");
      try {
        const res = await fetch("/api/pick-file", { method: "POST" });
        const data = await res.json();
        if (data.ok && data.filePath) {
          await inspectFile(data.filePath);
        } else {
          setStatus("已取消文件选择。");
        }
      } finally {
        pickBtn.disabled = !ffmpegReady;
      }
    });

    dropzone.addEventListener("dragover", (e) => {
      if (!ffmpegReady) return;
      e.preventDefault();
      dropzone.classList.add("dragover");
    });
    dropzone.addEventListener("dragleave", () => {
      dropzone.classList.remove("dragover");
    });
    dropzone.addEventListener("drop", async (e) => {
      e.preventDefault();
      dropzone.classList.remove("dragover");
      if (!ffmpegReady) return;
      const files = e.dataTransfer?.files;
      if (!files || files.length === 0) return;
      if (files.length > 1) {
        setStatus("仅支持拖入单个图片或单个视频，已自动选取第一个文件。");
      }
      const file = files[0];
      setStatus("正在读取拖入文件: " + file.name + " ...");
      const res = await fetch("/api/upload", {
        method: "POST",
        headers: {
          "X-File-Name": encodeURIComponent(file.name),
          "Content-Type": "application/octet-stream"
        },
        body: file
      });
      const data = await res.json();
      if (data.ok && data.filePath) {
        await inspectFile(data.filePath);
      } else {
        setStatus(data.error || "读取拖入文件失败", "err");
      }
    });

    launchBtn.addEventListener("click", async () => {
      if (!ffmpegReady || !currentFilePath) return;
      launchBtn.disabled = true;
      setStatus("正在启动自适应终端窗口并输出成品...");
      try {
        const options = {
          rendererMode: document.getElementById("rendererSelect").value,
          charsetId: charsetSelect.value,
          sharpen: parseFloat(sharpenRange.value),
          gamma: parseFloat(gammaRange.value),
          autoContrast: document.getElementById("autoContrastChk").checked,
          color: document.getElementById("colorChk").checked,
          invert: document.getElementById("invertChk").checked,
          loop: document.getElementById("loopChk").checked
        };
        const res = await fetch("/api/launch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ filePath: currentFilePath, options })
        });
        const data = await res.json();
        if (data.ok) {
          stopBtn.style.display = "inline-block";
          setStatus("已在自适应终端窗口中启动输出 (PID: " + data.pid + ")！", "ok");
        } else {
          setStatus(data.error || "启动终端失败", "err");
        }
      } finally {
        launchBtn.disabled = !ffmpegReady || !currentFilePath;
      }
    });

    stopBtn.addEventListener("click", async () => {
      if (!ffmpegReady) return;
      await fetch("/api/stop", { method: "POST" });
      stopBtn.style.display = "none";
      setStatus("已关闭输出终端窗口。");
    });

    // Keep local server alive while UI window is open; exit cleanly on close
    const sendHeartbeat = () => {
      fetch("/api/heartbeat", { method: "POST" }).catch(() => {});
    };
    sendHeartbeat();
    setInterval(sendHeartbeat, 4000);
    window.addEventListener("pagehide", () => {
      navigator.sendBeacon("/api/shutdown");
    });

    init();
  </script>
</body>
</html>`;
}
