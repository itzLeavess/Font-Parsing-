import * as opentype from "opentype.js";
import { applyEasing, EasingName } from "./easing";
import { createStoredZip, downloadBlob, ZipFileEntry } from "./download";

export type ExportFormat = "webm" | "mp4";
export type LoopMode = "once" | "pingpong";
export type ExportStatus = "idle" | "previewing" | "rendering" | "exporting" | "success" | "error";

export interface VariableAxisOption {
  tag: string;
  label: string;
  min: number;
  max: number;
  defaultValue: number;
}

export interface AxisAnimationSettings {
  tag: string;
  startValue: number;
  endValue: number;
  easing: EasingName;
}

export interface AnimationExportSettings {
  format: ExportFormat;
  axes: AxisAnimationSettings[];
  axisTag?: string;
  startValue?: number;
  endValue?: number;
  duration: number;
  fps: number;
  easing?: EasingName;
  loopMode: LoopMode;
  cycles: number;
  width: number;
  height: number;
  videoBitrate?: number;
  backgroundColor: string;
  transparentBackground: boolean;
}

export interface RenderFrameOptions {
  canvas: HTMLCanvasElement;
  fontFamily: string;
  fontBuffer?: ArrayBuffer;
  fontDataUrl?: string;
  preferSvg?: boolean;
  variableAxes?: VariableAxisOption[];
  sourceWidth?: number;
  sourceHeight?: number;
  text: string;
  fontSize: number;
  letterSpacing: number;
  lineHeight: number;
  color: string;
  textAlign: "left" | "center" | "right";
  verticalAlign?: "top" | "middle" | "bottom";
  axisTag?: string;
  axisValue?: number;
  axisValues?: Record<string, number>;
  backgroundColor: string;
  transparentBackground: boolean;
}

export interface ExportProgress {
  status: ExportStatus;
  message: string;
  percent: number;
}

export const getTotalFrames = (settings: AnimationExportSettings) => Math.round(settings.duration * settings.fps);

export const getFrameProgress = (settings: AnimationExportSettings, frameIndex: number, totalFrames: number) => {
  const raw = totalFrames <= 1 ? 0 : frameIndex / (totalFrames - 1);
  const cycles = Math.max(1, settings.cycles || 1);
  const cycled = raw >= 1 ? 1 : (raw * cycles) % 1;
  if (settings.loopMode === "pingpong") return cycled <= 0.5 ? cycled * 2 : (1 - cycled) * 2;
  return cycled;
};

export const getFrameAxisValue = (settings: AnimationExportSettings, frameIndex: number, totalFrames: number) => {
  const firstAxis = settings.axes?.[0];
  const startValue = firstAxis?.startValue ?? settings.startValue ?? 0;
  const endValue = firstAxis?.endValue ?? settings.endValue ?? 0;
  const easing = firstAxis?.easing ?? settings.easing ?? "linear";
  const eased = applyEasing(getFrameProgress(settings, frameIndex, totalFrames), easing);
  return startValue + (endValue - startValue) * eased;
};

export const getFrameAxisValues = (settings: AnimationExportSettings, frameIndex: number, totalFrames: number) => {
  const progress = getFrameProgress(settings, frameIndex, totalFrames);
  return Object.fromEntries(
    (settings.axes || []).map((axis) => {
      const eased = applyEasing(progress, axis.easing);
      return [axis.tag, axis.startValue + (axis.endValue - axis.startValue) * eased];
    }),
  );
};

const createGifPalette = () => {
  const palette: number[] = [];
  for (let r = 0; r < 8; r++) {
    for (let g = 0; g < 8; g++) {
      for (let b = 0; b < 4; b++) {
        palette.push(Math.round((r / 7) * 255), Math.round((g / 7) * 255), Math.round((b / 3) * 255));
      }
    }
  }
  return palette;
};

const quantizeToGifPalette = (imageData: ImageData) => {
  const source = imageData.data;
  const indexed = new Uint8Array(imageData.width * imageData.height);
  for (let i = 0, j = 0; i < source.length; i += 4, j++) {
    const alpha = source[i + 3] / 255;
    const r = Math.round(source[i] * alpha + 255 * (1 - alpha));
    const g = Math.round(source[i + 1] * alpha + 255 * (1 - alpha));
    const b = Math.round(source[i + 2] * alpha + 255 * (1 - alpha));
    indexed[j] = ((r >> 5) << 5) | ((g >> 5) << 2) | (b >> 6);
  }
  return indexed;
};

const lzwEncodeGifFrame = (indices: Uint8Array, minCodeSize = 8) => {
  const clearCode = 1 << minCodeSize;
  const endCode = clearCode + 1;
  let nextCode = endCode + 1;
  let codeSize = minCodeSize + 1;
  const bytes: number[] = [];
  let currentBits = 0;
  let bitCount = 0;

  const writeCode = (code: number) => {
    currentBits |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      bytes.push(currentBits & 0xff);
      currentBits >>= 8;
      bitCount -= 8;
    }
  };

  const dictionary = new Map<string, number>();
  const resetDictionary = () => {
    dictionary.clear();
    for (let i = 0; i < clearCode; i++) dictionary.set(String(i), i);
    nextCode = endCode + 1;
    codeSize = minCodeSize + 1;
  };

  resetDictionary();
  writeCode(clearCode);
  let phrase = String(indices[0] ?? 0);

  for (let i = 1; i < indices.length; i++) {
    const value = indices[i];
    const nextPhrase = `${phrase},${value}`;
    if (dictionary.has(nextPhrase)) {
      phrase = nextPhrase;
      continue;
    }

    writeCode(dictionary.get(phrase) ?? 0);
    if (nextCode < 4096) {
      dictionary.set(nextPhrase, nextCode++);
      if (nextCode === (1 << codeSize) && codeSize < 12) codeSize++;
    } else {
      writeCode(clearCode);
      resetDictionary();
    }
    phrase = String(value);
  }

  writeCode(dictionary.get(phrase) ?? 0);
  writeCode(endCode);
  if (bitCount > 0) bytes.push(currentBits & 0xff);
  return bytes;
};

const pushAscii = (target: number[], value: string) => {
  for (let i = 0; i < value.length; i++) target.push(value.charCodeAt(i));
};

const pushWord = (target: number[], value: number) => {
  target.push(value & 0xff, (value >> 8) & 0xff);
};

const pushSubBlocks = (target: number[], data: number[]) => {
  for (let offset = 0; offset < data.length; offset += 255) {
    const chunk = data.slice(offset, offset + 255);
    target.push(chunk.length, ...chunk);
  }
  target.push(0);
};

const encodeGif = (frames: ImageData[], delayCs: number) => {
  if (frames.length === 0) throw new Error("没有可编码的 GIF 帧");
  const width = frames[0].width;
  const height = frames[0].height;
  const output: number[] = [];

  pushAscii(output, "GIF89a");
  pushWord(output, width);
  pushWord(output, height);
  output.push(0xf7, 0, 0, ...createGifPalette());
  output.push(0x21, 0xff, 0x0b);
  pushAscii(output, "NETSCAPE2.0");
  output.push(0x03, 0x01);
  pushWord(output, 0);
  output.push(0x00);

  frames.forEach((frame) => {
    output.push(0x21, 0xf9, 0x04, 0x00);
    pushWord(output, delayCs);
    output.push(0x00, 0x00, 0x2c);
    pushWord(output, 0);
    pushWord(output, 0);
    pushWord(output, width);
    pushWord(output, height);
    output.push(0x00, 0x08);
    pushSubBlocks(output, lzwEncodeGifFrame(quantizeToGifPalette(frame), 8));
  });

  output.push(0x3b);
  return new Blob([new Uint8Array(output)], { type: "image/gif" });
};

const drawTextWithLetterSpacing = (
  context: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  letterSpacing: number,
  align: "left" | "center" | "right",
) => {
  if (letterSpacing === 0) {
    context.textAlign = align;
    context.fillText(text, x, y);
    return;
  }

  const chars = Array.from(text);
  const width = chars.reduce((sum, char) => sum + context.measureText(char).width, Math.max(0, chars.length - 1) * letterSpacing);
  let currentX = x;
  if (align === "center") currentX -= width / 2;
  if (align === "right") currentX -= width;

  context.textAlign = "left";
  chars.forEach((char) => {
    context.fillText(char, currentX, y);
    currentX += context.measureText(char).width + letterSpacing;
  });
};

const parsedFontCache = new WeakMap<ArrayBuffer, opentype.Font>();

const getParsedExportFont = (fontBuffer: ArrayBuffer) => {
  const cached = parsedFontCache.get(fontBuffer);
  if (cached) return cached;
  const parsed = opentype.parse(fontBuffer.slice(0));
  parsedFontCache.set(fontBuffer, parsed);
  return parsed;
};

const wrapText = (context: CanvasRenderingContext2D, text: string, maxWidth: number, letterSpacing: number) => {
  const lines: string[] = [];
  text.split(/\r?\n/).forEach((paragraph, paragraphIndex, paragraphs) => {
    let line = "";
    Array.from(paragraph || " ").forEach((char) => {
      const next = `${line}${char}`;
      const charCount = Array.from(next).length;
      const width = context.measureText(next).width + Math.max(0, charCount - 1) * letterSpacing;
      if (line && width > maxWidth) {
        lines.push(line);
        line = char;
      } else {
        line = next;
      }
    });
    lines.push(line);
  });
  return lines;
};

const wrapTextWithMeasure = (
  text: string,
  maxWidth: number,
  measure: (value: string) => number,
) => {
  const lines: string[] = [];
  text.split(/\r?\n/).forEach((paragraph, paragraphIndex, paragraphs) => {
    let line = "";
    Array.from(paragraph || " ").forEach((char) => {
      const next = `${line}${char}`;
      if (line && measure(next) > maxWidth) {
        lines.push(line);
        line = char;
      } else {
        line = next;
      }
    });
    lines.push(line);
    if (paragraphIndex < paragraphs.length - 1 && paragraph === "") lines.push("");
  });
  return lines;
};

const getExportTextMetrics = (options: Pick<RenderFrameOptions, "canvas" | "fontSize" | "letterSpacing" | "sourceWidth" | "sourceHeight">) => {
  const sourceWidth = Math.max(1, options.sourceWidth || 960);
  const sourceHeight = Math.max(1, options.sourceHeight || 540);
  const scale = Math.min(options.canvas.width / sourceWidth, options.canvas.height / sourceHeight);
  const exportFontSize = Math.max(12, options.fontSize * scale);
  return {
    scale,
    exportFontSize,
    exportLetterSpacing: options.letterSpacing * scale,
    padding: Math.max(12, options.fontSize * 0.18) * scale,
  };
};

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const loadImage = (source: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("SVG 样张渲染失败"));
    image.src = source;
  });

const getAxisValue = (values: Record<string, number>, tag: string) => {
  const lowerTag = tag.toLowerCase();
  const entry = Object.entries(values).find(([key]) => key.toLowerCase() === lowerTag);
  return entry?.[1];
};

const getAxisRange = (axes: VariableAxisOption[] | undefined, tag: string) => {
  const axis = axes?.find((candidate) => candidate.tag.toLowerCase() === tag.toLowerCase());
  if (!axis) return null;
  return {
    min: Math.min(axis.min, axis.max),
    max: Math.max(axis.min, axis.max),
  };
};

const formatFontWeightDescriptor = (axes: VariableAxisOption[] | undefined) => {
  const range = getAxisRange(axes, "wght");
  if (!range) return "1 1000";
  return `${Math.max(1, Math.round(range.min))} ${Math.min(1000, Math.round(range.max))}`;
};

const formatFontStretchDescriptor = (axes: VariableAxisOption[] | undefined) => {
  const range = getAxisRange(axes, "wdth");
  if (!range) return "25% 151%";
  return `${Math.max(1, range.min)}% ${Math.max(1, range.max)}%`;
};

const formatFontStyleDescriptor = (axes: VariableAxisOption[] | undefined) => {
  const range = getAxisRange(axes, "slnt");
  if (!range) return "normal";
  return `oblique ${range.min}deg ${range.max}deg`;
};

const renderFrameToCanvasWithSvg = async (options: RenderFrameOptions) => {
  const {
    canvas,
    fontDataUrl,
    variableAxes,
    text,
    fontSize,
    letterSpacing,
    lineHeight,
    color,
    textAlign,
    verticalAlign = "top",
    axisTag,
    axisValue,
    axisValues,
    backgroundColor,
    transparentBackground,
  } = options;
  if (!fontDataUrl) throw new Error("缺少导出字体数据");

  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("无法创建导出画布");

  const { padding, exportFontSize, exportLetterSpacing } = getExportTextMetrics(options);
  const values = axisValues || (axisTag ? { [axisTag]: axisValue ?? 0 } : {});
  const fontVariationSettings = Object.entries(values)
    .map(([tag, value]) => `'${escapeHtml(tag)}' ${value}`)
    .join(", ");
  const wghtValue = getAxisValue(values, "wght");
  const wdthValue = getAxisValue(values, "wdth");
  const slntValue = getAxisValue(values, "slnt");
  const fontWeight = typeof wghtValue === "number" ? Math.round(Math.max(1, Math.min(1000, wghtValue))) : 600;
  const fontStretch = typeof wdthValue === "number" ? `${Math.round(Math.max(1, wdthValue))}%` : "normal";
  const fontStyle = typeof slntValue === "number" ? `oblique ${slntValue}deg` : "normal";
  const backgroundRect = transparentBackground ? "" : `<rect width="100%" height="100%" fill="${escapeHtml(backgroundColor)}"/>`;
  const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${canvas.width} ${canvas.height}">
  <defs>
    <style>
      @font-face {
        font-family: "VariableExportFont";
        src: url("${fontDataUrl}");
        font-weight: ${formatFontWeightDescriptor(variableAxes)};
        font-stretch: ${formatFontStretchDescriptor(variableAxes)};
        font-style: ${formatFontStyleDescriptor(variableAxes)};
      }
    </style>
  </defs>
  ${backgroundRect}
  <foreignObject x="${padding}" y="${padding}" width="${Math.max(1, canvas.width - padding * 2)}" height="${Math.max(1, canvas.height - padding * 2)}">
    <div xmlns="http://www.w3.org/1999/xhtml" style="
      box-sizing: border-box;
      width: 100%;
      height: 100%;
      color: ${escapeHtml(color)};
      font-family: 'VariableExportFont', sans-serif;
      font-size: ${exportFontSize}px;
      font-weight: ${fontWeight};
      font-stretch: ${fontStretch};
      font-style: ${fontStyle};
      font-variation-settings: ${fontVariationSettings || "normal"};
      letter-spacing: ${exportLetterSpacing}px;
      line-height: ${lineHeight};
      text-align: ${textAlign};
      display: flex;
      flex-direction: column;
      justify-content: ${verticalAlign === "middle" ? "center" : verticalAlign === "bottom" ? "flex-end" : "flex-start"};
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      word-break: break-word;
    ">${escapeHtml(text)}</div>
  </foreignObject>
</svg>`;

  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const image = await loadImage(url);
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0);
  } finally {
    URL.revokeObjectURL(url);
  }
};

const renderFrameToCanvasWithOpenType = (options: RenderFrameOptions) => {
  const {
    canvas,
    fontBuffer,
    text,
    fontSize,
    letterSpacing,
    lineHeight,
    color,
    textAlign,
    verticalAlign = "top",
    axisTag,
    axisValue,
    axisValues,
    backgroundColor,
    transparentBackground,
  } = options;
  if (!fontBuffer) throw new Error("缺少导出字体数据");

  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("无法创建导出画布");

  context.clearRect(0, 0, canvas.width, canvas.height);
  if (!transparentBackground) {
    context.globalAlpha = 1;
    context.globalCompositeOperation = "source-over";
    context.fillStyle = backgroundColor;
    context.fillRect(0, 0, canvas.width, canvas.height);
  }

  const font = getParsedExportFont(fontBuffer);
  const values = axisValues || (axisTag ? { [axisTag]: axisValue ?? 0 } : {});
  const variation = Object.fromEntries(
    Object.entries(values).map(([tag, value]) => [tag.padEnd(4, " ").slice(0, 4), value]),
  );
  const { padding, exportFontSize, exportLetterSpacing } = getExportTextMetrics(options);
  const cssLineHeightPx = exportFontSize * lineHeight;
  const maxWidth = canvas.width - padding * 2;
  const renderOptions = {
    kerning: true,
    variation,
    letterSpacing: exportFontSize > 0 ? exportLetterSpacing / exportFontSize : 0,
    fill: color,
    drawLayers: false,
    drawSVG: false,
  };
  const measureLine = (value: string) => font.getAdvanceWidth(value, exportFontSize, renderOptions);
  const lines = wrapTextWithMeasure(text, maxWidth, measureLine);
  const unitsPerEm = font.unitsPerEm || 1000;
  const ascent = ((font.ascender || unitsPerEm * 0.8) / unitsPerEm) * exportFontSize;
  const descent = (Math.abs(font.descender || -unitsPerEm * 0.2) / unitsPerEm) * exportFontSize;
  const contentHeight = lines.length > 0 ? cssLineHeightPx * lines.length : 0;
  const lineExtraSpace = Math.max(0, cssLineHeightPx - ascent - descent);
  const firstBaselineOffset = lineExtraSpace / 2 + ascent;
  const startY = verticalAlign === "middle"
    ? Math.max(padding, (canvas.height - contentHeight) / 2)
    : verticalAlign === "bottom"
      ? Math.max(padding, canvas.height - padding - contentHeight)
      : padding;

  const variableFont = font as opentype.Font & { variation?: { set: (coordinates: Record<string, number>) => void } };
  variableFont.variation?.set(variation);

  context.save();
  context.globalAlpha = 1;
  context.globalCompositeOperation = "source-over";
  context.fillStyle = color;
  lines.forEach((line, index) => {
    const y = startY + firstBaselineOffset + index * cssLineHeightPx;
    if (y > canvas.height - padding / 2) return;
    const lineWidth = measureLine(line);
    const x = textAlign === "center"
      ? canvas.width / 2 - lineWidth / 2
      : textAlign === "right"
        ? canvas.width - padding - lineWidth
        : padding;
    const path = font.getPath(line, x, y, exportFontSize, renderOptions);
    path.fill = color;
    path.stroke = undefined;
    path.draw(context);
  });
  context.restore();
};

const renderFrameToCanvasNative = (options: RenderFrameOptions) => {
  const {
    canvas,
    fontFamily,
    text,
    fontSize,
    letterSpacing,
    lineHeight,
    color,
    textAlign,
    verticalAlign = "top",
    axisTag,
    axisValue,
    axisValues,
    backgroundColor,
    transparentBackground,
  } = options;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("无法创建导出画布");

  context.clearRect(0, 0, canvas.width, canvas.height);
  if (!transparentBackground) {
    context.globalAlpha = 1;
    context.globalCompositeOperation = "source-over";
    context.fillStyle = backgroundColor;
    context.fillRect(0, 0, canvas.width, canvas.height);
  }

  const { padding, exportFontSize, exportLetterSpacing } = getExportTextMetrics(options);
  const cssLineHeightPx = exportFontSize * lineHeight;
  const maxWidth = canvas.width - padding * 2;

  const values = axisValues || (axisTag ? { [axisTag]: axisValue ?? 0 } : {});
  const fontVariationSettings = Object.entries(values)
    .map(([tag, value]) => `"${tag}" ${value}`)
    .join(", ");
  const wghtValue = getAxisValue(values, "wght");
  const wdthValue = getAxisValue(values, "wdth");
  const fontWeight = typeof wghtValue === "number" ? Math.round(Math.max(1, Math.min(1000, wghtValue))) : 600;
  const fontStretch = typeof wdthValue === "number" ? `${Math.round(Math.max(1, wdthValue))}%` : "normal";
  context.font = `${fontWeight} ${exportFontSize}px "${fontFamily}", sans-serif`;
  (context as any).fontVariationSettings = fontVariationSettings || "normal";
  if ("fontStretch" in context) (context as any).fontStretch = fontStretch;
  context.fillStyle = color;
  context.textBaseline = "alphabetic";

  const lines = wrapText(context, text, maxWidth, exportLetterSpacing);
  const metrics = context.measureText("永Mg");
  const ascent = metrics.actualBoundingBoxAscent || exportFontSize * 0.82;
  const descent = metrics.actualBoundingBoxDescent || exportFontSize * 0.18;
  const contentHeight = lines.length > 0 ? cssLineHeightPx * lines.length : 0;
  const lineExtraSpace = Math.max(0, cssLineHeightPx - ascent - descent);
  const firstBaselineOffset = lineExtraSpace / 2 + ascent;
  const startY = verticalAlign === "middle"
    ? Math.max(padding, (canvas.height - contentHeight) / 2)
    : verticalAlign === "bottom"
      ? Math.max(padding, canvas.height - padding - contentHeight)
      : padding;
  lines.forEach((line, index) => {
    const y = startY + firstBaselineOffset + index * cssLineHeightPx;
    if (y > canvas.height - padding / 2) return;
    const x = textAlign === "center" ? canvas.width / 2 : textAlign === "right" ? canvas.width - padding : padding;
    drawTextWithLetterSpacing(context, line, x, y, exportLetterSpacing, textAlign);
  });
};

export const renderFrameToCanvas = async (options: RenderFrameOptions) => {
  if (options.preferSvg && options.fontDataUrl) {
    try {
      await renderFrameToCanvasWithSvg(options);
      return;
    } catch (error) {
      console.warn("SVG export rendering failed, falling back to native canvas text.", error);
    }
  }
  if (options.fontBuffer) {
    try {
      renderFrameToCanvasWithOpenType(options);
      return;
    } catch (error) {
      console.warn("OpenType export rendering failed, falling back to native canvas text.", error);
    }
  }
  renderFrameToCanvasNative(options);
};

const canvasToBlob = (canvas: HTMLCanvasElement, type: string) =>
  new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("图像帧生成失败"));
    }, type);
  });

export const exportPNGSequence = async (
  canvas: HTMLCanvasElement,
  settings: AnimationExportSettings,
  renderFrame: (frameIndex: number, totalFrames: number) => void | Promise<void>,
  onProgress: (progress: ExportProgress) => void,
) => {
  const totalFrames = getTotalFrames(settings);
  const files: ZipFileEntry[] = [];

  for (let i = 0; i < totalFrames; i++) {
    await renderFrame(i, totalFrames);
    const blob = await canvasToBlob(canvas, "image/png");
    files.push({
      name: `frame_${String(i + 1).padStart(4, "0")}.png`,
      data: new Uint8Array(await blob.arrayBuffer()),
    });
    onProgress({
      status: "rendering",
      message: `正在生成第 ${i + 1} / ${totalFrames} 帧`,
      percent: Math.round(((i + 1) / totalFrames) * 100),
    });
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }

  const zip = createStoredZip(files);
  const axisName = settings.axes.map((axis) => axis.tag).join("-") || settings.axisTag || "axis";
  downloadBlob(zip, `variable-font-frames-${axisName}.zip`);
};

export const exportGIF = async (
  canvas: HTMLCanvasElement,
  settings: AnimationExportSettings,
  renderFrame: (frameIndex: number, totalFrames: number) => void | Promise<void>,
  onProgress: (progress: ExportProgress) => void,
) => {
  const totalFrames = getTotalFrames(settings);
  const frames: ImageData[] = [];
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("无法读取 GIF 画布");

  for (let i = 0; i < totalFrames; i++) {
    await renderFrame(i, totalFrames);
    frames.push(context.getImageData(0, 0, canvas.width, canvas.height));
    onProgress({
      status: "rendering",
      message: `正在生成 GIF 第 ${i + 1} / ${totalFrames} 帧`,
      percent: Math.round(((i + 1) / totalFrames) * 100),
    });
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }

  onProgress({ status: "exporting", message: "正在编码 GIF", percent: 95 });
  const blob = encodeGif(frames, Math.max(2, Math.round(100 / settings.fps)));
  const axisName = settings.axes.map((axis) => axis.tag).join("-") || settings.axisTag || "axis";
  downloadBlob(blob, `variable-font-animation-${axisName}.gif`);
};

const getVideoMimeType = (format: "webm" | "mp4") => {
  if (typeof MediaRecorder === "undefined") return "";
  const candidates = format === "webm"
    ? ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"]
    : ["video/mp4;codecs=avc1.42E01E", "video/mp4;codecs=h264", "video/mp4"];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) || "";
};

export const isVideoExportSupported = (format: "webm" | "mp4") => !!getVideoMimeType(format);

export const exportVideo = async (
  canvas: HTMLCanvasElement,
  settings: AnimationExportSettings,
  renderFrame: (frameIndex: number, totalFrames: number) => void | Promise<void>,
  onProgress: (progress: ExportProgress) => void,
  format: "webm" | "mp4",
) => {
  if (typeof MediaRecorder === "undefined") throw new Error("当前浏览器不支持 MediaRecorder");
  const mimeType = getVideoMimeType(format);
  if (!mimeType) throw new Error(`当前浏览器不支持 ${format.toUpperCase()} 编码`);

  const totalFrames = getTotalFrames(settings);
  if (canvas.width !== settings.width) canvas.width = settings.width;
  if (canvas.height !== settings.height) canvas.height = settings.height;
  await renderFrame(0, totalFrames);

  const stream = canvas.captureStream(0);
  const videoTrack = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack | undefined;
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: settings.videoBitrate || (settings.fps >= 60 ? 12_000_000 : 8_000_000) });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  };
  const stopped = new Promise<void>((resolve, reject) => {
    recorder.onstop = () => resolve();
    recorder.onerror = () => reject(new Error(`${format.toUpperCase()} 编码失败`));
  });

  recorder.start(1000);
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  videoTrack?.requestFrame();
  const startedAt = performance.now();
  for (let i = 0; i < totalFrames; i++) {
    await renderFrame(i, totalFrames);
    videoTrack?.requestFrame();
    onProgress({
      status: "exporting",
      message: `正在录制第 ${i + 1} / ${totalFrames} 帧`,
      percent: Math.round(((i + 1) / totalFrames) * 100),
    });
    const targetTime = startedAt + ((i + 1) / settings.fps) * 1000;
    const remaining = targetTime - performance.now();
    if (remaining > 0) {
      await new Promise((resolve) => setTimeout(resolve, remaining));
    } else {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    }
  }
  if (recorder.state === "recording") recorder.requestData();
  await new Promise((resolve) => setTimeout(resolve, Math.max(80, Math.round(1000 / settings.fps))));
  recorder.stop();
  await stopped;
  stream.getTracks().forEach((track) => track.stop());

  const blob = new Blob(chunks, { type: mimeType });
  if (blob.size === 0) throw new Error(`${format.toUpperCase()} 编码没有产生有效数据，请重试或切换导出格式`);

  downloadBlob(
    blob,
    `variable-font-animation-${(settings.axes.map((axis) => axis.tag).join("-") || settings.axisTag || "axis")}.${format}`,
  );
};

export const exportWebM = (
  canvas: HTMLCanvasElement,
  settings: AnimationExportSettings,
  renderFrame: (frameIndex: number, totalFrames: number) => void | Promise<void>,
  onProgress: (progress: ExportProgress) => void,
) => exportVideo(canvas, settings, renderFrame, onProgress, "webm");

export const exportMP4 = (
  canvas: HTMLCanvasElement,
  settings: AnimationExportSettings,
  renderFrame: (frameIndex: number, totalFrames: number) => void | Promise<void>,
  onProgress: (progress: ExportProgress) => void,
) => exportVideo(canvas, settings, renderFrame, onProgress, "mp4");
