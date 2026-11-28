import { CharsetId } from "./types";

export interface CharsetPreset {
  id: CharsetId;
  name: string;
  description: string;
  /** Ordered from darkest (empty/sparse on dark background) to brightest (densest ink) */
  ramp: string;
}

export const CHARSETS: Record<CharsetId, CharsetPreset> = {
  fine70: {
    id: "fine70",
    name: "70 级精细纯 ASCII（默认）",
    description: "Paul Bourke 经典 70 级灰度梯度，暗部留白干净，人脸与渐变细节最丰富",
    ramp: " .'`^\",:;Il!i><~+_-?][}{1)(|\\/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$"
  },
  contrast16: {
    id: "contrast16",
    name: "高反差锐利纯 ASCII",
    description: "精选视觉密度均匀跨度的纯 ASCII 符号，轮廓更硬朗锐利",
    ramp: " .,:;irsXA253hMHGS#9B&@"
  },
  blocks: {
    id: "blocks",
    name: "Unicode 阴影方块混合（░▒▓█）",
    description: "按真实像素填充率严格递增排列（0%~100%），结合 ASCII 与阴影色块实现最强明暗反差",
    ramp: " .:-+░=#@▓▒█"
  },
  legacy: {
    id: "legacy",
    name: "经典复古符号（修正极性版）",
    description: "保留原项目符号风格并补齐暗部纯空格留白与黑底极性",
    ramp: " -~*^!+=%$&@"
  }
};

export const CHARSET_ORDER: CharsetId[] = ["fine70", "contrast16", "blocks", "legacy"];

export function getCharsetPreset(id: CharsetId): CharsetPreset {
  return CHARSETS[id] ?? CHARSETS.fine70;
}
