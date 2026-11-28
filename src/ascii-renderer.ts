import { getCharsetPreset } from "./charsets";
import { RenderOptions } from "./types";

export class AsciiRenderer {
  private lumBuf: Uint8Array = new Uint8Array(0);
  private workBuf: Uint8Array = new Uint8Array(0);
  private hist = new Uint32Array(256);

  public renderFrame(rgb: Uint8Array, cols: number, rows: number, options: RenderOptions): string {
    const total = cols * rows;
    if (this.lumBuf.length !== total) {
      this.lumBuf = new Uint8Array(total);
      this.workBuf = new Uint8Array(total);
    }

    const lum = this.lumBuf;
    const hist = this.hist;
    hist.fill(0);

    // 1. Perceptual luminance (BT.601 integer approximation) + histogram
    for (let i = 0, p = 0; i < total; i++, p += 3) {
      const r = rgb[p] ?? 0;
      const g = rgb[p + 1] ?? 0;
      const b = rgb[p + 2] ?? 0;
      const y = (77 * r + 150 * g + 29 * b) >> 8;
      lum[i] = y;
      hist[y]++;
    }

    // 2. Optional 3x3 local detail enhancement (unsharp mask) for crisp facial/edge detail
    let srcLum = lum;
    if (options.sharpen > 0.01 && cols >= 4 && rows >= 4) {
      const out = this.workBuf;
      out.set(lum);
      const sharpScale = Math.round(options.sharpen * 64);
      for (let y = 1; y < rows - 1; y++) {
        const rowOffset = y * cols;
        for (let x = 1; x < cols - 1; x++) {
          const idx = rowOffset + x;
          const center = lum[idx];
          const neighbors =
            (lum[idx - 1] + lum[idx + 1] + lum[idx - cols] + lum[idx + cols]) >> 2;
          const boosted = center + (((center - neighbors) * sharpScale) >> 6);
          out[idx] = boosted < 0 ? 0 : boosted > 255 ? 255 : boosted;
        }
      }
      srcLum = out;
    }

    // 3. Auto-contrast percentile stretch (prevents washed-out midtones while preserving dark fades)
    let effLow = 0;
    let effHigh = 255;
    if (options.autoContrast && total > 64) {
      const lowTarget = Math.floor(total * 0.015);
      const highTarget = Math.ceil(total * 0.985);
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
        if (acc >= total - highTarget) {
          pHigh = v;
          break;
        }
      }
      if (pHigh - pLow >= 24) {
        effLow = Math.round(pLow * 0.85);
        effHigh = Math.round(pHigh * 0.85 + 255 * 0.15);
      }
    }

    // 4. Precompute 256-entry character lookup table for O(1) mapping
    const ramp = Array.from(getCharsetPreset(options.charsetId).ramp);
    const maxIdx = ramp.length - 1;
    const span = Math.max(1, effHigh - effLow);
    const baseGamma = options.gamma > 0 ? options.gamma : 0.68;
    // Pure ASCII glyphs cover at most ~40% of cell pixels, whereas 'blocks' (█) covers 100%
    const gamma = options.charsetId === "blocks" ? Math.min(1.15, baseGamma * 1.22) : baseGamma;
    const lut: string[] = new Array(256);

    for (let v = 0; v < 256; v++) {
      let norm = (v - effLow) / span;
      if (norm < 0) norm = 0;
      if (norm > 1) norm = 1;
      if (gamma !== 1.0) {
        norm = Math.pow(norm, gamma);
      }
      if (options.invert) {
        norm = 1 - norm;
      }
      const charIdx = Math.min(maxIdx, Math.max(0, Math.round(norm * maxIdx)));
      lut[v] = ramp[charIdx];
    }

    // 5. Assemble lines without trailing newline on final row (prevents console bottom-right scroll)
    const lines: string[] = new Array(rows);

    if (!options.color) {
      for (let y = 0; y < rows; y++) {
        const rowStart = y * cols;
        let line = "";
        for (let x = 0; x < cols; x++) {
          line += lut[srcLum[rowStart + x]];
        }
        lines[y] = line;
      }
      return lines.join("\r\n");
    }

    // Optional 24-bit ANSI TrueColor ASCII mode with quantized run-length color emission
    for (let y = 0; y < rows; y++) {
      const rowStart = y * cols;
      let line = "";
      let prevKey = -1;
      for (let x = 0; x < cols; x++) {
        const idx = rowStart + x;
        const ch = lut[srcLum[idx]];
        if (ch === " ") {
          line += " ";
          continue;
        }
        const p = idx * 3;
        // Quantize RGB slightly (top 5 bits) to reduce ANSI escape overhead by ~70%
        const rq = (rgb[p] ?? 255) & 0xf8;
        const gq = (rgb[p + 1] ?? 255) & 0xf8;
        const bq = (rgb[p + 2] ?? 255) & 0xf8;
        const key = (rq << 16) | (gq << 8) | bq;
        if (key !== prevKey) {
          line += `\x1b[38;2;${rq};${gq};${bq}m`;
          prevKey = key;
        }
        line += ch;
      }
      lines[y] = line + "\x1b[0m";
    }
    return lines.join("\r\n");
  }
}
