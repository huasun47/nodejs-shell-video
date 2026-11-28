export type CharsetId = "fine70" | "contrast16" | "blocks" | "legacy";

export type MediaKind = "image" | "video";

export interface MediaInfo {
  filePath: string;
  fileName: string;
  kind: MediaKind;
  width: number;
  height: number;
  durationSec: number;
  fps: number;
  aspectRatio: number;
}

export type RendererMode = "gpu" | "conhost";

export interface RenderOptions {
  charsetId: CharsetId;
  invert: boolean;
  autoContrast: boolean;
  sharpen: number;
  gamma: number;
  color: boolean;
  loop: boolean;
  rendererMode?: RendererMode;
  targetFps?: number;
  fontHeight?: number;
}

export interface PlayerSessionConfig {
  filePath: string;
  media: MediaInfo;
  options: RenderOptions;
  ffmpegPath: string;
  conctlPath: string;
}

export interface ConsoleLayoutResult {
  ok: boolean;
  cols: number;
  rows: number;
  fontX: number;
  fontY: number;
  maxCols: number;
  maxRows: number;
  faceName: string;
  error?: string;
}
