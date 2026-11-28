# nodejs-shell-video (TypeScript 2.0)

命令行高密度字符画图片/视频客户端（TypeScript 重构版），支持**单张图片**与**单个视频**处理，自动计算高分辨率字符网格并调用系统原生终端（`conhost`）自动微缩字号与窗口比例。

## 特性

- **轻量桌面界面 + 原生终端自适应输出**：可视化选择或拖入单个图片/视频，无需手动拆帧或手动调整配置宽高。
- **双终端渲染引擎（默认 WebGL2 GPU 显卡着色器加速）**：
  - **WebGL2 GPU 加速终端（默认）**：基于超采样 Mipmap 字形图集（`Consolas`）与 GLSL 片段着色器，二进制直传原始 `RGB24` 帧到显存纹理，实现 **100% 零画质损失的满血 24-bit（1677万色）真彩原速流畅播放**，并支持鼠标滚轮实时 1x~14x 无损放大查看字符细节。
  - **传统 `conhost` 系统控制台**：通过 Win32 Console API 自动切换 UTF-8 + `Consolas` 微字号（`2×4px`）与无滚动条窗口自适应。
- **复用本机 FFmpeg**：自动检测并复用本机 Subtitle Edit 内置的 `ffmpeg.exe`（内存流式 Lanczos 缩放解码，零临时拆帧图片垃圾）。
- **多档高细节字符集与画质增强**：
  - `fine70`（默认）：Paul Bourke 70 级精细纯 ASCII 灰度梯度
  - `contrast16`：高反差锐利纯 ASCII
  - `blocks`：ASCII + Unicode 阴影方块（`░▒▓█`）混合
  - 内置 1.5%~98.5% 分位数自动对比度拉伸与 3×3 局部边缘锐化。

## 使用方法

```bash
# 启动桌面图形客户端
npm start

# 或通过命令行直接指定单个图片/视频并在自适应终端中打开
npm run play -- ./assets/images/Claim_Drakengard.jpg
npm run play -- ./assets/60f1bcc6321e9fda43c173c84b0391.mp4 --charset blocks
```

## 终端快捷键

在弹出的成品终端窗口内可直接按键实时交互：
- `C`：实时切换字符集（70级精细 / 高反差 / 阴影方块 / 复古）
- `A`：切换 24-bit 真彩 / 纯高反差黑白模式
- `I`：切换黑底亮字 / 白底暗字反相
- `Space`：暂停 / 继续视频播放
- `R`：重新从头播放视频
- `Q` / `Esc`：退出并关闭终端窗口
