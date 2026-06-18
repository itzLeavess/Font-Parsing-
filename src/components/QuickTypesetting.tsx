import { PointerEvent, ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as opentype from "opentype.js";
import {
  AlignHorizontalJustifyCenter,
  AlignHorizontalJustifyEnd,
  AlignHorizontalJustifyStart,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignVerticalJustifyStart,
  Download,
  Layers,
  Move,
  Palette,
  Pencil,
  Sparkles,
} from "lucide-react";
import { downloadBlob } from "../utils/download";
import { checkBig5Compliance, checkChineseCompliance } from "../lib/compliance";
import { LANGUAGE_ALPHABETS } from "../lib/languages";

interface QuickTypesettingFontData {
  fontName: string;
  fontFamilyCSS: string;
  buffer?: ArrayBuffer;
  supportedChars?: Set<number>;
}

interface QuickTypesettingProps {
  fontData: QuickTypesettingFontData;
}

interface FontWeightOption {
  label: string;
  value: number;
  key: string;
  variationSettings?: string;
  fontStyle?: "normal" | "italic";
  sortStyle: number;
}

type TextKey =
  | "brand"
  | "family"
  | "weights"
  | "languages"
  | "glyphLower"
  | "glyphUpper"
  | "glyphNumbers"
  | "largeGlyph"
  | "tagline1"
  | "tagline2"
  | "lifeTitle"
  | "lifeGlyph"
  | "lifeAa"
  | "lifeBody"
  | "lifeNumbers"
  | "specimenWeightsTitle"
  | "specimenLanguagesTitle"
  | "specimenCapitalLabel"
  | "specimenUpperLine1"
  | "specimenUpperLine2"
  | "specimenUpperLine3"
  | "specimenLowerLabel"
  | "specimenLowerLine1"
  | "specimenLowerLine2"
  | "specimenSymbolLine"
  | "specimenWeightLabel"
  | "specimenWeightSample";

type ParagraphKey = "boldParagraph" | "mediumParagraph" | "regularParagraph" | "lightParagraph";
type ParagraphLabelKey = "boldLabel" | "mediumLabel" | "regularLabel" | "lightLabel";

type CopyState = Record<TextKey, string> & Record<ParagraphKey, string[]>;
type ElementKey = TextKey | ParagraphKey | ParagraphLabelKey | "glyphLabel" | "weightLabel" | "decorDots";

interface ElementLayout {
  x: number;
  y: number;
  width: number;
  height: number;
  letterSpacing: number;
  lineHeight: number;
  fontSize: number;
  fontWeight: number;
  color: string;
  fontVariationSettings?: string;
  fontStyle?: string;
}

interface CustomTextLayer extends ElementLayout {
  id: string;
  text: string;
}

interface SelectionBox {
  id: SelectedId;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface MarqueeRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

type SpecimenWeightRowId = `specimenWeightLabel:${number}` | `specimenWeightSample:${number}`;
type SelectedId = ElementKey | `custom:${string}` | SpecimenWeightRowId;
type NumericLayoutField = "x" | "y" | "fontSize" | "letterSpacing" | "lineHeight";
type ResizeHandle = "n" | "e" | "s" | "w" | "ne" | "nw" | "se" | "sw";
type AlignMode = "left" | "h-center" | "right" | "top" | "v-center" | "bottom";
type TechnologyPalette = {
  id: string;
  name: string;
  background: string;
  topBar: string;
  text: string;
  accent: string;
};
type LifePalette = {
  id: string;
  name: string;
  background: string;
  titleCard: string;
  contentCard: string;
  border: string;
  text: string;
};
type SpecimenPalette = {
  id: string;
  name: string;
  background: string;
  header: string;
  text: string;
  accent: string;
  divider: string;
  headerText: string;
};

interface InlineEditorState {
  id: SelectedId;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface EditorSnapshot {
  copy: CopyState;
  layout: Record<ElementKey, ElementLayout>;
  customTextLayers: CustomTextLayer[];
  deletedElements: ElementKey[];
  selectedElement: SelectedId;
  selectedElements: SelectedId[];
  activeTemplate: TemplateId;
}

type TemplateId = "technology" | "life" | "specimen";
type ParagraphSlot = {
  labelKey: ParagraphLabelKey;
  paragraphKey: ParagraphKey;
  y: number;
};

const SVG_WIDTH = 1920;
const SVG_HEIGHT = 1080;
const PPTX_WIDTH = 13.333333;
const PPTX_HEIGHT = 7.5;
const TEMPLATE_FONT_FAMILY = "QuickTypesetExportFont";
const LEFT_LABEL_ANCHOR_X = 130;
const LIFE_TITLE_CARD = { x: 44, y: 76, width: 820, height: 210, radius: 42 };
const LIFE_GLYPH_CARD = { x: 44, y: 330, width: 640, height: 640, radius: 42 };
const LIFE_AA_CARD = { x: 730, y: 330, width: 330, height: 330, radius: 42 };
const LIFE_BODY_CARD = { x: 1090, y: 330, width: 770, height: 330, radius: 42 };
const LIFE_NUMBERS_CARD = { x: 730, y: 705, width: 1120, height: 230, radius: 42 };
const LIFE_TITLE_TEXT = { x: 100, y: 220 };
const LIFE_GLYPH_TEXT = { x: 92, y: 820 };
const LIFE_AA_TEXT = { x: 770, y: 560 };
const LIFE_BODY_TEXT = { x: 1135, y: 415 };
const LIFE_NUMBERS_TEXT = { x: 760, y: 870 };
const SPECIMEN_BLUE = "#0874ff";
const SPECIMEN_HEADER_HEIGHT = 190;
const SPECIMEN_DEFAULT_WEIGHT_SAMPLE_FONT_SIZE = 58;
const SPECIMEN_WEIGHT_SAMPLE_X = 1010;
const SPECIMEN_PRIORITY_LANGUAGES = ["简体中文", "繁体中文", "英语", "印地语", "西班牙语", "阿拉伯语", "法语", "孟加拉语", "葡萄牙语", "俄语"];
const SPECIMEN_LANGUAGE_EXCLUSIONS = new Set([
  "拼音",
  "注音",
  "繁體中文",
  "簡體中文",
  "日语",
  "日本語",
  "韩语",
  "韓国語",
  "朝鲜语",
  "朝鲜文",
  "朝鮮语",
]);

const technologyPalettes: TechnologyPalette[] = [
  { id: "smoke-coral", name: "烟灰珊瑚", background: "#000000", topBar: "#5f554f", text: "#ffffff", accent: "#ff8f78" },
  { id: "ink-cyan", name: "深墨青蓝", background: "#071013", topBar: "#193036", text: "#f4fbfb", accent: "#5eead4" },
  { id: "graphite-lime", name: "石墨青柠", background: "#111111", topBar: "#30332f", text: "#f7f7ef", accent: "#c9f27c" },
  { id: "plum-rose", name: "夜李玫红", background: "#130c16", topBar: "#392a35", text: "#fff6fb", accent: "#ff7ab6" },
  { id: "navy-amber", name: "海军琥珀", background: "#06111f", topBar: "#20324b", text: "#f8fbff", accent: "#f6c85f" },
  { id: "paper-red", name: "纸白朱红", background: "#f7f3ec", topBar: "#d8cec1", text: "#171717", accent: "#d84b3e" },
];

const lifePalettes: LifePalette[] = [
  { id: "oppo-blue", name: "蓝牌石墨", background: "#2f2b36", titleCard: "#0874ff", contentCard: "#535353", border: "#5b5961", text: "#ffffff" },
  { id: "jade-ink", name: "墨玉绿", background: "#17201e", titleCard: "#00a86b", contentCard: "#35413d", border: "#4e625b", text: "#f4fff9" },
  { id: "paper-azure", name: "纸白天青", background: "#f2f4f7", titleCard: "#1b73e8", contentCard: "#d9dee7", border: "#aeb7c6", text: "#18202b" },
  { id: "berry-zinc", name: "莓紫锌灰", background: "#2b252e", titleCard: "#c026d3", contentCard: "#524a57", border: "#706778", text: "#fff7ff" },
  { id: "carbon-amber", name: "碳黑琥珀", background: "#181715", titleCard: "#f0a202", contentCard: "#3d3a34", border: "#6a6254", text: "#fffaf0" },
  { id: "clay-red", name: "陶土朱红", background: "#efe9e1", titleCard: "#d6402f", contentCard: "#cfc4b8", border: "#a99b8c", text: "#241b18" },
];

const specimenPalettes: SpecimenPalette[] = [
  { id: "azure-paper", name: "蓝章纸白", background: "#ffffff", header: "#0874ff", text: "#000000", accent: "#0874ff", divider: "#D8D8D8", headerText: "#ffffff" },
  { id: "ink-rice", name: "墨黑米纸", background: "#f6f1e8", header: "#111111", text: "#141414", accent: "#c73e2f", divider: "#cfc7bb", headerText: "#ffffff" },
  { id: "jade-mist", name: "玉雾青绿", background: "#f3f8f5", header: "#0f6b55", text: "#10231e", accent: "#0f8a6a", divider: "#b9d2ca", headerText: "#f7fffb" },
  { id: "carbon-gold", name: "碳黑金线", background: "#101010", header: "#d8aa3d", text: "#f6f1e6", accent: "#d8aa3d", divider: "#4a4234", headerText: "#111111" },
  { id: "cloud-violet", name: "云白藤紫", background: "#fbfaff", header: "#7254d8", text: "#171421", accent: "#7254d8", divider: "#d7d1ef", headerText: "#ffffff" },
  { id: "silver-red", name: "银灰朱红", background: "#f4f5f5", header: "#d93a2f", text: "#111827", accent: "#d93a2f", divider: "#cfd4d8", headerText: "#ffffff" },
];

const paragraphText =
  "We are committed to bringing great technological innovations to people's daily life and therefore to becoming a company that constantly realizes original technological innovations, adhering to its corporate mission of driving the world forward with technology innovation, making life better for people.";

const wrapWords = (value: string, maxChars: number) => {
  const words = value.replace(/\s+/g, " ").trim().split(" ");
  const lines: string[] = [];
  let current = "";

  words.forEach((word) => {
    const next = current ? `${current} ${word}` : word;
    if (next.length > maxChars && current) {
      lines.push(current);
      current = word;
    } else {
      current = next;
    }
  });

  if (current) lines.push(current);
  return lines.slice(0, 4);
};

const estimateFallbackTextWidth = (value: string, fontSize: number, letterSpacing: number) => {
  let width = 0;
  Array.from(value).forEach((char) => {
    width += /[\u2E80-\u9FFF]/.test(char) ? fontSize : fontSize * (char === " " ? 0.32 : 0.58);
  });
  return width + Math.max(0, value.length - 1) * letterSpacing;
};

const clampNumber = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

const componentToHex = (value: number) => Math.round(clampNumber(value, 0, 255)).toString(16).padStart(2, "0").toUpperCase();

const parseColorValue = (value: string) => {
  const trimmed = value.trim();
  const hex = trimmed.match(/^#?([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i);
  if (hex) {
    const raw = hex[1];
    const expanded =
      raw.length === 3
        ? raw
            .split("")
            .map((char) => `${char}${char}`)
            .join("")
        : raw;
    const rgb = expanded.slice(0, 6).toUpperCase();
    const alpha = expanded.length === 8 ? Math.round((parseInt(expanded.slice(6, 8), 16) / 255) * 100) : 100;
    return { hex: `#${rgb}`, opacity: alpha };
  }

  const rgba = trimmed.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+)\s*)?\)$/i);
  if (rgba) {
    const red = Number(rgba[1]);
    const green = Number(rgba[2]);
    const blue = Number(rgba[3]);
    const alpha = rgba[4] === undefined ? 1 : Number(rgba[4]);
    return {
      hex: `#${componentToHex(red)}${componentToHex(green)}${componentToHex(blue)}`,
      opacity: Math.round(clampNumber(alpha, 0, 1) * 100),
    };
  }

  return { hex: "#000000", opacity: 100 };
};

const normalizeHexInput = (value: string) => {
  const cleaned = value.replace(/[^0-9a-f]/gi, "").slice(0, 6).toUpperCase();
  return cleaned.length === 6 ? `#${cleaned}` : null;
};

const composeColorValue = (hex: string, opacity: number) => {
  const normalizedHex = normalizeHexInput(hex) || "#000000";
  const percent = Math.round(clampNumber(opacity, 0, 100));
  if (percent >= 100) return normalizedHex;
  const red = parseInt(normalizedHex.slice(1, 3), 16);
  const green = parseInt(normalizedHex.slice(3, 5), 16);
  const blue = parseInt(normalizedHex.slice(5, 7), 16);
  return `rgba(${red}, ${green}, ${blue}, ${Number((percent / 100).toFixed(2))})`;
};

const pptX = (value: number) => (value / SVG_WIDTH) * PPTX_WIDTH;
const pptY = (value: number) => (value / SVG_HEIGHT) * PPTX_HEIGHT;
const pptFontSize = (value: number) => value * 0.5;
const pptColor = (value: string) => {
  const parsed = parseColorValue(value);
  return {
    color: parsed.hex.slice(1),
    transparency: 100 - parsed.opacity,
  };
};

const wrapTextToWidth = (value: string, layout: ElementLayout, measureText: (text: string, layout: ElementLayout) => number) => {
  const hardLines = value.split("\n");
  if (!layout.width || layout.width <= layout.fontSize * 1.2) return hardLines;
  const maxWidth = Math.max(layout.fontSize, layout.width);
  const lines: string[] = [];

  hardLines.forEach((line) => {
    if (!line) {
      lines.push("");
      return;
    }

    if (/\s/.test(line)) {
      let current = "";
      line.split(/(\s+)/).forEach((token) => {
        const next = `${current}${token}`;
        if (current.trim() && measureText(next, layout) > maxWidth) {
          lines.push(current.trimEnd());
          current = token.trimStart();
        } else {
          current = next;
        }
      });
      if (current) lines.push(current.trimEnd());
      return;
    }

    let current = "";
    Array.from(line).forEach((char) => {
      const next = `${current}${char}`;
      if (current && measureText(next, layout) > maxWidth) {
        lines.push(current);
        current = char.trimStart();
      } else {
        current = next;
      }
    });
    lines.push(current);
  });

  return lines;
};

const autoTextHeight = (value: string, layout: ElementLayout, measureText: (text: string, layout: ElementLayout) => number) =>
  Math.max(layout.fontSize * layout.lineHeight, wrapTextToWidth(value, layout, measureText).length * layout.fontSize * layout.lineHeight);

const shortenFontDisplayName = (value: string, maxChars = 22) => {
  const normalized = value.replace(/\.(ttf|otf)$/i, "");
  return normalized.length > maxChars ? `${normalized.slice(0, maxChars - 1)}…` : normalized;
};

const sanitizeFilename = (value: string) =>
  value.replace(/[\\/:*?"<>|]/g, "-").replace(/\s+/g, "-").slice(0, 80) || "font";

const timestamp = () => {
  const now = new Date();
  const pad = (value: number) => `${value}`.padStart(2, "0");
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
};

const readBufferAsDataUrl = (buffer: ArrayBuffer) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("字体文件读取失败，无法内嵌到导出文件。"));
    reader.readAsDataURL(new Blob([buffer], { type: "font/otf" }));
  });

const createEmbeddedFontCss = (fontUrl: string) => `
  @font-face {
    font-family: "${TEMPLATE_FONT_FAMILY}";
    src: url("${fontUrl}");
    font-weight: 1 1000;
    font-style: normal;
    font-display: block;
  }
  @font-face {
    font-family: "${TEMPLATE_FONT_FAMILY}";
    src: url("${fontUrl}");
    font-weight: 1 1000;
    font-style: italic;
    font-display: block;
  }
  svg, text, tspan {
    font-family: "${TEMPLATE_FONT_FAMILY}", sans-serif;
  }
`;

const renderSvgToPngBlob = async (svgText: string, scale = 2) => {
  const svgBlob = new Blob([svgText], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(svgBlob);
  try {
    const image = new Image();
    const loaded = new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("SVG 渲染失败，无法导出 PNG。"));
    });
    image.src = url;
    await loaded;

    const canvas = document.createElement("canvas");
    canvas.width = SVG_WIDTH * scale;
    canvas.height = SVG_HEIGHT * scale;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("当前浏览器无法创建 Canvas。");
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("PNG 编码失败。"));
      }, "image/png");
    });
  } finally {
    URL.revokeObjectURL(url);
  }
};

const blobToDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("文件读取失败，无法生成 PDF。"));
    reader.readAsDataURL(blob);
  });

const cloneCopyState = (copy: CopyState): CopyState => ({
  brand: copy.brand,
  family: copy.family,
  weights: copy.weights,
  languages: copy.languages,
  glyphLower: copy.glyphLower,
  glyphUpper: copy.glyphUpper,
  glyphNumbers: copy.glyphNumbers,
  largeGlyph: copy.largeGlyph,
  tagline1: copy.tagline1,
  tagline2: copy.tagline2,
  lifeTitle: copy.lifeTitle,
  lifeGlyph: copy.lifeGlyph,
  lifeAa: copy.lifeAa,
  lifeBody: copy.lifeBody,
  lifeNumbers: copy.lifeNumbers,
  specimenWeightsTitle: copy.specimenWeightsTitle,
  specimenLanguagesTitle: copy.specimenLanguagesTitle,
  specimenCapitalLabel: copy.specimenCapitalLabel,
  specimenUpperLine1: copy.specimenUpperLine1,
  specimenUpperLine2: copy.specimenUpperLine2,
  specimenUpperLine3: copy.specimenUpperLine3,
  specimenLowerLabel: copy.specimenLowerLabel,
  specimenLowerLine1: copy.specimenLowerLine1,
  specimenLowerLine2: copy.specimenLowerLine2,
  specimenSymbolLine: copy.specimenSymbolLine,
  specimenWeightLabel: copy.specimenWeightLabel,
  specimenWeightSample: copy.specimenWeightSample,
  boldParagraph: [...copy.boldParagraph],
  mediumParagraph: [...copy.mediumParagraph],
  regularParagraph: [...copy.regularParagraph],
  lightParagraph: [...copy.lightParagraph],
});

const cloneLayoutState = (layout: Record<ElementKey, ElementLayout>) =>
  Object.fromEntries(Object.entries(layout).map(([key, value]) => [key, { ...value }])) as Record<ElementKey, ElementLayout>;

const weightNameByValue = (value: number) => {
  const normalized = Math.round(value / 100) * 100;
  const names: Record<number, string> = {
    100: "Thin",
    200: "ExtraLight",
    300: "Light",
    400: "Regular",
    500: "Medium",
    600: "SemiBold",
    700: "Bold",
    800: "ExtraBold",
    900: "Black",
  };
  return names[normalized] || `${Math.round(value)}`;
};

const getLocalizedFontName = (name: any, fallback = "") => {
  if (!name) return fallback;
  if (typeof name === "string") return name;
  const preferred = name.en || name.zh || name["zh-Hans"] || name["zh-Hant"];
  return preferred || Object.values(name).find((item) => typeof item === "string") || fallback;
};

const getCoordinateValue = (coordinates: Record<string, unknown> | undefined, tag: string) => {
  if (!coordinates) return undefined;
  const direct = coordinates[tag] ?? coordinates[tag.toLowerCase()] ?? coordinates[tag.toUpperCase()];
  if (direct !== undefined) return Number(direct);
  const foundKey = Object.keys(coordinates).find((key) => key.toLowerCase() === tag.toLowerCase());
  return foundKey ? Number(coordinates[foundKey]) : undefined;
};

const getVariationSettings = (coordinates: Record<string, unknown> | undefined) => {
  if (!coordinates) return "";
  return Object.entries(coordinates)
    .map(([tag, rawValue]) => {
      const value = Number(rawValue);
      if (!Number.isFinite(value) || !/^[A-Za-z0-9]{4}$/.test(tag)) return null;
      return { tag, value };
    })
    .filter((item): item is { tag: string; value: number } => Boolean(item))
    .sort((a, b) => a.tag.localeCompare(b.tag))
    .map(({ tag, value }) => `"${tag}" ${Number(value.toFixed(3))}`)
    .join(", ");
};

const getVariationKey = (coordinates: Record<string, unknown> | undefined, weight: number) => {
  const settings = getVariationSettings(coordinates);
  return settings || `"wght" ${Math.round(weight)}`;
};

const getStyleSort = (coordinates: Record<string, unknown> | undefined, label: string) => {
  const ital = getCoordinateValue(coordinates, "ital");
  const slnt = getCoordinateValue(coordinates, "slnt");
  if (Number.isFinite(ital) && Number(ital) !== 0) return 1;
  if (Number.isFinite(slnt) && Number(slnt) !== 0) return 1;
  return /\bitalic\b/i.test(label) ? 1 : 0;
};

const getInstanceFontStyle = (coordinates: Record<string, unknown> | undefined, label: string): "normal" | "italic" =>
  getStyleSort(coordinates, label) > 0 ? "italic" : "normal";

const inferStaticWeight = (fontName: string): FontWeightOption => {
  const normalized = fontName.replace(/[\s_-]+/g, " ").toLowerCase();
  const fontStyle = /\bitalic\b/.test(normalized) ? "italic" : "normal";
  const candidates: FontWeightOption[] = [
    { label: "ExtraLight", value: 200, key: "static-200", fontStyle, sortStyle: fontStyle === "italic" ? 1 : 0 },
    { label: "ExtraBold", value: 800, key: "static-800", fontStyle, sortStyle: fontStyle === "italic" ? 1 : 0 },
    { label: "SemiBold", value: 600, key: "static-600", fontStyle, sortStyle: fontStyle === "italic" ? 1 : 0 },
    { label: "DemiBold", value: 600, key: "static-600-demi", fontStyle, sortStyle: fontStyle === "italic" ? 1 : 0 },
    { label: "Thin", value: 100, key: "static-100", fontStyle, sortStyle: fontStyle === "italic" ? 1 : 0 },
    { label: "Light", value: 300, key: "static-300", fontStyle, sortStyle: fontStyle === "italic" ? 1 : 0 },
    { label: "Regular", value: 400, key: "static-400", fontStyle, sortStyle: fontStyle === "italic" ? 1 : 0 },
    { label: "Normal", value: 400, key: "static-400-normal", fontStyle, sortStyle: fontStyle === "italic" ? 1 : 0 },
    { label: "Medium", value: 500, key: "static-500", fontStyle, sortStyle: fontStyle === "italic" ? 1 : 0 },
    { label: "Bold", value: 700, key: "static-700", fontStyle, sortStyle: fontStyle === "italic" ? 1 : 0 },
    { label: "Heavy", value: 900, key: "static-900-heavy", fontStyle, sortStyle: fontStyle === "italic" ? 1 : 0 },
    { label: "Black", value: 900, key: "static-900", fontStyle, sortStyle: fontStyle === "italic" ? 1 : 0 },
  ];
  return candidates.find((candidate) => normalized.includes(candidate.label.toLowerCase())) || { label: "Regular", value: 400, key: "static-400", fontStyle, sortStyle: fontStyle === "italic" ? 1 : 0 };
};

const selectDisplayWeights = (weights: FontWeightOption[]) => {
  if (weights.length <= 4) return [...weights].reverse();
  const lastIndex = weights.length - 1;
  const indexes = Array.from(
    new Set([0, Math.round(lastIndex / 3), Math.round((lastIndex * 2) / 3), lastIndex]),
  );
  return indexes.map((index) => weights[index]).slice(0, 4).reverse();
};

const isAlphabetFullySupported = (alphabet: string[], supportedChars: Set<number>) => {
  if (alphabet.length === 0) return false;
  return alphabet.every((char) => {
    for (let i = 0; i < char.length; i++) {
      const code = char.codePointAt(i);
      if (code === undefined || !supportedChars.has(code)) return false;
    }
    return true;
  });
};

const getFullySupportedLanguages = (supportedChars?: Set<number>) => {
  const supported = supportedChars || new Set<number>();
  const languages = new Set<string>();

  Object.entries(LANGUAGE_ALPHABETS).forEach(([langName, alphabet]) => {
    if (SPECIMEN_LANGUAGE_EXCLUSIONS.has(langName)) return;
    if (isAlphabetFullySupported(alphabet, supported)) languages.add(langName);
  });

  const big5Res = checkBig5Compliance(supported);
  if (big5Res.coverage * 100 >= 95) languages.add("繁体中文");

  const zhRes = checkChineseCompliance(supported);
  if (zhRes.details.gb2312Coverage * 100 >= 95) languages.add("简体中文");

  return Array.from(languages);
};

const formatSpecimenLanguages = (supportedLanguages: string[]) => {
  const supportedSet = new Set(supportedLanguages);
  const featured = SPECIMEN_PRIORITY_LANGUAGES.filter((language) => supportedSet.has(language));
  const ordered = [
    ...featured,
    ...supportedLanguages.filter((language) => !SPECIMEN_PRIORITY_LANGUAGES.includes(language)),
  ];
  const visible = ordered.slice(0, 4);
  const remainingCount = Math.max(0, ordered.length - visible.length);
  if (visible.length === 0) return "暂无完整支持语种";
  return `${visible.join("、")}${remainingCount > 0 ? `等 ${ordered.length} 种语言` : ""}`;
};

const getSpecimenWeightRows = (weights: FontWeightOption[]) => {
  const rows = weights;
  const startY = 310;
  const availableHeight = 690;
  const rowGap = rows.length > 1 ? Math.min(122, availableHeight / Math.max(1, rows.length - 1)) : 122;
  const sampleSize = clampNumber(rowGap * 0.55, 30, 68);
  return rows.map((weight, index) => ({
    ...weight,
    y: startY + index * rowGap,
    rowGap,
    sampleSize,
  }));
};

const paragraphSlots: ParagraphSlot[] = [
  { labelKey: "boldLabel", paragraphKey: "boldParagraph", y: 505 },
  { labelKey: "mediumLabel", paragraphKey: "mediumParagraph", y: 640 },
  { labelKey: "regularLabel", paragraphKey: "regularParagraph", y: 780 },
  { labelKey: "lightLabel", paragraphKey: "lightParagraph", y: 925 },
];

const defaultLayout = (): Record<ElementKey, ElementLayout> => ({
  brand: { x: 0, y: 0, width: 930, height: 132, letterSpacing: -2, lineHeight: 1.05, fontSize: 70, fontWeight: 900, color: "#ffffff" },
  family: { x: 0, y: 0, width: 0, height: 0, letterSpacing: -1.5, lineHeight: 1.2, fontSize: 72, fontWeight: 900, color: "#ffffff" },
  weights: { x: 0, y: 0, width: 520, height: 128, letterSpacing: 0, lineHeight: 1.08, fontSize: 29, fontWeight: 500, color: "#ffffff" },
  languages: { x: 0, y: 0, width: 0, height: 0, letterSpacing: 0, lineHeight: 1.2, fontSize: 29, fontWeight: 500, color: "#ffffff" },
  glyphLabel: { x: 0, y: 0, width: 0, height: 0, letterSpacing: 0, lineHeight: 1.2, fontSize: 22, fontWeight: 900, color: "#ff8f78" },
  weightLabel: { x: 0, y: 0, width: 0, height: 0, letterSpacing: 0, lineHeight: 1.2, fontSize: 29, fontWeight: 900, color: "#ffffff" },
  glyphLower: { x: 0, y: 0, width: 0, height: 0, letterSpacing: -1, lineHeight: 1.2, fontSize: 48, fontWeight: 900, color: "#ffffff" },
  glyphUpper: { x: 0, y: 0, width: 0, height: 0, letterSpacing: -1, lineHeight: 1.2, fontSize: 48, fontWeight: 900, color: "#ffffff" },
  glyphNumbers: { x: 0, y: 0, width: 0, height: 0, letterSpacing: -1, lineHeight: 1.2, fontSize: 48, fontWeight: 900, color: "#ffffff" },
  boldParagraph: { x: 0, y: 0, width: 850, height: 96, letterSpacing: -0.2, lineHeight: 1.22, fontSize: 18, fontWeight: 900, color: "#ffffff" },
  mediumParagraph: { x: 0, y: 0, width: 820, height: 96, letterSpacing: -0.2, lineHeight: 1.22, fontSize: 18, fontWeight: 700, color: "#ffffff" },
  regularParagraph: { x: 0, y: 0, width: 800, height: 94, letterSpacing: -0.2, lineHeight: 1.22, fontSize: 18, fontWeight: 500, color: "#ffffff" },
  lightParagraph: { x: 0, y: 0, width: 790, height: 92, letterSpacing: -0.2, lineHeight: 1.22, fontSize: 18, fontWeight: 300, color: "#ffffff" },
  boldLabel: { x: 0, y: 0, width: 0, height: 0, letterSpacing: 0, lineHeight: 1.18, fontSize: 22, fontWeight: 700, color: "#ff8f78" },
  mediumLabel: { x: 0, y: 0, width: 0, height: 0, letterSpacing: 0, lineHeight: 1.18, fontSize: 22, fontWeight: 700, color: "#ff8f78" },
  regularLabel: { x: 0, y: 0, width: 0, height: 0, letterSpacing: 0, lineHeight: 1.18, fontSize: 22, fontWeight: 700, color: "#ff8f78" },
  lightLabel: { x: 0, y: 0, width: 0, height: 0, letterSpacing: 0, lineHeight: 1.18, fontSize: 22, fontWeight: 700, color: "#ff8f78" },
  largeGlyph: { x: 0, y: 0, width: 850, height: 520, letterSpacing: -28, lineHeight: 1.2, fontSize: 600, fontWeight: 900, color: "#ff8f78" },
  decorDots: { x: 0, y: 0, width: 0, height: 0, letterSpacing: 0, lineHeight: 1.2, fontSize: 46, fontWeight: 400, color: "#ff8f78" },
  tagline1: { x: 0, y: 0, width: 780, height: 78, letterSpacing: -1, lineHeight: 1.2, fontSize: 60, fontWeight: 900, color: "#ffffff" },
  tagline2: { x: 0, y: 0, width: 780, height: 78, letterSpacing: -1, lineHeight: 1.2, fontSize: 60, fontWeight: 900, color: "#ffffff" },
  lifeTitle: { x: 0, y: 0, width: LIFE_TITLE_CARD.width, height: LIFE_TITLE_CARD.height, letterSpacing: 0, lineHeight: 1.05, fontSize: 110, fontWeight: 800, color: "#ffffff" },
  lifeGlyph: { x: 0, y: 0, width: LIFE_GLYPH_CARD.width, height: LIFE_GLYPH_CARD.height, letterSpacing: -18, lineHeight: 1.2, fontSize: 610, fontWeight: 600, color: "#ffffff" },
  lifeAa: { x: 0, y: 0, width: LIFE_AA_CARD.width, height: LIFE_AA_CARD.height, letterSpacing: -7, lineHeight: 1.2, fontSize: 175, fontWeight: 700, color: "#ffffff" },
  lifeBody: { x: 0, y: 0, width: LIFE_BODY_CARD.width - 90, height: LIFE_BODY_CARD.height - 92, letterSpacing: 0, lineHeight: 1.08, fontSize: 32, fontWeight: 700, color: "#ffffff" },
  lifeNumbers: { x: 0, y: 0, width: LIFE_NUMBERS_CARD.width, height: LIFE_NUMBERS_CARD.height, letterSpacing: -4, lineHeight: 1.2, fontSize: 152, fontWeight: 800, color: "#ffffff" },
  specimenWeightsTitle: { x: 0, y: 0, width: 86, height: 32, letterSpacing: 0, lineHeight: 1.1, fontSize: 26, fontWeight: 600, color: "#ffffff" },
  specimenLanguagesTitle: { x: 0, y: 0, width: 160, height: 32, letterSpacing: 0, lineHeight: 1.1, fontSize: 26, fontWeight: 600, color: "#ffffff" },
  specimenCapitalLabel: { x: 0, y: 0, width: 105, height: 24, letterSpacing: 0, lineHeight: 1.2, fontSize: 18, fontWeight: 500, color: SPECIMEN_BLUE },
  specimenUpperLine1: { x: 0, y: 0, width: 720, height: 112, letterSpacing: -4, lineHeight: 1.2, fontSize: 104, fontWeight: 400, color: "#000000" },
  specimenUpperLine2: { x: 0, y: 0, width: 700, height: 112, letterSpacing: -4, lineHeight: 1.2, fontSize: 104, fontWeight: 400, color: "#000000" },
  specimenUpperLine3: { x: 0, y: 0, width: 320, height: 112, letterSpacing: -4, lineHeight: 1.2, fontSize: 104, fontWeight: 400, color: "#000000" },
  specimenLowerLabel: { x: 0, y: 0, width: 115, height: 76, letterSpacing: 0, lineHeight: 1.18, fontSize: 18, fontWeight: 500, color: SPECIMEN_BLUE },
  specimenLowerLine1: { x: 0, y: 0, width: 720, height: 104, letterSpacing: -3, lineHeight: 1.2, fontSize: 96, fontWeight: 400, color: "#000000" },
  specimenLowerLine2: { x: 0, y: 0, width: 540, height: 104, letterSpacing: -3, lineHeight: 1.2, fontSize: 96, fontWeight: 400, color: "#000000" },
  specimenSymbolLine: { x: 0, y: 0, width: 650, height: 104, letterSpacing: -3, lineHeight: 1.2, fontSize: 96, fontWeight: 400, color: "#000000" },
  specimenWeightLabel: { x: 0, y: 0, width: 80, height: 26, letterSpacing: 0, lineHeight: 1.2, fontSize: 18, fontWeight: 500, color: SPECIMEN_BLUE },
  specimenWeightSample: { x: 0, y: 0, width: 900, height: 78, letterSpacing: -1.5, lineHeight: 1.2, fontSize: SPECIMEN_DEFAULT_WEIGHT_SAMPLE_FONT_SIZE, fontWeight: 400, color: "#000000" },
});

const applySpecimenLayoutDefaults = (current: Record<ElementKey, ElementLayout>) => ({
  ...current,
  brand: { ...current.brand, x: 0, y: 0, width: 760, height: 96, letterSpacing: -2, lineHeight: 1.05, fontSize: 82, fontWeight: 900, color: "#ffffff" },
  specimenWeightsTitle: { ...current.specimenWeightsTitle, x: 0, y: 0, width: 86, height: 32, fontSize: 26, fontWeight: 600, color: "#ffffff" },
  specimenLanguagesTitle: { ...current.specimenLanguagesTitle, x: 0, y: 0, width: 160, height: 32, fontSize: 26, fontWeight: 600, color: "#ffffff" },
  weights: { ...current.weights, x: 0, y: 0, width: 610, height: 34, letterSpacing: 0, lineHeight: 1.08, fontSize: 26, fontWeight: 600, color: "#ffffff" },
  languages: { ...current.languages, x: 0, y: 0, width: 650, height: 64, letterSpacing: 0, lineHeight: 1.12, fontSize: 26, fontWeight: 600, color: "#ffffff" },
  specimenCapitalLabel: { ...current.specimenCapitalLabel, x: 0, y: 0, width: 105, height: 24, fontSize: 18, fontWeight: 500, color: SPECIMEN_BLUE },
  specimenUpperLine1: { ...current.specimenUpperLine1, x: 0, y: 0, width: 720, height: 112, fontSize: 104, fontWeight: 400, color: "#000000" },
  specimenUpperLine2: { ...current.specimenUpperLine2, x: 0, y: 0, width: 700, height: 112, fontSize: 104, fontWeight: 400, color: "#000000" },
  specimenUpperLine3: { ...current.specimenUpperLine3, x: 0, y: 0, width: 320, height: 112, fontSize: 104, fontWeight: 400, color: "#000000" },
  specimenLowerLabel: { ...current.specimenLowerLabel, x: 0, y: 0, width: 115, height: 76, fontSize: 18, fontWeight: 500, color: SPECIMEN_BLUE },
  specimenLowerLine1: { ...current.specimenLowerLine1, x: 0, y: 0, width: 720, height: 104, fontSize: 96, fontWeight: 400, color: "#000000" },
  specimenLowerLine2: { ...current.specimenLowerLine2, x: 0, y: 0, width: 540, height: 104, fontSize: 96, fontWeight: 400, color: "#000000" },
  specimenSymbolLine: { ...current.specimenSymbolLine, x: 0, y: 0, width: 650, height: 104, fontSize: 96, fontWeight: 400, color: "#000000" },
  specimenWeightLabel: { ...current.specimenWeightLabel, x: 0, y: 0, width: 80, height: 26, fontSize: 18, fontWeight: 500, color: SPECIMEN_BLUE },
  specimenWeightSample: { ...current.specimenWeightSample, x: 0, y: 0, width: 820, height: 96, fontSize: SPECIMEN_DEFAULT_WEIGHT_SAMPLE_FONT_SIZE, fontWeight: 400, color: "#000000" },
});

const elementLabel: Record<ElementKey, string> = {
  brand: "字体名称",
  family: "字体名称",
  weights: "字重信息",
  languages: "语种信息",
  glyphLabel: "字形展示标签",
  weightLabel: "字重标签",
  glyphLower: "小写字母",
  glyphUpper: "大写字母",
  glyphNumbers: "数字符号",
  boldParagraph: "Display Bold 段落",
  mediumParagraph: "Display Medium 段落",
  regularParagraph: "Text Regular 段落",
  lightParagraph: "Text Light 段落",
  boldLabel: "Display Bold 标签",
  mediumLabel: "Display Medium 标签",
  regularLabel: "Text Regular 标签",
  lightLabel: "Text Light 标签",
  largeGlyph: "右侧大字形",
  decorDots: "右上圆点",
  tagline1: "标语第一行",
  tagline2: "标语第二行",
  lifeTitle: "生命力标题",
  lifeGlyph: "生命力大字",
  lifeAa: "生命力 Aa",
  lifeBody: "生命力正文",
  lifeNumbers: "生命力数字",
  specimenWeightsTitle: "字重标题",
  specimenLanguagesTitle: "支持文种标题",
  specimenCapitalLabel: "大写标签",
  specimenUpperLine1: "大写第一行",
  specimenUpperLine2: "大写第二行",
  specimenUpperLine3: "大写第三行",
  specimenLowerLabel: "小写数字标签",
  specimenLowerLine1: "小写第一行",
  specimenLowerLine2: "小写第二行",
  specimenSymbolLine: "数字符号",
  specimenWeightLabel: "字重标题样式",
  specimenWeightSample: "字重示例文本",
};

const templateElements: Record<TemplateId, ElementKey[]> = {
  technology: [
    "brand",
    "weightLabel",
    "weights",
    "glyphLabel",
    "glyphLower",
    "glyphUpper",
    "glyphNumbers",
    "boldLabel",
    "boldParagraph",
    "mediumLabel",
    "mediumParagraph",
    "regularLabel",
    "regularParagraph",
    "lightLabel",
    "lightParagraph",
    "largeGlyph",
    "tagline1",
    "tagline2",
  ],
  life: ["lifeTitle", "lifeGlyph", "lifeAa", "lifeBody", "lifeNumbers"],
  specimen: [
    "brand",
    "specimenWeightsTitle",
    "weights",
    "specimenLanguagesTitle",
    "languages",
    "specimenCapitalLabel",
    "specimenUpperLine1",
    "specimenUpperLine2",
    "specimenUpperLine3",
    "specimenLowerLabel",
    "specimenLowerLine1",
    "specimenLowerLine2",
    "specimenSymbolLine",
    "specimenWeightLabel",
    "specimenWeightSample",
  ],
};

export default function QuickTypesetting({ fontData }: QuickTypesettingProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const textEditorRef = useRef<HTMLDivElement | null>(null);
  const measureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const undoStackRef = useRef<EditorSnapshot[]>([]);
  const redoStackRef = useRef<EditorSnapshot[]>([]);
  const dragRef = useRef<{
    id: SelectedId;
    startClientX: number;
    startClientY: number;
    startPositions: Array<{ id: SelectedId; x: number; y: number }>;
    lockAxis: "x" | "y" | null;
  } | null>(null);
  const resizeRef = useRef<{
    handle: ResizeHandle;
    startClientX: number;
    startClientY: number;
    startItems: Array<{
      id: SelectedId;
      startLayout: ElementLayout;
      startBox: SelectionBox;
    }>;
  } | null>(null);
  const marqueeRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
  } | null>(null);
  const [fontDataUrl, setFontDataUrl] = useState("");
  const [activeTemplate, setActiveTemplate] = useState<TemplateId>("technology");
  const [technologyPaletteId, setTechnologyPaletteId] = useState(technologyPalettes[0].id);
  const [lifePaletteId, setLifePaletteId] = useState(lifePalettes[0].id);
  const [specimenPaletteId, setSpecimenPaletteId] = useState(specimenPalettes[0].id);
  const [busyExportAction, setBusyExportAction] = useState<"png" | "svg" | "pdf" | "pptx" | "copy" | null>(null);
  const [copiedSvg, setCopiedSvg] = useState(false);
  const [status, setStatus] = useState("已生成 16:9 样张模板，可点击选中、拖动模块并双击文字编辑。");
  const [error, setError] = useState<string | null>(null);
  const [selectedElement, setSelectedElement] = useState<SelectedId>("brand");
  const [selectedElements, setSelectedElements] = useState<Set<SelectedId>>(() => new Set(["brand"]));
  const [hoveredElement, setHoveredElement] = useState<SelectedId | null>(null);
  const [selectionBoxes, setSelectionBoxes] = useState<SelectionBox[]>([]);
  const [marqueeRect, setMarqueeRect] = useState<MarqueeRect | null>(null);
  const [inlineEditor, setInlineEditor] = useState<InlineEditorState | null>(null);
  const [numericDrafts, setNumericDrafts] = useState<Partial<Record<NumericLayoutField, string>>>({});
  const [deletedElements, setDeletedElements] = useState<Set<ElementKey>>(() => new Set());
  const [layout, setLayout] = useState<Record<ElementKey, ElementLayout>>(() => defaultLayout());
  const [customTextLayers, setCustomTextLayers] = useState<CustomTextLayer[]>([]);
  const [copy, setCopy] = useState<CopyState>(() => ({
    brand: fontData.fontName.replace(/\.(ttf|otf)$/i, ""),
    family: fontData.fontName.replace(/\.(ttf|otf)$/i, ""),
    weights: "Light / Regular / Medium / Bold",
    languages: "拉丁扩展",
    glyphLower: "abcdefghijklmnopqrstuvwxyz",
    glyphUpper: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
    glyphNumbers: "XYZ 0123456789 !?*#()",
    largeGlyph: "Qa",
    tagline1: "9th Generation Technology",
    tagline2: "with Enhanced Bass",
    lifeTitle: fontData.fontName.replace(/\.(ttf|otf)$/i, ""),
    lifeGlyph: "迟",
    lifeAa: "Aa",
    lifeBody:
      "ColorOS is the operating system for\nOPPO (including One Plus) smart terminals.\nAs a human-centred intelligent\ncross-end system. It is committed to bringing\nusers the ultimate experience of smoothness,\nsecurity, intelligence and efficiency.",
    lifeNumbers: "0123456789",
    specimenWeightsTitle: "字重：",
    specimenLanguagesTitle: "支持文种：",
  specimenCapitalLabel: "Capital letter",
    specimenUpperLine1: "ABCDEFGHIJKL",
    specimenUpperLine2: "MNOPQRSTUV",
    specimenUpperLine3: "WXYZ",
    specimenLowerLabel: "Lowercase\nletter, number\n&symbol",
    specimenLowerLine1: "abcdefghijklmno",
    specimenLowerLine2: "pqrstuvwxyz",
  specimenSymbolLine: "1234567890,.;:!?",
  specimenWeightLabel: "Regular",
  specimenWeightSample: "破壁前行 PODpod 0124679 @%&",
    boldParagraph: [paragraphText],
    mediumParagraph: [paragraphText],
    regularParagraph: [paragraphText],
    lightParagraph: [paragraphText],
  }));

  const clearSelection = useCallback(() => {
    setSelectedElements(new Set());
    setHoveredElement(null);
    setInlineEditor(null);
  }, []);

  useEffect(() => {
    const handlePagePointerDown = (event: globalThis.PointerEvent) => {
      if (event.button !== 0) return;
      const target = event.target as Element | null;
      if (!target) return;
      if (target.closest("svg, [data-editor-id], [data-editor-ui]")) return;
      if (target.closest("button, input, select, textarea, a, [contenteditable='true']")) return;
      clearSelection();
    };

    document.addEventListener("pointerdown", handlePagePointerDown, true);
    return () => document.removeEventListener("pointerdown", handlePagePointerDown, true);
  }, [clearSelection]);
  const currentTechnologyPalette = useMemo(
    () => technologyPalettes.find((palette) => palette.id === technologyPaletteId) || technologyPalettes[0],
    [technologyPaletteId],
  );
  const currentLifePalette = useMemo(
    () => lifePalettes.find((palette) => palette.id === lifePaletteId) || lifePalettes[0],
    [lifePaletteId],
  );
  const currentSpecimenPalette = useMemo(
    () => specimenPalettes.find((palette) => palette.id === specimenPaletteId) || specimenPalettes[0],
    [specimenPaletteId],
  );

  const createSnapshot = useCallback(
    (): EditorSnapshot => ({
      copy: cloneCopyState(copy),
      layout: cloneLayoutState(layout),
      customTextLayers: customTextLayers.map((layer) => ({ ...layer })),
      deletedElements: Array.from(deletedElements),
      selectedElement,
      selectedElements: Array.from(selectedElements),
      activeTemplate,
    }),
    [activeTemplate, copy, customTextLayers, deletedElements, layout, selectedElement, selectedElements],
  );

  const restoreSnapshot = useCallback((snapshot: EditorSnapshot) => {
    setCopy(cloneCopyState(snapshot.copy));
    setLayout(cloneLayoutState(snapshot.layout));
    setCustomTextLayers(snapshot.customTextLayers.map((layer) => ({ ...layer })));
    setDeletedElements(new Set(snapshot.deletedElements));
    setSelectedElement(snapshot.selectedElement);
    setSelectedElements(new Set(snapshot.selectedElements));
    setActiveTemplate(snapshot.activeTemplate);
    setInlineEditor(null);
  }, []);

  const pushHistory = useCallback(() => {
    undoStackRef.current.push(createSnapshot());
    if (undoStackRef.current.length > 80) undoStackRef.current.shift();
    redoStackRef.current = [];
  }, [createSnapshot]);

  const undo = useCallback(() => {
    const snapshot = undoStackRef.current.pop();
    if (!snapshot) return;
    redoStackRef.current.push(createSnapshot());
    restoreSnapshot(snapshot);
    setStatus("已撤销。");
  }, [createSnapshot, restoreSnapshot]);

  const redo = useCallback(() => {
    const snapshot = redoStackRef.current.pop();
    if (!snapshot) return;
    undoStackRef.current.push(createSnapshot());
    restoreSnapshot(snapshot);
    setStatus("已复原。");
  }, [createSnapshot, restoreSnapshot]);

  useEffect(() => {
    let cancelled = false;
    if (!fontData.buffer) {
      setFontDataUrl("");
      return;
    }

    readBufferAsDataUrl(fontData.buffer)
      .then((url) => {
        if (!cancelled) setFontDataUrl(url);
      })
      .catch((readError: Error) => {
        if (!cancelled) setError(readError.message);
      });

    return () => {
      cancelled = true;
    };
  }, [fontData.buffer]);

  const getElementBoxes = useCallback(
    (targetIds?: SelectedId[]) => {
      if (!svgRef.current) return [];
      const nodes = Array.from(svgRef.current.querySelectorAll("[data-editor-id]")) as SVGGElement[];
      const targetIdSet = targetIds ? new Set(targetIds) : null;
      const svgRect = svgRef.current.getBoundingClientRect();
      const scaleX = SVG_WIDTH / svgRect.width;
      const scaleY = SVG_HEIGHT / svgRect.height;
      return nodes
        .map((node) => {
          const id = node.dataset.editorId as SelectedId | undefined;
          if (!id || (targetIdSet && !targetIdSet.has(id))) return null;
          const rect = node.getBoundingClientRect();
          const currentLayout = getLayoutById(id);
          const measuredWidth = rect.width * scaleX;
          const measuredHeight = rect.height * scaleY;
          const useMeasuredBox = isSpecimenWeightRowId(id) || isSpecimenLeftSampleId(id) || isSpecimenTopInfoId(id);
          return {
            id,
            x: (rect.left - svgRect.left) * scaleX,
            y: (rect.top - svgRect.top) * scaleY,
            width: useMeasuredBox ? measuredWidth : currentLayout?.width ? currentLayout.width : measuredWidth,
            height: useMeasuredBox ? measuredHeight : currentLayout?.height ? currentLayout.height : measuredHeight,
          };
        })
        .filter(Boolean) as SelectionBox[];
    },
    [customTextLayers, layout],
  );

  useEffect(() => {
    if (!svgRef.current) return;
    const ids = Array.from(new Set([...Array.from(selectedElements), ...(hoveredElement ? [hoveredElement] : [])]));
    setSelectionBoxes(getElementBoxes(ids));
  }, [copy, deletedElements, getElementBoxes, hoveredElement, selectedElements]);

  const fontFaceCss = useMemo(() => {
    if (!fontDataUrl) return "";
    return createEmbeddedFontCss(fontDataUrl);
  }, [fontDataUrl]);

  const fontWeightOptions = useMemo<FontWeightOption[]>(() => {
    const fallback = [inferStaticWeight(fontData.fontName)];

    if (!fontData.buffer) return fallback;

    try {
      const parsedFont = opentype.parse(fontData.buffer);
      const instances = (parsedFont.tables as any)?.fvar?.instances;
      if (!Array.isArray(instances)) return fallback;

      const options = instances
        .map((instance: any) => {
          const coordinates = instance.coordinates as Record<string, unknown> | undefined;
          const value = getCoordinateValue(coordinates, "wght");
          if (!Number.isFinite(value)) return null;
          const name = getLocalizedFontName(instance.name, "");
          const label = String(name || weightNameByValue(value));
          const variationSettings = getVariationSettings(coordinates);
          const fontStyle = getInstanceFontStyle(coordinates, label);
          return {
            label,
            value: Math.round(value),
            key: getVariationKey(coordinates, value),
            variationSettings,
            fontStyle,
            sortStyle: fontStyle === "italic" ? 1 : 0,
          };
        })
        .filter(Boolean) as FontWeightOption[];

      const unique = Array.from(new Map(options.map((option) => [option.key, option])).values()).sort((a, b) => {
        if (a.value !== b.value) return a.value - b.value;
        if (a.sortStyle !== b.sortStyle) return a.sortStyle - b.sortStyle;
        return a.label.localeCompare(b.label);
      });
      return unique.length > 0 ? unique : fallback;
    } catch {
      return fallback;
    }
  }, [fontData.buffer, fontData.fontName]);
  const displayWeights = useMemo(() => selectDisplayWeights(fontWeightOptions), [fontWeightOptions]);
  const supportedLanguages = useMemo(() => getFullySupportedLanguages(fontData.supportedChars), [fontData.supportedChars]);
  const specimenLanguageText = useMemo(() => formatSpecimenLanguages(supportedLanguages), [supportedLanguages]);
  const specimenWeightRows = useMemo(() => getSpecimenWeightRows(fontWeightOptions), [fontWeightOptions]);
  const weightSupportText = useMemo(() => fontWeightOptions.map((weight) => weight.label).join(" / "), [fontWeightOptions]);

  useEffect(() => {
    const fontName = fontData.fontName.replace(/\.(ttf|otf)$/i, "");
    setCopy((current) => ({
      ...current,
      brand: fontName,
      family: fontName,
      weights: weightSupportText,
      languages: specimenLanguageText,
      largeGlyph: "Qa",
      lifeTitle: fontName,
    }));
  }, [fontData.fontName, specimenLanguageText, weightSupportText]);

  useEffect(() => {
    const nextWeights = displayWeights;
    const slotKeys: ParagraphSlot[] = paragraphSlots;
    setLayout((current) => {
      const next = { ...current };
      slotKeys.forEach((slot, index) => {
        const weight = nextWeights[index];
        if (!weight) return;
        next[slot.labelKey] = {
          ...next[slot.labelKey],
          fontWeight: weight.value,
          fontVariationSettings: weight.variationSettings,
          fontStyle: weight.fontStyle,
        };
        next[slot.paragraphKey] = {
          ...next[slot.paragraphKey],
          fontWeight: weight.value,
          fontVariationSettings: weight.variationSettings,
          fontStyle: weight.fontStyle,
        };
      });
      return next;
    });
  }, [displayWeights]);

  const previewFontFamily = `"${TEMPLATE_FONT_FAMILY}", "${fontData.fontFamilyCSS}", Arial, sans-serif`;
  const fileBase = `${sanitizeFilename(fontData.fontName)}_样张模板_${timestamp()}`;
  const variationTextStyle = (settings?: string, fontStyle?: string) => ({
    ...(settings ? { fontVariationSettings: settings } : {}),
    ...(fontStyle && fontStyle !== "normal" ? { fontStyle } : {}),
  });
  const layoutTextStyle = (currentLayout: ElementLayout) =>
    variationTextStyle(currentLayout.fontVariationSettings, currentLayout.fontStyle);

  const measureTextWidth = useCallback(
    (text: string, currentLayout: ElementLayout) => {
      if (!text) return 0;
      if (typeof document === "undefined") {
        return estimateFallbackTextWidth(text, currentLayout.fontSize, currentLayout.letterSpacing);
      }
      if (!measureCanvasRef.current) measureCanvasRef.current = document.createElement("canvas");
      const canvas = measureCanvasRef.current;
      const ctx = canvas.getContext("2d");
      if (!ctx) return estimateFallbackTextWidth(text, currentLayout.fontSize, currentLayout.letterSpacing);
      ctx.font = `${currentLayout.fontWeight} ${currentLayout.fontSize}px ${previewFontFamily}`;
      return ctx.measureText(text).width + Math.max(0, Array.from(text).length - 1) * currentLayout.letterSpacing;
    },
    [previewFontFamily],
  );

  const specimenWeightsLineCount = useMemo(
    () => Math.max(1, wrapTextToWidth(copy.weights, layout.weights, measureTextWidth).length),
    [copy.weights, layout.weights, measureTextWidth],
  );
  const specimenLanguagesYOffset = useMemo(
    () => Math.max(0, (specimenWeightsLineCount - 1) * layout.weights.fontSize * layout.weights.lineHeight),
    [layout.weights.fontSize, layout.weights.lineHeight, specimenWeightsLineCount],
  );

  useEffect(() => {
    if (activeTemplate !== "specimen") return;
    const textByKey: Partial<Record<ElementKey, string>> = {
      brand: shortenFontDisplayName(copy.brand),
      specimenWeightsTitle: copy.specimenWeightsTitle,
      weights: copy.weights,
      specimenLanguagesTitle: copy.specimenLanguagesTitle,
      languages: copy.languages,
      specimenCapitalLabel: copy.specimenCapitalLabel,
      specimenUpperLine1: copy.specimenUpperLine1,
      specimenUpperLine2: copy.specimenUpperLine2,
      specimenUpperLine3: copy.specimenUpperLine3,
      specimenLowerLabel: copy.specimenLowerLabel,
      specimenLowerLine1: copy.specimenLowerLine1,
      specimenLowerLine2: copy.specimenLowerLine2,
      specimenSymbolLine: copy.specimenSymbolLine,
      specimenWeightSample: copy.specimenWeightSample,
    };
    setLayout((current) => {
      let changed = false;
      const next = { ...current };
      Object.entries(textByKey).forEach(([key, value]) => {
        const layoutKey = key as ElementKey;
        const currentLayout = current[layoutKey];
        if (!currentLayout || value === undefined) return;
        const neededHeight = Math.ceil(autoTextHeight(value, currentLayout, measureTextWidth));
        if (neededHeight > currentLayout.height) {
          next[layoutKey] = { ...currentLayout, height: neededHeight };
          changed = true;
        }
      });
      return changed ? next : current;
    });
  }, [
    activeTemplate,
    copy.brand,
    copy.languages,
    copy.specimenLanguagesTitle,
    copy.specimenCapitalLabel,
    copy.specimenLowerLabel,
    copy.specimenLowerLine1,
    copy.specimenLowerLine2,
    copy.specimenSymbolLine,
    copy.specimenUpperLine1,
    copy.specimenUpperLine2,
    copy.specimenUpperLine3,
    copy.specimenWeightSample,
    copy.specimenWeightsTitle,
    copy.weights,
    measureTextWidth,
  ]);

  const serializeSvg = async (options: { mergeWrappedText?: boolean } = {}) => {
    if (!svgRef.current) throw new Error("没有找到当前 SVG 样张。");
    const embeddedFontUrl = fontDataUrl || (fontData.buffer ? await readBufferAsDataUrl(fontData.buffer) : "");
    const clone = svgRef.current.cloneNode(true) as SVGSVGElement;
    clone.querySelectorAll("[data-editor-ui]").forEach((node) => node.remove());
    clone.querySelectorAll("[data-editor-id]").forEach((node) => node.removeAttribute("style"));
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    clone.setAttribute("width", `${SVG_WIDTH}`);
    clone.setAttribute("height", `${SVG_HEIGHT}`);
    clone.setAttribute("font-family", TEMPLATE_FONT_FAMILY);
    clone.querySelectorAll("text,tspan").forEach((node) => {
      node.setAttribute("font-family", TEMPLATE_FONT_FAMILY);
    });
    if (options.mergeWrappedText !== false) {
      clone.querySelectorAll("[data-editor-id]").forEach((node) => {
        const id = node.getAttribute("data-editor-id") as SelectedId | null;
        if (!id) return;
        const textNode = node.querySelector("text");
        if (!textNode || textNode.querySelectorAll("tspan").length === 0) return;
        const currentLayout = getLayoutById(id);
        if (!currentLayout) return;

        const originalText = isCustomSelected(id)
          ? customTextLayers.find((layer) => layer.id === customLayerId(id))?.text
          : id in copy
            ? Array.isArray(copy[id as keyof CopyState])
              ? (copy[id as ParagraphKey] as string[]).join(" ")
              : (copy[id as TextKey] as string)
            : textNode.textContent || "";
        if (!originalText) return;

        const textX = Number(textNode.getAttribute("x") || 0);
        const wrappedLines = isSingleLineSpecimenText(id) ? [originalText] : getTextLinesForLayout(currentLayout, originalText);
        while (textNode.firstChild) textNode.removeChild(textNode.firstChild);
        textNode.setAttribute("xml:space", "preserve");
        textNode.setAttribute("data-export-text-mode", "wrapped-text");
        wrappedLines.forEach((line, index) => {
          const tspan = document.createElementNS("http://www.w3.org/2000/svg", "tspan");
          tspan.setAttribute("x", `${textX}`);
          tspan.setAttribute("dy", index === 0 ? "0" : `${currentLayout.fontSize * currentLayout.lineHeight}`);
          tspan.setAttribute("font-family", TEMPLATE_FONT_FAMILY);
          tspan.textContent = line || " ";
          textNode.appendChild(tspan);
        });
      });
    }
    let defs = clone.querySelector("defs");
    if (!defs) {
      defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
      clone.prepend(defs);
    }
    let style = defs.querySelector("style[data-export-font]");
    if (!style) {
      style = document.createElementNS("http://www.w3.org/2000/svg", "style");
      style.setAttribute("data-export-font", "true");
      defs.prepend(style);
    }
    style.textContent = embeddedFontUrl ? createEmbeddedFontCss(embeddedFontUrl) : "";
    return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(clone)}`;
  };

  const selectAndEditInline = (id: SelectedId) => {
    setSelectedElement(id);
    setSelectedElements(new Set([id]));
    window.requestAnimationFrame(() => {
      if (!svgRef.current) return;
      const nodes = Array.from(svgRef.current.querySelectorAll("[data-editor-id]")) as SVGGElement[];
      const target = nodes.find((node) => node.dataset.editorId === id);
      if (!target) return;
      const targetRect = target.getBoundingClientRect();
      const svgRect = svgRef.current.getBoundingClientRect();
      const scaleX = SVG_WIDTH / svgRect.width;
      const scaleY = SVG_HEIGHT / svgRect.height;
      const currentLayout = getLayoutById(id);
      const measuredWidth = targetRect.width * scaleX;
      const measuredHeight = targetRect.height * scaleY;
      const isSingleLineSpecimen = isSingleLineSpecimenText(id);
      const useMeasuredBox = isSpecimenWeightRowId(id) || isSpecimenLeftSampleId(id) || isSpecimenTopInfoId(id);
      setInlineEditor({
        id,
        x: Math.max(0, (targetRect.left - svgRect.left) * scaleX),
        y: Math.max(0, (targetRect.top - svgRect.top) * scaleY),
        width: Math.max(80, isSingleLineSpecimen ? SVG_WIDTH - Math.max(0, (targetRect.left - svgRect.left) * scaleX) : useMeasuredBox ? measuredWidth : currentLayout?.width || measuredWidth),
        height: Math.max(24, useMeasuredBox ? measuredHeight : currentLayout?.height || measuredHeight),
      });
    });
  };

  const isCustomSelected = (id: SelectedId): id is `custom:${string}` => id.startsWith("custom:");
  const isSpecimenWeightRowId = (id: SelectedId): id is SpecimenWeightRowId => /^specimenWeight(?:Label|Sample):\d+$/.test(id);
  const isSpecimenWeightSampleRowId = (id: SelectedId): id is `specimenWeightSample:${number}` => /^specimenWeightSample:\d+$/.test(id);
  const isSpecimenLeftSampleId = (id: SelectedId) =>
    id === "specimenUpperLine1" ||
    id === "specimenUpperLine2" ||
    id === "specimenUpperLine3" ||
    id === "specimenLowerLine1" ||
    id === "specimenLowerLine2" ||
    id === "specimenSymbolLine";
  const isSpecimenTopInfoId = (id: SelectedId) =>
    id === "specimenWeightsTitle" || id === "weights" || id === "specimenLanguagesTitle" || id === "languages";
  const isSingleLineSpecimenText = (id: SelectedId) =>
    isSpecimenWeightSampleRowId(id) ||
    isSpecimenLeftSampleId(id) ||
    id === "specimenWeightsTitle" ||
    id === "specimenLanguagesTitle";
  const specimenWeightBaseKey = (id: SpecimenWeightRowId): "specimenWeightLabel" | "specimenWeightSample" =>
    id.startsWith("specimenWeightLabel:") ? "specimenWeightLabel" : "specimenWeightSample";
  const layoutKeyForId = (id: SelectedId): ElementKey | null =>
    isCustomSelected(id) ? null : isSpecimenWeightRowId(id) ? specimenWeightBaseKey(id) : id;
  const customLayerId = (id: SelectedId) => (isCustomSelected(id) ? id.slice("custom:".length) : "");
  const specimenWeightRowIndex = (id: SelectedId) => {
    if (!isSpecimenWeightRowId(id)) return -1;
    const index = Number(id.split(":")[1]);
    return Number.isFinite(index) ? index : -1;
  };
  const getLayoutById = (id: SelectedId): ElementLayout | CustomTextLayer | undefined => {
    if (isCustomSelected(id)) return customTextLayers.find((layer) => layer.id === customLayerId(id));
    const layoutKey = layoutKeyForId(id);
    if (!layoutKey) return undefined;
    const base = layout[layoutKey];
    if (isSpecimenWeightSampleRowId(id)) {
      const weight = specimenWeightRows[specimenWeightRowIndex(id)];
      const shouldUseUserSize =
        specimenWeightRows.length === 1 || base.fontSize !== SPECIMEN_DEFAULT_WEIGHT_SAMPLE_FONT_SIZE;
      return weight
        ? {
            ...base,
            fontSize: shouldUseUserSize ? base.fontSize : weight.sampleSize,
            fontWeight: weight.value,
            fontVariationSettings: weight.variationSettings,
            fontStyle: weight.fontStyle,
          }
        : base;
    }
    if (id.startsWith("specimenWeightLabel:")) {
      const weight = specimenWeightRows[specimenWeightRowIndex(id)];
      return weight
        ? {
            ...base,
            fontWeight: layout.specimenWeightLabel.fontWeight,
            fontVariationSettings: weight.variationSettings,
            fontStyle: weight.fontStyle,
          }
        : base;
    }
    return base;
  };

  const selectedLayout = getLayoutById(selectedElement);
  const selectedIds = Array.from(selectedElements as Set<SelectedId>).filter((id) => getLayoutById(id));
  const selectedPropertyIds = selectedIds.length > 0 ? selectedIds : selectedLayout ? [selectedElement] : [];

  const getMixedLayoutValue = (field: keyof ElementLayout) => {
    const values = selectedPropertyIds.map((id) => getLayoutById(id)?.[field]).filter((value) => value !== undefined);
    if (values.length === 0) return { value: undefined, mixed: false };
    const first = values[0];
    return {
      value: first,
      mixed: values.some((value) => value !== first),
    };
  };

  const getMixedBoxValue = (axis: "x" | "y") => {
    const values = selectedPropertyIds
      .map((id) => selectionBoxes.find((box) => box.id === id)?.[axis])
      .filter((value): value is number => value !== undefined);
    if (values.length === 0) return { value: undefined, mixed: false };
    const first = Math.round(values[0]);
    return {
      value: first,
      mixed: values.some((value) => Math.round(value) !== first),
    };
  };

  const updateLayoutValues = (
    ids: SelectedId[],
    field: keyof ElementLayout,
    value: number | string,
    options?: { push?: boolean },
  ) => {
    const targetIds = Array.from(new Set(ids)).filter((id) => getLayoutById(id));
    if (targetIds.length === 0) return;
    if (options?.push !== false) pushHistory();
    const normalizedValue = field === "fontSize" && typeof value === "number" ? Math.round(value) : value;
    const anchorBoxes: Map<SelectedId, { x: number; y: number }> | null =
      field === "fontSize" && typeof normalizedValue === "number" && Number.isFinite(normalizedValue)
        ? new Map(getElementBoxes(targetIds).map((box) => [box.id, { x: box.x, y: box.y }]))
        : null;
    const customIds = new Set(targetIds.filter(isCustomSelected).map(customLayerId));
    const elementIds = Array.from(
      new Set(targetIds.filter((id) => !isCustomSelected(id)).map((id) => layoutKeyForId(id)).filter(Boolean) as ElementKey[]),
    );

    if (customIds.size > 0) {
      setCustomTextLayers((current) =>
        current.map((layer) =>
          customIds.has(layer.id)
            ? {
                ...layer,
                [field]: typeof normalizedValue === "number" ? (Number.isFinite(normalizedValue) ? normalizedValue : layer[field]) : normalizedValue,
              }
            : layer,
        ),
      );
    }

    if (elementIds.length > 0) {
      setLayout((current) => ({
        ...current,
        ...Object.fromEntries(
          elementIds.map((id) => [
            id,
            {
              ...current[id],
              [field]: typeof normalizedValue === "number" ? (Number.isFinite(normalizedValue) ? normalizedValue : current[id][field]) : normalizedValue,
            },
          ]),
        ),
      }));
    }

    if (anchorBoxes && anchorBoxes.size > 0) {
      window.requestAnimationFrame(() => {
        const nextBoxes = getElementBoxes(targetIds);
        const deltas = nextBoxes
          .map((box) => {
            const anchor = anchorBoxes.get(box.id);
            if (!anchor) return null;
            return {
              id: box.id,
              dx: Math.round(anchor.x - box.x),
              dy: Math.round(anchor.y - box.y),
            };
          })
          .filter((delta): delta is { id: SelectedId; dx: number; dy: number } => Boolean(delta && (delta.dx || delta.dy)));
        if (deltas.length === 0) return;

        const customDeltas = new Map<string, { id: SelectedId; dx: number; dy: number }>(
          deltas.filter((item) => isCustomSelected(item.id)).map((item) => [customLayerId(item.id), item]),
        );
        const elementDeltas = new Map<ElementKey, { id: ElementKey; dx: number; dy: number }>(
          deltas
            .filter((item) => !isCustomSelected(item.id))
            .map((item) => {
              const id = layoutKeyForId(item.id);
              return id ? { id, dx: item.dx, dy: item.dy } : null;
            })
            .filter(Boolean)
            .map((item) => [item!.id, item!]),
        );

        if (customDeltas.size > 0) {
          setCustomTextLayers((current) =>
            current.map((layer) => {
              const delta = customDeltas.get(layer.id);
              return delta ? { ...layer, x: layer.x + delta.dx, y: layer.y + delta.dy } : layer;
            }),
          );
        }

        if (elementDeltas.size > 0) {
          setLayout((current) => ({
            ...current,
            ...Object.fromEntries(
              Array.from(elementDeltas.entries()).map(([id, delta]) => [
                id,
                {
                  ...current[id],
                  x: current[id].x + delta.dx,
                  y: current[id].y + delta.dy,
                },
              ]),
            ),
          }));
        }
      });
    }
  };

  const updateSelectedLayoutValue = (field: keyof ElementLayout, value: number | string, options?: { push?: boolean }) => {
    updateLayoutValues(selectedPropertyIds, field, value, options);
  };

  const updateLayoutValue = (
    id: SelectedId,
    field: keyof ElementLayout,
    value: number | string,
    options?: { push?: boolean },
  ) => {
    updateLayoutValues([id], field, value, options);
  };

  const scrubLayoutValue = (
    event: PointerEvent<HTMLButtonElement>,
    field: NumericLayoutField,
    options?: { min?: number; max?: number; step?: number; precision?: number },
  ) => {
    if (selectedPropertyIds.length === 0 || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();

    const startX = event.clientX;
    const mixedValue = getMixedLayoutValue(field);
    const startValue = Number(mixedValue.value ?? selectedLayout?.[field]);
    if (!Number.isFinite(startValue)) return;
    const step = options?.step ?? 1;
    const precision = options?.precision ?? (step < 1 ? 2 : 0);
    let moved = false;

    pushHistory();
    document.body.style.cursor = "ew-resize";
    document.body.style.userSelect = "none";

    const clampValue = (value: number) => {
      const min = options?.min ?? Number.NEGATIVE_INFINITY;
      const max = options?.max ?? Number.POSITIVE_INFINITY;
      return Math.min(max, Math.max(min, value));
    };

    const handlePointerMove = (moveEvent: globalThis.PointerEvent) => {
      const delta = moveEvent.clientX - startX;
      if (Math.abs(delta) > 1) moved = true;
      const speed = moveEvent.shiftKey ? 10 : moveEvent.altKey ? 0.1 : 1;
      const next = clampValue(startValue + delta * step * speed);
      const rounded = Number(next.toFixed(precision));
      updateSelectedLayoutValue(field, rounded, { push: false });
    };

    const handlePointerUp = () => {
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      if (!moved) updateSelectedLayoutValue(field, startValue, { push: false });
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp, { once: true });
  };

  const updateAbsoluteCoordinate = (axis: "x" | "y", value: number, options?: { push?: boolean }) => {
    if (selectedPropertyIds.length === 0 || !Number.isFinite(value)) return;
    const target = Math.round(value);
    const updates = selectedPropertyIds
      .map((id) => {
        const currentLayout = getLayoutById(id);
        const box = selectionBoxes.find((item) => item.id === id);
        if (!currentLayout || !box) return null;
        const current = axis === "x" ? box.x : box.y;
        return { id, value: currentLayout[axis] + target - current };
      })
      .filter(Boolean) as Array<{ id: SelectedId; value: number }>;
    if (updates.length === 0) return;
    if (options?.push !== false) pushHistory();
    updates.forEach((update) => updateLayoutValue(update.id, axis, update.value, { push: false }));
  };

  const scrubAbsoluteCoordinate = (event: PointerEvent<HTMLButtonElement>, axis: "x" | "y") => {
    const mixedValue = getMixedBoxValue(axis);
    if (mixedValue.value === undefined || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();

    const startX = event.clientX;
    const startValue = mixedValue.value;
    let moved = false;
    pushHistory();
    document.body.style.cursor = "ew-resize";
    document.body.style.userSelect = "none";

    const handlePointerMove = (moveEvent: globalThis.PointerEvent) => {
      const delta = moveEvent.clientX - startX;
      if (Math.abs(delta) > 1) moved = true;
      const speed = moveEvent.shiftKey ? 10 : moveEvent.altKey ? 0.1 : 1;
      updateAbsoluteCoordinate(axis, startValue + delta * speed, { push: false });
    };

    const handlePointerUp = () => {
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      if (!moved) updateAbsoluteCoordinate(axis, startValue, { push: false });
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp, { once: true });
  };

  const nudgeSelected = (dx: number, dy: number) => {
    pushHistory();
    const activeIds: SelectedId[] = Array.from(selectedElements);
    const customIds = new Set(activeIds.filter(isCustomSelected).map(customLayerId));
    const elementIds = Array.from(
      new Set(activeIds.filter((id) => !isCustomSelected(id)).map((id) => layoutKeyForId(id)).filter(Boolean) as ElementKey[]),
    );

    setCustomTextLayers((current) =>
      current.map((layer) => (customIds.has(layer.id) ? { ...layer, x: layer.x + dx, y: layer.y + dy } : layer)),
    );

    setLayout((current) => ({
      ...current,
      ...Object.fromEntries(
        elementIds.map((id) => [
          id,
          {
            ...current[id],
            x: current[id].x + dx,
            y: current[id].y + dy,
          },
        ]),
      ),
    }));
  };

  const alignSelected = (mode: AlignMode) => {
    const boxes = Array.from(selectedElements)
      .map((id) => selectionBoxes.find((box) => box.id === id))
      .filter(Boolean) as SelectionBox[];
    if (boxes.length === 0) return;

    pushHistory();
    setInlineEditor(null);

    const bounds =
      boxes.length === 1
        ? { x: 0, y: 0, width: SVG_WIDTH, height: SVG_HEIGHT }
        : {
            x: Math.min(...boxes.map((box) => box.x)),
            y: Math.min(...boxes.map((box) => box.y)),
            width: Math.max(...boxes.map((box) => box.x + box.width)) - Math.min(...boxes.map((box) => box.x)),
            height: Math.max(...boxes.map((box) => box.y + box.height)) - Math.min(...boxes.map((box) => box.y)),
          };

    const deltas = boxes.map((box) => {
      let dx = 0;
      let dy = 0;
      if (mode === "left") dx = bounds.x - box.x;
      if (mode === "h-center") dx = bounds.x + bounds.width / 2 - (box.x + box.width / 2);
      if (mode === "right") dx = bounds.x + bounds.width - (box.x + box.width);
      if (mode === "top") dy = bounds.y - box.y;
      if (mode === "v-center") dy = bounds.y + bounds.height / 2 - (box.y + box.height / 2);
      if (mode === "bottom") dy = bounds.y + bounds.height - (box.y + box.height);
      return { id: box.id, dx: Math.round(dx), dy: Math.round(dy) };
    });

    const customDeltas = new Map(deltas.filter((item) => isCustomSelected(item.id)).map((item) => [customLayerId(item.id), item]));
    const elementDeltas = new Map<ElementKey, { id: ElementKey; dx: number; dy: number }>(
      deltas
        .filter((item) => !isCustomSelected(item.id))
        .map((item) => {
          const id = layoutKeyForId(item.id);
          return id ? { id, dx: item.dx, dy: item.dy } : null;
        })
        .filter(Boolean)
        .map((item) => [item!.id, item!]),
    );

    setCustomTextLayers((current) =>
      current.map((layer) => {
        const delta = customDeltas.get(layer.id);
        return delta ? { ...layer, x: layer.x + delta.dx, y: layer.y + delta.dy } : layer;
      }),
    );

    setLayout((current) => ({
      ...current,
      ...Object.fromEntries(
        Array.from(elementDeltas.entries()).map(([id, delta]) => [
          id,
          {
            ...current[id],
            x: current[id].x + delta.dx,
            y: current[id].y + delta.dy,
          },
        ]),
      ),
    }));
  };

  const getSelectedPosition = (id: SelectedId) => {
    if (isCustomSelected(id)) {
      const layer = customTextLayers.find((item) => item.id === customLayerId(id));
      return { x: layer?.x ?? 0, y: layer?.y ?? 0 };
    }
    const layoutKey = layoutKeyForId(id);
    return { x: layoutKey ? layout[layoutKey].x : 0, y: layoutKey ? layout[layoutKey].y : 0 };
  };

  const applySelection = (id: SelectedId, additive: boolean) => {
    setSelectedElement(id);
    setSelectedElements((current) => {
      if (!additive) return new Set([id]);
      const next = new Set(current);
      if (next.has(id) && next.size > 1) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const getActiveDragIds = (id: SelectedId) => (selectedElements.has(id) ? Array.from(selectedElements) : [id]);

  const startDrag = (event: PointerEvent<SVGGElement>, id: SelectedId) => {
    event.preventDefault();
    event.stopPropagation();
    const isAlreadySelected = selectedElements.has(id);
    const nextSelection = event.shiftKey
      ? isAlreadySelected
        ? Array.from(selectedElements)
        : Array.from(new Set([...selectedElements, id]))
      : isAlreadySelected
        ? Array.from(selectedElements)
        : [id];
    const activeIds = nextSelection;
    const startPositions = activeIds.map((activeId) => ({ id: activeId, ...getSelectedPosition(activeId) }));
    pushHistory();
    setInlineEditor(null);
    setSelectedElement(id);
    setSelectedElements(new Set(nextSelection));
    dragRef.current = {
      id,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startPositions,
      lockAxis: null,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const dragElement = (event: PointerEvent<SVGGElement>) => {
    if (!dragRef.current || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const scaleX = SVG_WIDTH / rect.width;
    const scaleY = SVG_HEIGHT / rect.height;
    const dragState = dragRef.current;
    let deltaX = (event.clientX - dragState.startClientX) * scaleX;
    let deltaY = (event.clientY - dragState.startClientY) * scaleY;

    if (event.shiftKey) {
      if (!dragState.lockAxis && Math.hypot(deltaX, deltaY) > 2) {
        dragState.lockAxis = Math.abs(deltaX) >= Math.abs(deltaY) ? "x" : "y";
      }
      if (dragState.lockAxis === "x") deltaY = 0;
      if (dragState.lockAxis === "y") deltaX = 0;
    } else {
      dragState.lockAxis = null;
    }

    setCustomTextLayers((current) =>
      current.map((layer) => {
        const start = dragState.startPositions.find((position) => position.id === `custom:${layer.id}`);
        return start ? { ...layer, x: Math.round(start.x + deltaX), y: Math.round(start.y + deltaY) } : layer;
      }),
    );

    setLayout((current) => {
      const next = { ...current };
      dragState.startPositions.forEach((start) => {
        if (isCustomSelected(start.id)) return;
        const layoutKey = layoutKeyForId(start.id);
        if (!layoutKey) return;
        next[layoutKey] = {
          ...next[layoutKey],
          x: Math.round(start.x + deltaX),
          y: Math.round(start.y + deltaY),
        };
      });
      return next;
    });
  };

  const endDrag = (event: PointerEvent<SVGGElement>) => {
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const applyLayoutPatch = (id: SelectedId, patch: Partial<ElementLayout>) => {
    if (isCustomSelected(id)) {
      const layerId = customLayerId(id);
      setCustomTextLayers((current) => current.map((layer) => (layer.id === layerId ? { ...layer, ...patch } : layer)));
      return;
    }
    const layoutKey = layoutKeyForId(id);
    if (!layoutKey) return;
    setLayout((current) => ({
      ...current,
      [layoutKey]: {
        ...current[layoutKey],
        ...patch,
      },
    }));
  };

  const startResize = (event: PointerEvent<SVGRectElement>, box: SelectionBox, handle: ResizeHandle) => {
    const activeIds = selectedElements.has(box.id) ? Array.from(selectedElements as Set<SelectedId>) : [box.id];
    const startItems = activeIds
      .map((id) => {
        const currentLayout = getLayoutById(id);
        const currentBox = selectionBoxes.find((item) => item.id === id) || (id === box.id ? box : null);
        if (!currentLayout || !currentBox) return null;
        return {
          id,
          startLayout: { ...currentLayout, width: currentLayout.width || currentBox.width, height: currentLayout.height || currentBox.height },
          startBox: currentBox,
        };
      })
      .filter(Boolean) as Array<{ id: SelectedId; startLayout: ElementLayout; startBox: SelectionBox }>;
    if (startItems.length === 0 || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    pushHistory();
    setInlineEditor(null);
    setSelectedElement(box.id);
    setSelectedElements(new Set(activeIds));
    resizeRef.current = {
      handle,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startItems,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const resizeSelection = (event: PointerEvent<SVGRectElement>) => {
    if (!resizeRef.current || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const scaleX = SVG_WIDTH / rect.width;
    const scaleY = SVG_HEIGHT / rect.height;
    const state = resizeRef.current;
    const deltaX = (event.clientX - state.startClientX) * scaleX;
    const deltaY = (event.clientY - state.startClientY) * scaleY;
    const affectsLeft = state.handle.includes("w");
    const affectsRight = state.handle.includes("e");
    const affectsTop = state.handle.includes("n");
    const affectsBottom = state.handle.includes("s");
    const patches = state.startItems.map(({ id, startLayout, startBox }) => {
      const minSize = Math.max(24, startLayout.fontSize * 0.45);
      let nextX = startLayout.x;
      let nextY = startLayout.y;
      let nextWidth = startLayout.width || startBox.width;
      let nextHeight = startLayout.height || startBox.height;

      if (affectsLeft) {
        nextWidth = Math.max(minSize, (startLayout.width || startBox.width) - deltaX);
        nextX = startLayout.x + ((startLayout.width || startBox.width) - nextWidth);
      }
      if (affectsRight) {
        nextWidth = Math.max(minSize, (startLayout.width || startBox.width) + deltaX);
      }
      if (affectsTop) {
        nextHeight = Math.max(minSize, (startLayout.height || startBox.height) - deltaY);
        nextY = startLayout.y + ((startLayout.height || startBox.height) - nextHeight);
      }
      if (affectsBottom) {
        nextHeight = Math.max(minSize, (startLayout.height || startBox.height) + deltaY);
      }

      return {
        id,
        patch: {
          x: Math.round(nextX),
          y: Math.round(nextY),
          width: Math.round(nextWidth),
          height: Math.round(nextHeight),
        },
      };
    });

    const customPatches = new Map<string, Partial<ElementLayout>>(patches.filter((item) => isCustomSelected(item.id)).map((item) => [customLayerId(item.id), item.patch]));
    const elementPatches = new Map<ElementKey, Partial<ElementLayout>>(
      patches
        .filter((item) => !isCustomSelected(item.id))
        .map((item) => {
          const id = layoutKeyForId(item.id);
          return id ? { id, patch: item.patch } : null;
        })
        .filter(Boolean)
        .map((item) => [item!.id, item!.patch]),
    );

    if (customPatches.size > 0) {
      setCustomTextLayers((current) =>
        current.map((layer) => {
          const patch = customPatches.get(layer.id);
          return patch ? { ...layer, ...patch } : layer;
        }),
      );
    }
    if (elementPatches.size > 0) {
      setLayout((current) => ({
        ...current,
        ...Object.fromEntries(Array.from(elementPatches.entries()).map(([id, patch]) => [id, { ...current[id], ...patch }])),
      }));
    }
  };

  const endResize = (event: PointerEvent<SVGRectElement>) => {
    resizeRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const getSvgPoint = (event: PointerEvent<SVGSVGElement>) => {
    if (!svgRef.current) return { x: 0, y: 0 };
    const rect = svgRef.current.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * SVG_WIDTH,
      y: ((event.clientY - rect.top) / rect.height) * SVG_HEIGHT,
    };
  };

  const normalizeMarqueeRect = (startX: number, startY: number, endX: number, endY: number): MarqueeRect => ({
    x: Math.min(startX, endX),
    y: Math.min(startY, endY),
    width: Math.abs(endX - startX),
    height: Math.abs(endY - startY),
  });

  const boxesIntersect = (a: MarqueeRect, b: SelectionBox) =>
    a.x <= b.x + b.width &&
    a.x + a.width >= b.x &&
    a.y <= b.y + b.height &&
    a.y + a.height >= b.y;

  const clearCanvasSelection = (event: PointerEvent<SVGSVGElement>) => {
    const target = event.target as Element | null;
    if (target?.closest("[data-editor-id], [data-editor-ui]") || event.button !== 0) return;
    const point = getSvgPoint(event);
    marqueeRef.current = {
      pointerId: event.pointerId,
      startX: point.x,
      startY: point.y,
    };
    setMarqueeRect({ x: point.x, y: point.y, width: 0, height: 0 });
    if (event.currentTarget.setPointerCapture) event.currentTarget.setPointerCapture(event.pointerId);
    clearSelection();
  };

  const updateMarqueeSelection = (event: PointerEvent<SVGSVGElement>) => {
    const marquee = marqueeRef.current;
    if (!marquee) return;
    event.preventDefault();
    const point = getSvgPoint(event);
    const nextRect = normalizeMarqueeRect(marquee.startX, marquee.startY, point.x, point.y);
    setMarqueeRect(nextRect);

    const matchedBoxes = getElementBoxes().filter((box) => boxesIntersect(nextRect, box));
    const matchedIds = matchedBoxes.map((box) => box.id);
    setSelectionBoxes(matchedBoxes);
    setSelectedElements(new Set(matchedIds));
    if (matchedIds.length > 0) setSelectedElement(matchedIds[matchedIds.length - 1]);
  };

  const endMarqueeSelection = (event: PointerEvent<SVGSVGElement>) => {
    if (!marqueeRef.current) return;
    marqueeRef.current = null;
    setMarqueeRect(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const editableGroupProps = (id: SelectedId, currentLayout: ElementLayout) => ({
    transform: `translate(${currentLayout.x} ${currentLayout.y})`,
    "data-editor-id": id,
    style: inlineEditor?.id === id ? { opacity: 0 } : undefined,
    onPointerDown: (event: PointerEvent<SVGGElement>) => startDrag(event, id),
    onPointerMove: dragElement,
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
    onPointerEnter: () => setHoveredElement(id),
    onPointerLeave: () => setHoveredElement((current) => (current === id ? null : current)),
    className: "cursor-move",
  });

  const addTextLayer = () => {
    pushHistory();
    const id = `text-${Date.now()}`;
    const layer: CustomTextLayer = {
      id,
      text: "新增文字",
      x: 760,
      y: 540,
      width: 0,
      height: 0,
      letterSpacing: 0,
      lineHeight: 1.2,
      fontSize: 72,
      fontWeight: 700,
      color: "#ffffff",
    };
    setCustomTextLayers((current) => [...current, layer]);
    setSelectedElement(`custom:${id}`);
    setSelectedElements(new Set([`custom:${id}`]));
    setStatus("已新增文字层，可拖动并在左侧调整样式。");
  };

  const updateSelectedText = (value: string) => {
    pushHistory();
    const preservedValue = value.replace(/\u00a0/g, " ");
    if (isCustomSelected(selectedElement)) {
      const layerId = customLayerId(selectedElement);
      setCustomTextLayers((current) => current.map((layer) => (layer.id === layerId ? { ...layer, text: preservedValue } : layer)));
      return;
    }
    if (selectedElement in copy) {
      const key = selectedElement as keyof CopyState;
      setCopy((current) => ({
        ...current,
        [key]: Array.isArray(current[key]) ? [preservedValue.replace(/\n/g, " ")] : preservedValue,
      }));
      return;
    }
    if (isSpecimenWeightSampleRowId(selectedElement)) {
      setCopy((current) => ({
        ...current,
        specimenWeightSample: preservedValue,
      }));
    }
  };

  const selectedTextValue = useMemo(() => {
    if (isCustomSelected(selectedElement)) {
      return customTextLayers.find((layer) => layer.id === customLayerId(selectedElement))?.text || "";
    }
    if (selectedElement in copy) {
      const value = copy[selectedElement as keyof CopyState];
      return Array.isArray(value) ? value.join(" ") : value;
    }
    if (isSpecimenWeightSampleRowId(selectedElement)) {
      return copy.specimenWeightSample;
    }
    return "";
  }, [copy, customTextLayers, selectedElement]);

  const selectedCanEditText = isCustomSelected(selectedElement) || selectedElement in copy || isSpecimenWeightSampleRowId(selectedElement);

  useEffect(() => {
    if (!inlineEditor || !selectedCanEditText) return;
    const editor = textEditorRef.current;
    if (!editor) return;
    editor.innerText = selectedTextValue;
    window.requestAnimationFrame(() => {
      editor.focus();
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(editor);
      selection?.removeAllRanges();
      selection?.addRange(range);
    });
  }, [inlineEditor?.id, selectedCanEditText]);

  const visibleElementKeys = useMemo(
    () => templateElements[activeTemplate].filter((key) => !deletedElements.has(key)),
    [activeTemplate, deletedElements],
  );
  const selectedWeightOptions = useMemo(() => {
    const fontWeightValue = getMixedLayoutValue("fontWeight");
    if (typeof fontWeightValue.value !== "number" || fontWeightValue.mixed) return fontWeightOptions;
    if (fontWeightOptions.some((option) => option.value === fontWeightValue.value)) return fontWeightOptions;
    return [
      ...fontWeightOptions,
      {
        label: weightNameByValue(fontWeightValue.value),
        value: fontWeightValue.value,
        key: `custom-${fontWeightValue.value}`,
        fontStyle: "normal",
        sortStyle: 0,
      },
    ].sort((a, b) => a.value - b.value);
  }, [fontWeightOptions, selectedPropertyIds, layout, customTextLayers]);
  const selectedFontWeightValue = getMixedLayoutValue("fontWeight");
  const selectedFontVariationValue = getMixedLayoutValue("fontVariationSettings");
  const selectedFontStyleValue = getMixedLayoutValue("fontStyle");
  const selectedWeightOptionKey = useMemo(() => {
    if (selectedFontWeightValue.mixed || selectedFontVariationValue.mixed || selectedFontStyleValue.mixed) return "";
    const weightValue = selectedFontWeightValue.value;
    if (typeof weightValue !== "number") return "";
    const variationSettings = typeof selectedFontVariationValue.value === "string" ? selectedFontVariationValue.value : "";
    const fontStyle = typeof selectedFontStyleValue.value === "string" ? selectedFontStyleValue.value : "normal";
    const exact = selectedWeightOptions.find(
      (option) =>
        option.value === weightValue &&
        (option.variationSettings || "") === variationSettings &&
        (option.fontStyle || "normal") === fontStyle,
    );
    return exact?.key || selectedWeightOptions.find((option) => option.value === weightValue)?.key || "";
  }, [
    selectedFontStyleValue.mixed,
    selectedFontStyleValue.value,
    selectedFontVariationValue.mixed,
    selectedFontVariationValue.value,
    selectedFontWeightValue.mixed,
    selectedFontWeightValue.value,
    selectedWeightOptions,
  ]);
  const updateSelectedFontWeight = (optionKey: string) => {
    const option = selectedWeightOptions.find((item) => item.key === optionKey);
    if (!option) return;
    pushHistory();
    updateSelectedLayoutValue("fontWeight", option.value, { push: false });
    updateSelectedLayoutValue("fontVariationSettings", option.variationSettings || "", { push: false });
    updateSelectedLayoutValue("fontStyle", option.fontStyle || "normal", { push: false });
  };
  const selectedColorValue = getMixedLayoutValue("color");
  const selectedParsedColor =
    typeof selectedColorValue.value === "string" && !selectedColorValue.mixed
      ? parseColorValue(selectedColorValue.value)
      : { hex: "#FFFFFF", opacity: 100 };
  const selectedHexText = selectedColorValue.mixed ? "Mixed" : selectedParsedColor.hex.slice(1);
  const selectedOpacityText = selectedColorValue.mixed ? "Mixed" : `${selectedParsedColor.opacity}`;

  const updateSelectedHexColor = (value: string) => {
    const normalizedHex = normalizeHexInput(value);
    if (!normalizedHex) return;
    updateSelectedLayoutValue("color", composeColorValue(normalizedHex, selectedParsedColor.opacity));
  };

  const updateSelectedColorOpacity = (value: string) => {
    if (value.trim() === "") return;
    const opacity = Number(value);
    if (!Number.isFinite(opacity)) return;
    updateSelectedLayoutValue("color", composeColorValue(selectedParsedColor.hex, opacity));
  };

  const deleteSelectedElement = useCallback(() => {
    pushHistory();
    setInlineEditor(null);
    const activeIds: SelectedId[] = Array.from(selectedElements);
    const customIds = new Set(activeIds.filter(isCustomSelected).map(customLayerId));
    const elementIds = activeIds.filter((id): id is ElementKey => !isCustomSelected(id));
    setCustomTextLayers((current) => current.filter((layer) => !customIds.has(layer.id)));
    setDeletedElements((current) => {
      const next = new Set(current);
      elementIds.forEach((id) => next.add(id));
      return next;
    });
    setSelectedElement(visibleElementKeys.find((key) => key !== selectedElement) || "brand");
    setSelectedElements(new Set([visibleElementKeys.find((key) => key !== selectedElement) || "brand"]));
    setStatus("已删除当前选中对象。");
  }, [pushHistory, selectedElement, selectedElements, visibleElementKeys]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      const isModifier = event.ctrlKey || event.metaKey;
      if (isModifier && key === "z" && !event.shiftKey) {
        event.preventDefault();
        undo();
        return;
      }
      if ((isModifier && key === "y") || (isModifier && event.shiftKey && key === "z")) {
        event.preventDefault();
        redo();
        return;
      }

      const target = event.target as HTMLElement | null;
      const isTyping =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        target?.isContentEditable;
      if (isTyping) return;
      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        deleteSelectedElement();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [deleteSelectedElement, redo, undo]);

  const exportSvg = async () => {
    setError(null);
    setBusyExportAction("svg");
    setStatus("正在准备字体与样张...");
    try {
      await document.fonts.ready;
      const svgText = await serializeSvg();
      downloadBlob(new Blob([svgText], { type: "image/svg+xml;charset=utf-8" }), `${fileBase}.svg`);
      setStatus("SVG 导出完成。");
    } catch (exportError) {
      const message = exportError instanceof Error ? exportError.message : "导出失败，请稍后重试。";
      setError(message);
      setStatus("导出失败。");
    } finally {
      setBusyExportAction(null);
    }
  };

  const exportPng = async () => {
    setError(null);
    setBusyExportAction("png");
    setStatus("正在渲染 PNG...");
    try {
      await document.fonts.ready;
      const svgText = await serializeSvg({ mergeWrappedText: false });
      const pngBlob = await renderSvgToPngBlob(svgText, 2);
      downloadBlob(pngBlob, `${fileBase}.png`);
      setStatus("PNG 导出完成。");
    } catch (exportError) {
      const message = exportError instanceof Error ? exportError.message : "导出 PNG 失败，请稍后重试。";
      setError(message);
      setStatus("导出失败。");
    } finally {
      setBusyExportAction(null);
    }
  };

  const exportPdf = async () => {
    setError(null);
    setBusyExportAction("pdf");
    setStatus("正在生成 PDF...");
    try {
      const { jsPDF } = await import("jspdf");
      await document.fonts.ready;
      const svgText = await serializeSvg({ mergeWrappedText: false });
      const pngBlob = await renderSvgToPngBlob(svgText, 2);
      const imageData = await blobToDataUrl(pngBlob);
      const pdf = new jsPDF({
        orientation: "landscape",
        unit: "px",
        format: [SVG_WIDTH, SVG_HEIGHT],
        compress: true,
      });
      pdf.addImage(imageData, "PNG", 0, 0, SVG_WIDTH, SVG_HEIGHT);
      pdf.save(`${fileBase}.pdf`);
      setStatus("PDF 导出完成。");
    } catch (exportError) {
      const message = exportError instanceof Error ? exportError.message : "导出 PDF 失败，请稍后重试。";
      setError(message);
      setStatus("导出失败。");
    } finally {
      setBusyExportAction(null);
    }
  };

  const exportPptx = async () => {
    setError(null);
    setBusyExportAction("pptx");
    setStatus("正在生成 PPTX...");
    try {
      const { default: PptxGenJS } = await import("pptxgenjs");
      await document.fonts.ready;
      const pptx = new PptxGenJS();
      pptx.layout = "LAYOUT_WIDE";
      pptx.author = "Font Parsing";
      pptx.subject = `${fontData.fontName} 可编辑快速排版样张`;
      pptx.title = `${fontData.fontName} 可编辑快速排版样张`;
      pptx.company = "Font Parsing";
      pptx.theme = {
        headFontFace: fontData.fontName.replace(/\.(ttf|otf)$/i, ""),
        bodyFontFace: fontData.fontName.replace(/\.(ttf|otf)$/i, ""),
      };

      const slide = pptx.addSlide();
      const shapeType = pptx.ShapeType;
      const fontFace = fontData.fontName.replace(/\.(ttf|otf)$/i, "") || fontData.fontFamilyCSS;
      const noLine = { color: "FFFFFF", transparency: 100 };

      const addRect = (x: number, y: number, width: number, height: number, color: string, radius = false, lineColor?: string, lineWidth = 0) => {
        const fill = pptColor(color);
        const line = lineColor ? { ...pptColor(lineColor), width: lineWidth } : noLine;
        slide.addShape(radius ? shapeType.roundRect : shapeType.rect, {
          x: pptX(x),
          y: pptY(y),
          w: pptX(width),
          h: pptY(height),
          fill,
          line,
        });
      };

      const addLine = (x1: number, y1: number, x2: number, y2: number, color: string, width = 1) => {
        slide.addShape(shapeType.line, {
          x: pptX(x1),
          y: pptY(y1),
          w: pptX(x2 - x1),
          h: pptY(y2 - y1),
          line: { ...pptColor(color), width },
        });
      };

      const addEllipse = (cx: number, cy: number, radius: number, color: string) => {
        slide.addShape(shapeType.ellipse, {
          x: pptX(cx - radius),
          y: pptY(cy - radius),
          w: pptX(radius * 2),
          h: pptY(radius * 2),
          fill: pptColor(color),
          line: noLine,
        });
      };

      const addTextElement = (id: SelectedId, value: string, textX: number, baselineY: number, options?: { align?: "left" | "right" | "center" }) => {
        const currentLayout = isCustomSelected(id) ? customTextLayers.find((layer) => layer.id === customLayerId(id)) : layout[id];
        if (!currentLayout) return;
        const lines = getTextLinesForLayout(currentLayout, value);
        const textRuns = lines.map((line, index) => ({
          text: line || " ",
          options: index === 0 ? {} : { softBreakBefore: true },
        }));
        const measuredWidth = Math.max(...lines.map((line) => measureTextWidth(line, currentLayout)), currentLayout.fontSize);
        const lineHeight = currentLayout.fontSize * currentLayout.lineHeight;
        const width = currentLayout.width || measuredWidth;
        const height = currentLayout.height || lineHeight * Math.max(1, lines.length);
        const y = currentLayout.y + baselineY - currentLayout.fontSize * 0.92;
        const parsedColor = pptColor(currentLayout.color);
        const textLeft =
          options?.align === "right"
            ? currentLayout.x + textX - width
            : options?.align === "center"
              ? currentLayout.x + textX - width / 2
              : currentLayout.x + textX;
        slide.addText(textRuns, {
          x: pptX(textLeft),
          y: pptY(y),
          w: pptX(width),
          h: pptY(height),
          margin: 0,
          fit: "resize",
          fontFace,
          fontSize: pptFontSize(currentLayout.fontSize),
          bold: currentLayout.fontWeight >= 700,
          color: parsedColor.color,
          transparency: parsedColor.transparency,
          align: options?.align || "left",
          breakLine: false,
          paraSpaceBefore: 0.001,
          paraSpaceAfter: 0.001,
          lineSpacing: pptFontSize(currentLayout.fontSize) * currentLayout.lineHeight,
          charSpacing: currentLayout.letterSpacing ? currentLayout.letterSpacing * 0.5 : undefined,
        } as any);
      };

      if (activeTemplate === "technology") {
        addRect(0, 0, SVG_WIDTH, SVG_HEIGHT, currentTechnologyPalette.background);
        addRect(0, 0, SVG_WIDTH, 210, currentTechnologyPalette.topBar);
        if (!deletedElements.has("brand")) addTextElement("brand", copy.brand, 76, 137);
        addLine(1075, 52, 1075, 180, currentTechnologyPalette.text, 1);
        if (!deletedElements.has("weightLabel")) addTextElement("weightLabel", "字重", 1160, 86);
        if (!deletedElements.has("weights")) addTextElement("weights", copy.weights, 1330, 86);
        if (!deletedElements.has("glyphLabel")) addTextElement("glyphLabel", "字形展示", LEFT_LABEL_ANCHOR_X, 290, { align: "right" });
        if (!deletedElements.has("glyphLower")) addTextElement("glyphLower", copy.glyphLower, 168, 300);
        if (!deletedElements.has("glyphUpper")) addTextElement("glyphUpper", copy.glyphUpper, 168, 360);
        if (!deletedElements.has("glyphNumbers")) addTextElement("glyphNumbers", copy.glyphNumbers, 168, 420);
        paragraphSlots.forEach((slot, index) => {
          const weight = displayWeights[index];
          if (!weight) return;
          if (!deletedElements.has(slot.labelKey)) addTextElement(slot.labelKey, weight.label, LEFT_LABEL_ANCHOR_X, slot.y + 2, { align: "right" });
          if (!deletedElements.has(slot.paragraphKey)) addTextElement(slot.paragraphKey, copy[slot.paragraphKey].join(" "), 158, slot.y);
        });
        if (!deletedElements.has("largeGlyph")) addTextElement("largeGlyph", copy.largeGlyph, 1025, 740);
        if (!deletedElements.has("tagline1")) addTextElement("tagline1", copy.tagline1, 1040, 860);
        if (!deletedElements.has("tagline2")) addTextElement("tagline2", copy.tagline2, 1040, 945);
      } else if (activeTemplate === "life") {
        addRect(0, 0, SVG_WIDTH, SVG_HEIGHT, currentLifePalette.background);
        addRect(LIFE_TITLE_CARD.x, LIFE_TITLE_CARD.y, LIFE_TITLE_CARD.width, LIFE_TITLE_CARD.height, currentLifePalette.titleCard, true);
        addRect(LIFE_GLYPH_CARD.x, LIFE_GLYPH_CARD.y, LIFE_GLYPH_CARD.width, LIFE_GLYPH_CARD.height, currentLifePalette.contentCard, true);
        addRect(LIFE_AA_CARD.x, LIFE_AA_CARD.y, LIFE_AA_CARD.width, LIFE_AA_CARD.height, currentLifePalette.contentCard, true);
        addRect(LIFE_BODY_CARD.x, LIFE_BODY_CARD.y, LIFE_BODY_CARD.width, LIFE_BODY_CARD.height, currentLifePalette.contentCard, true);
        addRect(LIFE_NUMBERS_CARD.x, LIFE_NUMBERS_CARD.y, LIFE_NUMBERS_CARD.width, LIFE_NUMBERS_CARD.height, "rgba(255, 255, 255, 0)", true, currentLifePalette.border, 2);
        if (!deletedElements.has("lifeTitle")) addTextElement("lifeTitle", copy.lifeTitle, LIFE_TITLE_TEXT.x, LIFE_TITLE_TEXT.y);
        if (!deletedElements.has("lifeGlyph")) addTextElement("lifeGlyph", copy.lifeGlyph, LIFE_GLYPH_TEXT.x, LIFE_GLYPH_TEXT.y);
        if (!deletedElements.has("lifeAa")) addTextElement("lifeAa", copy.lifeAa, LIFE_AA_TEXT.x, LIFE_AA_TEXT.y);
        if (!deletedElements.has("lifeBody")) addTextElement("lifeBody", copy.lifeBody, LIFE_BODY_TEXT.x, LIFE_BODY_TEXT.y);
        if (!deletedElements.has("lifeNumbers")) addTextElement("lifeNumbers", copy.lifeNumbers, LIFE_NUMBERS_TEXT.x, LIFE_NUMBERS_TEXT.y);
      } else {
        addRect(0, 0, SVG_WIDTH, SVG_HEIGHT, currentSpecimenPalette.background);
        addRect(0, 0, SVG_WIDTH, SPECIMEN_HEADER_HEIGHT, currentSpecimenPalette.header);
        slide.addText(copy.brand, {
          x: pptX(44),
          y: pptY(38),
          w: pptX(1080),
          h: pptY(120),
          margin: 0,
          fit: "shrink",
          fontFace,
          fontSize: pptFontSize(122),
          bold: true,
          color: currentSpecimenPalette.headerText.replace("#", ""),
        });
        slide.addText(`字重：${copy.weights}`, {
          x: pptX(1320),
          y: pptY(78),
          w: pptX(500),
          h: pptY(34),
          margin: 0,
          fit: "shrink",
          fontFace,
          fontSize: pptFontSize(28),
          bold: true,
          color: currentSpecimenPalette.headerText.replace("#", ""),
        });
        slide.addText(`支持文种：${copy.languages}`, {
          x: pptX(1320),
          y: pptY(116),
          w: pptX(560),
          h: pptY(34),
          margin: 0,
          fit: "shrink",
          fontFace,
          fontSize: pptFontSize(26),
          color: currentSpecimenPalette.headerText.replace("#", ""),
        });
        [
          { text: copy.specimenCapitalLabel, x: 28, y: 330, size: 18, color: currentSpecimenPalette.accent, bold: false },
          { text: copy.specimenUpperLine1, x: 138, y: 258, size: 104, color: currentSpecimenPalette.text, bold: false },
          { text: copy.specimenUpperLine2, x: 138, y: 384, size: 104, color: currentSpecimenPalette.text, bold: false },
          { text: copy.specimenUpperLine3, x: 138, y: 510, size: 104, color: currentSpecimenPalette.text, bold: false },
          { text: copy.specimenLowerLabel, x: 28, y: 716, size: 18, color: currentSpecimenPalette.accent, bold: false },
          { text: copy.specimenLowerLine1, x: 138, y: 690, size: 96, color: currentSpecimenPalette.text, bold: false },
          { text: copy.specimenLowerLine2, x: 138, y: 812, size: 96, color: currentSpecimenPalette.text, bold: false },
          { text: copy.specimenSymbolLine, x: 138, y: 936, size: 96, color: currentSpecimenPalette.text, bold: false },
        ].forEach((item) => {
          slide.addText(item.text, {
            x: pptX(item.x),
            y: pptY(item.y),
            w: pptX(item.x < 100 ? 95 : 720),
            h: pptY(item.text.includes("\n") ? 84 : item.size * 1.12),
            margin: 0,
            fontFace,
            fontSize: pptFontSize(item.size),
            bold: item.bold,
            color: item.color.replace("#", ""),
            breakLine: false,
          });
        });
        specimenWeightRows.forEach((weight, index) => {
          slide.addText(weight.label, {
            x: pptX(890),
            y: pptY(weight.y - 13),
            w: pptX(80),
            h: pptY(28),
            margin: 0,
            fontFace,
            fontSize: pptFontSize(18),
            color: currentSpecimenPalette.accent.replace("#", ""),
          });
          slide.addText(copy.specimenWeightSample, {
            x: pptX(SPECIMEN_WEIGHT_SAMPLE_X),
            y: pptY(weight.y - weight.sampleSize * 0.78),
            w: pptX(900),
            h: pptY(weight.sampleSize * 1.18),
            margin: 0,
            fit: "shrink",
            fontFace,
            fontSize: pptFontSize(weight.sampleSize),
            bold: weight.value >= 700,
            color: currentSpecimenPalette.text.replace("#", ""),
          });
          if (index < specimenWeightRows.length - 1) {
            addLine(890, weight.y + Math.max(54, weight.sampleSize + 28), 1875, weight.y + Math.max(54, weight.sampleSize + 28), currentSpecimenPalette.divider, 0.7);
          }
        });
      }

      customTextLayers.forEach((layer) => {
        addTextElement(`custom:${layer.id}`, layer.text, 0, 0);
      });

      await pptx.writeFile({ fileName: `${fileBase}.pptx` });
      setStatus("PPTX 导出完成。");
    } catch (exportError) {
      const message = exportError instanceof Error ? exportError.message : "导出 PPTX 失败，请稍后重试。";
      setError(message);
      setStatus("导出失败。");
    } finally {
      setBusyExportAction(null);
    }
  };

  const copySvg = async () => {
    setError(null);
    setBusyExportAction("copy");
    setCopiedSvg(false);
    setStatus("正在复制 SVG...");
    try {
      await document.fonts.ready;
      const svgText = await serializeSvg();
      if ("ClipboardItem" in window && navigator.clipboard.write) {
        await navigator.clipboard.write([
          new ClipboardItem({
            "image/svg+xml": new Blob([svgText], { type: "image/svg+xml" }),
            "text/plain": new Blob([svgText], { type: "text/plain" }),
          }),
        ]);
      } else {
        await navigator.clipboard.writeText(svgText);
      }
      setCopiedSvg(true);
      window.setTimeout(() => setCopiedSvg(false), 1600);
      setStatus("SVG 已复制到剪贴板。");
    } catch (copyError) {
      const message = copyError instanceof Error ? copyError.message : "复制失败，请检查浏览器剪贴板权限。";
      setError(message);
      setStatus("复制失败。");
    } finally {
      setBusyExportAction(null);
    }
  };

  const selectTemplate = (template: TemplateId) => {
    pushHistory();
    const firstElement = templateElements[template].find((key) => !deletedElements.has(key)) || templateElements[template][0];
    setActiveTemplate(template);
    if (template === "specimen") {
      setLayout((current) => applySpecimenLayoutDefaults(current));
    }
    setSelectedElement(firstElement);
    setSelectedElements(new Set([firstElement]));
    setInlineEditor(null);
  };

  const applyTechnologyPalette = (palette: TechnologyPalette) => {
    pushHistory();
    setTechnologyPaletteId(palette.id);
    setLayout((current) => {
      const next = cloneLayoutState(current);
      const textKeys: ElementKey[] = [
        "brand",
        "family",
        "weights",
        "weightLabel",
        "glyphLower",
        "glyphUpper",
        "glyphNumbers",
        "boldParagraph",
        "mediumParagraph",
        "regularParagraph",
        "lightParagraph",
        "tagline1",
        "tagline2",
      ];
      const accentKeys: ElementKey[] = [
        "glyphLabel",
        "boldLabel",
        "mediumLabel",
        "regularLabel",
        "lightLabel",
        "largeGlyph",
        "decorDots",
      ];
      textKeys.forEach((key) => {
        next[key] = { ...next[key], color: palette.text };
      });
      accentKeys.forEach((key) => {
        next[key] = { ...next[key], color: palette.accent };
      });
      return next;
    });
    setStatus(`已应用「${palette.name}」配色。`);
  };

  const applyLifePalette = (palette: LifePalette) => {
    pushHistory();
    setLifePaletteId(palette.id);
    setLayout((current) => {
      const next = cloneLayoutState(current);
      (["lifeTitle", "lifeGlyph", "lifeAa", "lifeBody", "lifeNumbers"] as ElementKey[]).forEach((key) => {
        next[key] = { ...next[key], color: palette.text };
      });
      return next;
    });
    setStatus(`已应用「${palette.name}」配色。`);
  };

  const applySpecimenPalette = (palette: SpecimenPalette) => {
    pushHistory();
    setSpecimenPaletteId(palette.id);
    setLayout((current) => {
      const next = cloneLayoutState(current);
      (["brand", "specimenWeightsTitle", "weights", "specimenLanguagesTitle", "languages"] as ElementKey[]).forEach((key) => {
        next[key] = { ...next[key], color: palette.headerText };
      });
      (
        [
          "specimenUpperLine1",
          "specimenUpperLine2",
          "specimenUpperLine3",
          "specimenLowerLine1",
          "specimenLowerLine2",
          "specimenSymbolLine",
          "specimenWeightSample",
        ] as ElementKey[]
      ).forEach((key) => {
        next[key] = { ...next[key], color: palette.text };
      });
      (["specimenCapitalLabel", "specimenLowerLabel", "specimenWeightLabel"] as ElementKey[]).forEach((key) => {
        next[key] = { ...next[key], color: palette.accent };
      });
      return next;
    });
    setStatus(`已应用「${palette.name}」配色。`);
  };

  const getTextLinesForLayout = (currentLayout: ElementLayout, value: string) => {
    const wrapped = wrapTextToWidth(value, currentLayout, measureTextWidth);
    if (!currentLayout.height) return wrapped;
    const maxLines = Math.max(1, Math.floor(currentLayout.height / (currentLayout.fontSize * currentLayout.lineHeight)));
    return wrapped.slice(0, maxLines);
  };

  const renderTextSpans = (id: SelectedId, value: string, x: number, prefix: string) => {
    const currentLayout = isCustomSelected(id)
      ? customTextLayers.find((layer) => layer.id === customLayerId(id))
      : getLayoutById(id);
    if (!currentLayout) return null;
    if (isSingleLineSpecimenText(id)) {
      return (
        <tspan key={`${prefix}-0`} x={x} dy={0} xmlSpace="preserve">
          {value}
        </tspan>
      );
    }
    const autoHeightIds = new Set<SelectedId>([
      "brand",
      "weights",
      "languages",
      "specimenCapitalLabel",
      "specimenLowerLabel",
    ]);
    const lines = activeTemplate === "specimen" && autoHeightIds.has(id)
      ? wrapTextToWidth(value, currentLayout, measureTextWidth)
      : getTextLinesForLayout(currentLayout, value);
    return lines.map((line, index) => (
      <tspan key={`${prefix}-${index}`} x={x} dy={index === 0 ? 0 : currentLayout.fontSize * currentLayout.lineHeight} xmlSpace="preserve">
        {line}
      </tspan>
    ));
  };

  const paragraphLabel = (
    key: ParagraphLabelKey,
    label: string,
    y: number,
  ) => deletedElements.has(key) || !label ? null : (
    <g {...editableGroupProps(key, layout[key])}>
      <text
        x={LEFT_LABEL_ANCHOR_X}
        y={y + 2}
        fill={layout[key].color}
        fontSize={layout[key].fontSize}
        fontWeight={layout[key].fontWeight}
        textAnchor="end"
        style={layoutTextStyle(layout[key])}
      >
        {label}
      </text>
    </g>
  );

  const paragraphBody = (
    key: ParagraphKey,
    y: number,
    enabled = true,
  ) => deletedElements.has(key) || !enabled ? null : (
    <g {...editableGroupProps(key, layout[key])} onDoubleClick={() => selectAndEditInline(key)}>
      <text
        x="158"
        y={y}
        fill={layout[key].color}
        fontSize={layout[key].fontSize}
        fontWeight={layout[key].fontWeight}
        letterSpacing={layout[key].letterSpacing}
        style={layoutTextStyle(layout[key])}
      >
        {renderTextSpans(key, copy[key].join(" "), 158, key)}
      </text>
    </g>
  );

  const selectInputContents = (input: HTMLInputElement) => {
    window.requestAnimationFrame(() => input.select());
  };

  const numericField = (
    label: string,
    field: NumericLayoutField,
    options?: { min?: number; max?: number; step?: number; precision?: number; inputStep?: number },
  ) => {
    if (selectedPropertyIds.length === 0) return null;
    const fieldValue = getMixedLayoutValue(field);
    const displayValue =
      fieldValue.mixed || fieldValue.value === undefined
        ? "Mixed"
        : typeof fieldValue.value === "number"
          ? Number(fieldValue.value.toFixed(options?.precision ?? ((options?.inputStep ?? options?.step ?? 1) < 1 ? 2 : 0)))
          : fieldValue.value;
    const displayText = String(displayValue);
    const draftValue = numericDrafts[field];
    const commitNumericField = (rawValue: string) => {
      const value = Number(rawValue);
      setNumericDrafts((current) => {
        const next = { ...current };
        delete next[field];
        return next;
      });
      if (!Number.isFinite(value)) return;
      updateSelectedLayoutValue(field, value);
    };
    return (
      <label className="block text-[11px] font-bold text-neutral-500">
        {label}
        <div className="group relative mt-1">
          <button
            type="button"
            aria-label={`拖动调整${label}`}
            title="左右拖动快速调整，按 Shift 加速，按 Option/Alt 微调"
            onPointerDown={(event) => scrubLayoutValue(event, field, options)}
            className="absolute left-0 top-0 z-10 h-full w-4 cursor-ew-resize rounded-l border border-transparent bg-transparent transition-colors hover:border-blue-400/70 hover:bg-blue-50/80 focus-visible:border-blue-500 focus-visible:bg-blue-50 focus-visible:outline-none"
          >
            <span className="mx-auto block h-7 w-px rounded-full bg-neutral-300 opacity-0 transition-opacity group-hover:opacity-100" />
          </button>
          <input
            type="text"
            inputMode="decimal"
            value={draftValue ?? displayText}
            onFocus={(event) => {
              setNumericDrafts((current) => ({ ...current, [field]: draftValue ?? (fieldValue.mixed ? "" : displayText) }));
              selectInputContents(event.currentTarget);
            }}
            onChange={(event) => setNumericDrafts((current) => ({ ...current, [field]: event.target.value }))}
            onBlur={(event) => commitNumericField(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                commitNumericField(event.currentTarget.value);
              }
              if (event.key === "Escape") {
                event.preventDefault();
                setNumericDrafts((current) => {
                  const next = { ...current };
                  delete next[field];
                  return next;
                });
                event.currentTarget.blur();
              }
            }}
            className={`w-full rounded border border-neutral-200 px-4 py-2 text-xs font-bold outline-none transition-colors focus:border-blue-500 ${
              fieldValue.mixed && draftValue === undefined ? "text-neutral-400" : "text-neutral-900"
            }`}
          />
        </div>
      </label>
    );
  };

  const coordinateField = (label: string, axis: "x" | "y") => {
    const fieldValue = getMixedBoxValue(axis);
    if (fieldValue.value === undefined) return null;
    return (
      <label className="block text-[11px] font-bold text-neutral-500">
        {label}
        <div className="group relative mt-1">
          <button
            type="button"
            aria-label={`拖动调整${label}`}
            title="左右拖动快速调整，按 Shift 加速，按 Option/Alt 微调"
            onPointerDown={(event) => scrubAbsoluteCoordinate(event, axis)}
            className="absolute left-0 top-0 z-10 h-full w-4 cursor-ew-resize rounded-l border border-transparent bg-transparent transition-colors hover:border-blue-400/70 hover:bg-blue-50/80 focus-visible:border-blue-500 focus-visible:bg-blue-50 focus-visible:outline-none"
          >
            <span className="mx-auto block h-7 w-px rounded-full bg-neutral-300 opacity-0 transition-opacity group-hover:opacity-100" />
          </button>
          <input
            type="text"
            inputMode="numeric"
            value={fieldValue.mixed ? "Mixed" : fieldValue.value}
            onFocus={(event) => selectInputContents(event.currentTarget)}
            onChange={(event) => updateAbsoluteCoordinate(axis, Number(event.target.value))}
            className={`w-full rounded border border-neutral-200 px-4 py-2 text-xs font-bold outline-none transition-colors focus:border-blue-500 ${
              fieldValue.mixed ? "text-neutral-400" : "text-neutral-900"
            }`}
          />
        </div>
      </label>
    );
  };

  const alignButton = (label: string, mode: AlignMode, icon: ReactNode) => (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={() => alignSelected(mode)}
      disabled={selectedElements.size === 0}
      className="flex h-8 w-10 items-center justify-center border-r border-neutral-200 text-neutral-800 transition-colors last:border-r-0 hover:bg-white active:bg-neutral-200 disabled:cursor-not-allowed disabled:opacity-35"
    >
      {icon}
    </button>
  );

  const resizeHandleCursor = (handle: ResizeHandle) => {
    const cursors: Record<ResizeHandle, string> = {
      n: "ns-resize",
      s: "ns-resize",
      e: "ew-resize",
      w: "ew-resize",
      ne: "nesw-resize",
      sw: "nesw-resize",
      nw: "nwse-resize",
      se: "nwse-resize",
    };
    return cursors[handle];
  };

  const resizeHandlesForBox = (box: SelectionBox): Array<{ handle: ResizeHandle; x: number; y: number }> => {
    const midX = box.x + box.width / 2;
    const midY = box.y + box.height / 2;
    return [
      { handle: "nw", x: box.x, y: box.y },
      { handle: "n", x: midX, y: box.y },
      { handle: "ne", x: box.x + box.width, y: box.y },
      { handle: "e", x: box.x + box.width, y: midY },
      { handle: "se", x: box.x + box.width, y: box.y + box.height },
      { handle: "s", x: midX, y: box.y + box.height },
      { handle: "sw", x: box.x, y: box.y + box.height },
      { handle: "w", x: box.x, y: midY },
    ];
  };

  const templateThumbnail = (template: TemplateId) => {
    if (template === "technology") {
      return (
        <svg viewBox="0 0 1920 1080" className="h-20 w-36 rounded bg-black" style={{ backgroundColor: currentTechnologyPalette.background }} aria-hidden="true">
          <rect width="1920" height="210" fill={currentTechnologyPalette.topBar} />
          <rect y="210" width="1920" height="870" fill={currentTechnologyPalette.background} />
          <text x="76" y="135" fill={currentTechnologyPalette.text} fontSize="70" fontWeight="900" fontFamily={previewFontFamily}>
            {copy.brand}
          </text>
          <text x="1020" y="780" fill={currentTechnologyPalette.accent} fontSize="560" fontWeight="900" fontFamily={previewFontFamily}>
            Qa
          </text>
        </svg>
      );
    }

    if (template === "life") {
      return (
      <svg viewBox="0 0 1920 1080" className="h-20 w-36 rounded" style={{ backgroundColor: currentLifePalette.background }} aria-hidden="true">
        <rect x={LIFE_TITLE_CARD.x} y={LIFE_TITLE_CARD.y} width={LIFE_TITLE_CARD.width} height={LIFE_TITLE_CARD.height} rx={LIFE_TITLE_CARD.radius} fill={currentLifePalette.titleCard} />
          <text x={LIFE_TITLE_TEXT.x} y={LIFE_TITLE_TEXT.y} fill={layout.lifeTitle.color} fontSize={layout.lifeTitle.fontSize} fontWeight="800" fontFamily={previewFontFamily}>
          {copy.lifeTitle}
        </text>
        <rect x={LIFE_GLYPH_CARD.x} y={LIFE_GLYPH_CARD.y} width={LIFE_GLYPH_CARD.width} height={LIFE_GLYPH_CARD.height} rx={LIFE_GLYPH_CARD.radius} fill={currentLifePalette.contentCard} />
        <text x={LIFE_GLYPH_TEXT.x} y={LIFE_GLYPH_TEXT.y - 5} fill={layout.lifeGlyph.color} fontSize="560" fontWeight="600" fontFamily={previewFontFamily}>
          迟
        </text>
        <rect x={LIFE_NUMBERS_CARD.x} y={LIFE_NUMBERS_CARD.y} width={LIFE_NUMBERS_CARD.width} height={LIFE_NUMBERS_CARD.height} rx={LIFE_NUMBERS_CARD.radius} fill="none" stroke={currentLifePalette.border} strokeWidth="4" />
        <text x={LIFE_NUMBERS_TEXT.x} y={LIFE_NUMBERS_TEXT.y} fill={layout.lifeNumbers.color} fontSize="148" fontWeight="800" fontFamily={previewFontFamily}>
          0123456789
        </text>
      </svg>
      );
    }

    return (
      <svg viewBox="0 0 1920 1080" className="h-20 w-36 rounded" style={{ backgroundColor: currentSpecimenPalette.background }} aria-hidden="true">
        <rect width="1920" height="1080" fill={currentSpecimenPalette.background} />
        <rect width="1920" height={SPECIMEN_HEADER_HEIGHT} fill={currentSpecimenPalette.header} />
        <text x="44" y="132" fill={currentSpecimenPalette.headerText} fontSize="112" fontWeight="900" fontFamily={previewFontFamily}>
          {copy.brand}
        </text>
        <text x="1320" y="100" fill={currentSpecimenPalette.headerText} fontSize="26" fontWeight="600" fontFamily={previewFontFamily}>
          字重：{copy.weights}
        </text>
        <text x="1320" y="135" fill={currentSpecimenPalette.headerText} fontSize="24" fontWeight="500" fontFamily={previewFontFamily}>
          支持文种：{copy.languages}
        </text>
        <text x="130" y="520" fill={currentSpecimenPalette.text} fontSize="96" fontWeight="400" fontFamily={previewFontFamily}>
          {copy.specimenUpperLine1}
        </text>
        <text x={SPECIMEN_WEIGHT_SAMPLE_X} y="520" fill={currentSpecimenPalette.text} fontSize="58" fontWeight="700" fontFamily={previewFontFamily}>
          {copy.specimenWeightSample}
        </text>
      </svg>
    );
  };

  const templateOptions: Array<{ id: TemplateId; label: string }> = [
    { id: "technology", label: "科技品牌字形展示" },
    { id: "life", label: "字在生命力" },
    { id: "specimen", label: "字呈万象" },
  ];

  return (
    <div ref={rootRef} className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px] gap-5">
      <div className="min-w-0 space-y-5">
      <section className="bg-white border border-neutral-200/85 rounded-lg p-4 sm:p-5 min-w-0">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-neutral-500" />
            <h3 className="text-xs font-black text-neutral-800 font-mono uppercase tracking-wider">应用模板</h3>
          </div>
          <div className="text-[10px] font-mono text-neutral-400">横向滚动，可扩展到更多模板</div>
        </div>
        <div className="flex gap-3 overflow-x-auto pb-1">
          {templateOptions.map((template) => {
            const active = activeTemplate === template.id;
            return (
              <button
                key={template.id}
                type="button"
                onClick={() => selectTemplate(template.id)}
                className={`shrink-0 rounded-md border p-2 text-left transition-all hover:-translate-y-0.5 hover:shadow-sm active:translate-y-0 ${
                  active ? "border-neutral-900 bg-white shadow-sm" : "border-neutral-200 bg-white hover:border-neutral-400"
                }`}
              >
                {templateThumbnail(template.id)}
                <div className="mt-2 w-36 truncate text-xs font-bold text-neutral-800">{template.label}</div>
              </button>
            );
          })}
        </div>
      </section>

      <section className="bg-white border border-neutral-200/85 rounded-lg p-4 sm:p-5 min-w-0">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-neutral-500" />
            <h3 className="text-xs font-black text-neutral-800 font-mono uppercase tracking-wider">16:9 SVG 样张画布</h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={exportPng}
              disabled={busyExportAction !== null}
              className="h-8 rounded border border-neutral-200 bg-white px-3 text-xs font-bold text-neutral-900 flex items-center justify-center gap-1.5 transition-all duration-150 hover:-translate-y-0.5 hover:border-neutral-400 hover:bg-neutral-50 hover:shadow-sm active:translate-y-0 active:scale-[0.99] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0 disabled:hover:shadow-none"
            >
              <Download className={`w-3.5 h-3.5 ${busyExportAction === "png" ? "animate-pulse" : ""}`} />
              {busyExportAction === "png" ? "生成 PNG..." : "PNG"}
            </button>
            <button
              onClick={exportSvg}
              disabled={busyExportAction !== null}
              className="h-8 rounded border border-neutral-200 bg-white px-3 text-xs font-bold text-neutral-900 flex items-center justify-center gap-1.5 transition-all duration-150 hover:-translate-y-0.5 hover:border-neutral-400 hover:bg-neutral-50 hover:shadow-sm active:translate-y-0 active:scale-[0.99] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0 disabled:hover:shadow-none"
            >
              <Download className={`w-3.5 h-3.5 ${busyExportAction === "svg" ? "animate-pulse" : ""}`} />
              {busyExportAction === "svg" ? "生成 SVG..." : "SVG"}
            </button>
            <button
              onClick={exportPdf}
              disabled={busyExportAction !== null}
              className="h-8 rounded border border-neutral-200 bg-white px-3 text-xs font-bold text-neutral-900 flex items-center justify-center gap-1.5 transition-all duration-150 hover:-translate-y-0.5 hover:border-neutral-400 hover:bg-neutral-50 hover:shadow-sm active:translate-y-0 active:scale-[0.99] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0 disabled:hover:shadow-none"
            >
              <Download className={`w-3.5 h-3.5 ${busyExportAction === "pdf" ? "animate-pulse" : ""}`} />
              {busyExportAction === "pdf" ? "生成 PDF..." : "PDF"}
            </button>
            <button
              onClick={exportPptx}
              disabled={busyExportAction !== null}
              className="h-8 rounded border border-neutral-200 bg-white px-3 text-xs font-bold text-neutral-900 flex items-center justify-center gap-1.5 transition-all duration-150 hover:-translate-y-0.5 hover:border-neutral-400 hover:bg-neutral-50 hover:shadow-sm active:translate-y-0 active:scale-[0.99] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0 disabled:hover:shadow-none"
            >
              <Download className={`w-3.5 h-3.5 ${busyExportAction === "pptx" ? "animate-pulse" : ""}`} />
              {busyExportAction === "pptx" ? "生成 PPTX..." : "PPTX"}
            </button>
            <button
              onClick={copySvg}
              disabled={busyExportAction !== null}
              className={`h-8 rounded px-3 text-xs font-bold flex items-center justify-center gap-1.5 transition-all duration-150 hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.99] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0 ${
                copiedSvg
                  ? "bg-emerald-600 text-white shadow-sm hover:bg-emerald-700"
                  : "bg-neutral-900 text-white shadow-sm hover:bg-neutral-800 hover:shadow-md"
              }`}
            >
              <Download className={`w-3.5 h-3.5 ${busyExportAction === "copy" ? "animate-pulse" : ""}`} />
              {busyExportAction === "copy" ? "复制中..." : copiedSvg ? "已复制" : "复制 SVG"}
            </button>
          </div>
        </div>

        <div className="rounded-lg bg-neutral-100 p-2 sm:p-4 overflow-auto">
          <div ref={stageRef} className="relative w-full">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
            width={SVG_WIDTH}
            height={SVG_HEIGHT}
            className="w-full h-auto rounded-md shadow-sm bg-black"
            style={{ userSelect: "none" }}
            role="img"
            aria-label={`${fontData.fontName} 快速排版样张`}
            onPointerDownCapture={clearCanvasSelection}
            onPointerMove={updateMarqueeSelection}
            onPointerUp={endMarqueeSelection}
            onPointerCancel={endMarqueeSelection}
          >
            <defs>
              <style>{fontFaceCss}</style>
            </defs>
            {activeTemplate === "technology" ? (
              <>
            <rect width="1920" height="1080" fill={currentTechnologyPalette.background} />
            <rect width="1920" height="210" fill={currentTechnologyPalette.topBar} />

            {!deletedElements.has("brand") && <g {...editableGroupProps("brand", layout.brand)} onDoubleClick={() => selectAndEditInline("brand")}>
              <text x="76" y="137" fill={layout.brand.color} fontSize={layout.brand.fontSize} fontWeight={layout.brand.fontWeight} letterSpacing={layout.brand.letterSpacing} style={layoutTextStyle(layout.brand)}>
                {renderTextSpans("brand", copy.brand, 76, "brand")}
              </text>
            </g>}

            <line x1="1075" y1="52" x2="1075" y2="180" stroke={currentTechnologyPalette.text} strokeWidth="2" opacity="0.9" />

            {!deletedElements.has("weightLabel") && <g {...editableGroupProps("weightLabel", layout.weightLabel)}>
              <text x="1160" y="86" fill={layout.weightLabel.color} fontSize={layout.weightLabel.fontSize} fontWeight={layout.weightLabel.fontWeight} style={layoutTextStyle(layout.weightLabel)}>字重</text>
            </g>}
            {!deletedElements.has("weights") && <g {...editableGroupProps("weights", layout.weights)} onDoubleClick={() => selectAndEditInline("weights")}>
              <text x="1330" y="86" fill={layout.weights.color} fontSize={layout.weights.fontSize} fontWeight={layout.weights.fontWeight} letterSpacing={layout.weights.letterSpacing} style={layoutTextStyle(layout.weights)}>{renderTextSpans("weights", copy.weights, 1330, "weights")}</text>
            </g>}

            {!deletedElements.has("glyphLabel") && <g {...editableGroupProps("glyphLabel", layout.glyphLabel)}>
              <text x={LEFT_LABEL_ANCHOR_X} y="290" fill={layout.glyphLabel.color} fontSize={layout.glyphLabel.fontSize} fontWeight={layout.glyphLabel.fontWeight} letterSpacing={layout.glyphLabel.letterSpacing} textAnchor="end" style={layoutTextStyle(layout.glyphLabel)}>字形展示</text>
            </g>}
            {!deletedElements.has("glyphLower") && <g {...editableGroupProps("glyphLower", layout.glyphLower)} onDoubleClick={() => selectAndEditInline("glyphLower")}>
              <text x="168" y="300" fill={layout.glyphLower.color} fontSize={layout.glyphLower.fontSize} fontWeight={layout.glyphLower.fontWeight} letterSpacing={layout.glyphLower.letterSpacing} style={layoutTextStyle(layout.glyphLower)}>
                {renderTextSpans("glyphLower", copy.glyphLower, 168, "glyphLower")}
              </text>
            </g>}
            {!deletedElements.has("glyphUpper") && <g {...editableGroupProps("glyphUpper", layout.glyphUpper)} onDoubleClick={() => selectAndEditInline("glyphUpper")}>
              <text x="168" y="360" fill={layout.glyphUpper.color} fontSize={layout.glyphUpper.fontSize} fontWeight={layout.glyphUpper.fontWeight} letterSpacing={layout.glyphUpper.letterSpacing} style={layoutTextStyle(layout.glyphUpper)}>
                {renderTextSpans("glyphUpper", copy.glyphUpper, 168, "glyphUpper")}
              </text>
            </g>}
            {!deletedElements.has("glyphNumbers") && <g {...editableGroupProps("glyphNumbers", layout.glyphNumbers)} onDoubleClick={() => selectAndEditInline("glyphNumbers")}>
              <text x="168" y="420" fill={layout.glyphNumbers.color} fontSize={layout.glyphNumbers.fontSize} fontWeight={layout.glyphNumbers.fontWeight} letterSpacing={layout.glyphNumbers.letterSpacing} style={layoutTextStyle(layout.glyphNumbers)}>
                {renderTextSpans("glyphNumbers", copy.glyphNumbers, 168, "glyphNumbers")}
              </text>
            </g>}

            {paragraphSlots.map((slot, index) => (
              <g key={`${slot.labelKey}-${slot.paragraphKey}`}>
                {paragraphLabel(slot.labelKey, displayWeights[index]?.label || "", slot.y)}
                {paragraphBody(slot.paragraphKey, slot.y, Boolean(displayWeights[index]))}
              </g>
            ))}

            {!deletedElements.has("largeGlyph") && <g {...editableGroupProps("largeGlyph", layout.largeGlyph)} onDoubleClick={() => selectAndEditInline("largeGlyph")}>
              <text x="1025" y="740" fill={layout.largeGlyph.color} fontSize={layout.largeGlyph.fontSize} fontWeight={layout.largeGlyph.fontWeight} letterSpacing={layout.largeGlyph.letterSpacing} style={layoutTextStyle(layout.largeGlyph)}>
                {renderTextSpans("largeGlyph", copy.largeGlyph, 1025, "largeGlyph")}
              </text>
            </g>}
            {!deletedElements.has("tagline1") && <g {...editableGroupProps("tagline1", layout.tagline1)} onDoubleClick={() => selectAndEditInline("tagline1")}>
              <text x="1040" y="860" fill={layout.tagline1.color} fontSize={layout.tagline1.fontSize} fontWeight={layout.tagline1.fontWeight} letterSpacing={layout.tagline1.letterSpacing} style={layoutTextStyle(layout.tagline1)}>
                {renderTextSpans("tagline1", copy.tagline1, 1040, "tagline1")}
              </text>
            </g>}
            {!deletedElements.has("tagline2") && <g {...editableGroupProps("tagline2", layout.tagline2)} onDoubleClick={() => selectAndEditInline("tagline2")}>
              <text x="1040" y="945" fill={layout.tagline2.color} fontSize={layout.tagline2.fontSize} fontWeight={layout.tagline2.fontWeight} letterSpacing={layout.tagline2.letterSpacing} style={layoutTextStyle(layout.tagline2)}>
                {renderTextSpans("tagline2", copy.tagline2, 1040, "tagline2")}
              </text>
            </g>}
              </>
            ) : activeTemplate === "life" ? (
              <>
                <rect width="1920" height="1080" fill={currentLifePalette.background} />
                <rect x={LIFE_TITLE_CARD.x} y={LIFE_TITLE_CARD.y} width={LIFE_TITLE_CARD.width} height={LIFE_TITLE_CARD.height} rx={LIFE_TITLE_CARD.radius} fill={currentLifePalette.titleCard} />
                <rect x={LIFE_GLYPH_CARD.x} y={LIFE_GLYPH_CARD.y} width={LIFE_GLYPH_CARD.width} height={LIFE_GLYPH_CARD.height} rx={LIFE_GLYPH_CARD.radius} fill={currentLifePalette.contentCard} />
                <rect x={LIFE_AA_CARD.x} y={LIFE_AA_CARD.y} width={LIFE_AA_CARD.width} height={LIFE_AA_CARD.height} rx={LIFE_AA_CARD.radius} fill={currentLifePalette.contentCard} />
                <rect x={LIFE_BODY_CARD.x} y={LIFE_BODY_CARD.y} width={LIFE_BODY_CARD.width} height={LIFE_BODY_CARD.height} rx={LIFE_BODY_CARD.radius} fill={currentLifePalette.contentCard} />
                <rect x={LIFE_NUMBERS_CARD.x} y={LIFE_NUMBERS_CARD.y} width={LIFE_NUMBERS_CARD.width} height={LIFE_NUMBERS_CARD.height} rx={LIFE_NUMBERS_CARD.radius} fill="none" stroke={currentLifePalette.border} strokeWidth="4" />

                {!deletedElements.has("lifeTitle") && (
                  <g {...editableGroupProps("lifeTitle", layout.lifeTitle)} onDoubleClick={() => selectAndEditInline("lifeTitle")}>
                    <text x={LIFE_TITLE_TEXT.x} y={LIFE_TITLE_TEXT.y} fill={layout.lifeTitle.color} fontSize={layout.lifeTitle.fontSize} fontWeight={layout.lifeTitle.fontWeight} letterSpacing={layout.lifeTitle.letterSpacing} style={layoutTextStyle(layout.lifeTitle)}>
                      {renderTextSpans("lifeTitle", copy.lifeTitle, LIFE_TITLE_TEXT.x, "lifeTitle")}
                    </text>
                  </g>
                )}
                {!deletedElements.has("lifeGlyph") && (
                  <g {...editableGroupProps("lifeGlyph", layout.lifeGlyph)} onDoubleClick={() => selectAndEditInline("lifeGlyph")}>
                    <text x={LIFE_GLYPH_TEXT.x} y={LIFE_GLYPH_TEXT.y} fill={layout.lifeGlyph.color} fontSize={layout.lifeGlyph.fontSize} fontWeight={layout.lifeGlyph.fontWeight} letterSpacing={layout.lifeGlyph.letterSpacing} style={layoutTextStyle(layout.lifeGlyph)}>
                      {renderTextSpans("lifeGlyph", copy.lifeGlyph, LIFE_GLYPH_TEXT.x, "lifeGlyph")}
                    </text>
                  </g>
                )}
                {!deletedElements.has("lifeAa") && (
                  <g {...editableGroupProps("lifeAa", layout.lifeAa)} onDoubleClick={() => selectAndEditInline("lifeAa")}>
                    <text x={LIFE_AA_TEXT.x} y={LIFE_AA_TEXT.y} fill={layout.lifeAa.color} fontSize={layout.lifeAa.fontSize} fontWeight={layout.lifeAa.fontWeight} letterSpacing={layout.lifeAa.letterSpacing} style={layoutTextStyle(layout.lifeAa)}>
                      {renderTextSpans("lifeAa", copy.lifeAa, LIFE_AA_TEXT.x, "lifeAa")}
                    </text>
                  </g>
                )}
                {!deletedElements.has("lifeBody") && (
                  <g {...editableGroupProps("lifeBody", layout.lifeBody)} onDoubleClick={() => selectAndEditInline("lifeBody")}>
                    <text x={LIFE_BODY_TEXT.x} y={LIFE_BODY_TEXT.y} fill={layout.lifeBody.color} fontSize={layout.lifeBody.fontSize} fontWeight={layout.lifeBody.fontWeight} letterSpacing={layout.lifeBody.letterSpacing} style={layoutTextStyle(layout.lifeBody)}>
                      {renderTextSpans("lifeBody", copy.lifeBody, LIFE_BODY_TEXT.x, "lifeBody")}
                    </text>
                  </g>
                )}
                {!deletedElements.has("lifeNumbers") && (
                  <g {...editableGroupProps("lifeNumbers", layout.lifeNumbers)} onDoubleClick={() => selectAndEditInline("lifeNumbers")}>
                    <text x={LIFE_NUMBERS_TEXT.x} y={LIFE_NUMBERS_TEXT.y} fill={layout.lifeNumbers.color} fontSize={layout.lifeNumbers.fontSize} fontWeight={layout.lifeNumbers.fontWeight} letterSpacing={layout.lifeNumbers.letterSpacing} style={layoutTextStyle(layout.lifeNumbers)}>
                      {renderTextSpans("lifeNumbers", copy.lifeNumbers, LIFE_NUMBERS_TEXT.x, "lifeNumbers")}
                    </text>
                  </g>
                )}
              </>
            ) : (
              <>
                <rect width="1920" height="1080" fill={currentSpecimenPalette.background} />
                <rect width="1920" height={SPECIMEN_HEADER_HEIGHT} fill={currentSpecimenPalette.header} />

                {!deletedElements.has("brand") && (
                  <g {...editableGroupProps("brand", layout.brand)} onDoubleClick={() => selectAndEditInline("brand")}>
                    <text x="44" y="135" fill={layout.brand.color} fontSize={layout.brand.fontSize} fontWeight={layout.brand.fontWeight} letterSpacing={layout.brand.letterSpacing} fontFamily={previewFontFamily} style={layoutTextStyle(layout.brand)}>
                      {renderTextSpans("brand", shortenFontDisplayName(copy.brand), 44, "brand")}
                    </text>
                  </g>
                )}

                {!deletedElements.has("specimenWeightsTitle") && (
                  <g {...editableGroupProps("specimenWeightsTitle", layout.specimenWeightsTitle)} onDoubleClick={() => selectAndEditInline("specimenWeightsTitle")}>
                    <text x="1140" y="106" fill={layout.specimenWeightsTitle.color} fontSize={layout.specimenWeightsTitle.fontSize} fontWeight={layout.specimenWeightsTitle.fontWeight} letterSpacing={layout.specimenWeightsTitle.letterSpacing} fontFamily={previewFontFamily} style={layoutTextStyle(layout.specimenWeightsTitle)}>
                      {renderTextSpans("specimenWeightsTitle", copy.specimenWeightsTitle, 1140, "specimenWeightsTitle")}
                    </text>
                  </g>
                )}
                {!deletedElements.has("weights") && (
                  <g {...editableGroupProps("weights", layout.weights)} onDoubleClick={() => selectAndEditInline("weights")}>
                    <text x="1212" y="106" fill={layout.weights.color} fontSize={layout.weights.fontSize} fontWeight={layout.weights.fontWeight} letterSpacing={layout.weights.letterSpacing} fontFamily={previewFontFamily} style={layoutTextStyle(layout.weights)}>
                      {renderTextSpans("weights", copy.weights, 1212, "weights")}
                    </text>
                  </g>
                )}
                {!deletedElements.has("specimenLanguagesTitle") && (
                  <g {...editableGroupProps("specimenLanguagesTitle", layout.specimenLanguagesTitle)} onDoubleClick={() => selectAndEditInline("specimenLanguagesTitle")}>
                    <text x="1140" y={142 + specimenLanguagesYOffset} fill={layout.specimenLanguagesTitle.color} fontSize={layout.specimenLanguagesTitle.fontSize} fontWeight={layout.specimenLanguagesTitle.fontWeight} letterSpacing={layout.specimenLanguagesTitle.letterSpacing} fontFamily={previewFontFamily} style={layoutTextStyle(layout.specimenLanguagesTitle)}>
                      {renderTextSpans("specimenLanguagesTitle", copy.specimenLanguagesTitle, 1140, "specimenLanguagesTitle")}
                    </text>
                  </g>
                )}
                {!deletedElements.has("languages") && (
                  <g {...editableGroupProps("languages", layout.languages)} onDoubleClick={() => selectAndEditInline("languages")}>
                    <text x="1258" y={142 + specimenLanguagesYOffset} fill={layout.languages.color} fontSize={layout.languages.fontSize} fontWeight={layout.languages.fontWeight} letterSpacing={layout.languages.letterSpacing} fontFamily={previewFontFamily} style={layoutTextStyle(layout.languages)}>
                      {renderTextSpans("languages", copy.languages, 1258, "languages")}
                    </text>
                  </g>
                )}

                {!deletedElements.has("specimenCapitalLabel") && (
                  <g {...editableGroupProps("specimenCapitalLabel", layout.specimenCapitalLabel)} onDoubleClick={() => selectAndEditInline("specimenCapitalLabel")}>
                    <text x="28" y="352" fill={layout.specimenCapitalLabel.color} fontSize={layout.specimenCapitalLabel.fontSize} fontWeight={layout.specimenCapitalLabel.fontWeight} style={layoutTextStyle(layout.specimenCapitalLabel)}>{renderTextSpans("specimenCapitalLabel", copy.specimenCapitalLabel, 28, "specimenCapitalLabel")}</text>
                  </g>
                )}
                {!deletedElements.has("specimenUpperLine1") && (
                  <g {...editableGroupProps("specimenUpperLine1", layout.specimenUpperLine1)} onDoubleClick={() => selectAndEditInline("specimenUpperLine1")}>
                    <text x="138" y="356" fill={layout.specimenUpperLine1.color} fontSize={layout.specimenUpperLine1.fontSize} fontWeight={layout.specimenUpperLine1.fontWeight} letterSpacing={layout.specimenUpperLine1.letterSpacing} fontFamily={previewFontFamily} style={layoutTextStyle(layout.specimenUpperLine1)}>{renderTextSpans("specimenUpperLine1", copy.specimenUpperLine1, 138, "specimenUpperLine1")}</text>
                  </g>
                )}
                {!deletedElements.has("specimenUpperLine2") && (
                  <g {...editableGroupProps("specimenUpperLine2", layout.specimenUpperLine2)} onDoubleClick={() => selectAndEditInline("specimenUpperLine2")}>
                    <text x="138" y="482" fill={layout.specimenUpperLine2.color} fontSize={layout.specimenUpperLine2.fontSize} fontWeight={layout.specimenUpperLine2.fontWeight} letterSpacing={layout.specimenUpperLine2.letterSpacing} fontFamily={previewFontFamily} style={layoutTextStyle(layout.specimenUpperLine2)}>{renderTextSpans("specimenUpperLine2", copy.specimenUpperLine2, 138, "specimenUpperLine2")}</text>
                  </g>
                )}
                {!deletedElements.has("specimenUpperLine3") && (
                  <g {...editableGroupProps("specimenUpperLine3", layout.specimenUpperLine3)} onDoubleClick={() => selectAndEditInline("specimenUpperLine3")}>
                    <text x="138" y="608" fill={layout.specimenUpperLine3.color} fontSize={layout.specimenUpperLine3.fontSize} fontWeight={layout.specimenUpperLine3.fontWeight} letterSpacing={layout.specimenUpperLine3.letterSpacing} fontFamily={previewFontFamily} style={layoutTextStyle(layout.specimenUpperLine3)}>{renderTextSpans("specimenUpperLine3", copy.specimenUpperLine3, 138, "specimenUpperLine3")}</text>
                  </g>
                )}

                {!deletedElements.has("specimenLowerLabel") && (
                  <g {...editableGroupProps("specimenLowerLabel", layout.specimenLowerLabel)} onDoubleClick={() => selectAndEditInline("specimenLowerLabel")}>
                    <text x="28" y="746" fill={layout.specimenLowerLabel.color} fontSize={layout.specimenLowerLabel.fontSize} fontWeight={layout.specimenLowerLabel.fontWeight} style={layoutTextStyle(layout.specimenLowerLabel)}>{renderTextSpans("specimenLowerLabel", copy.specimenLowerLabel, 28, "specimenLowerLabel")}</text>
                  </g>
                )}
                {!deletedElements.has("specimenLowerLine1") && (
                  <g {...editableGroupProps("specimenLowerLine1", layout.specimenLowerLine1)} onDoubleClick={() => selectAndEditInline("specimenLowerLine1")}>
                    <text x="138" y="784" fill={layout.specimenLowerLine1.color} fontSize={layout.specimenLowerLine1.fontSize} fontWeight={layout.specimenLowerLine1.fontWeight} letterSpacing={layout.specimenLowerLine1.letterSpacing} fontFamily={previewFontFamily} style={layoutTextStyle(layout.specimenLowerLine1)}>{renderTextSpans("specimenLowerLine1", copy.specimenLowerLine1, 138, "specimenLowerLine1")}</text>
                  </g>
                )}
                {!deletedElements.has("specimenLowerLine2") && (
                  <g {...editableGroupProps("specimenLowerLine2", layout.specimenLowerLine2)} onDoubleClick={() => selectAndEditInline("specimenLowerLine2")}>
                    <text x="138" y="905" fill={layout.specimenLowerLine2.color} fontSize={layout.specimenLowerLine2.fontSize} fontWeight={layout.specimenLowerLine2.fontWeight} letterSpacing={layout.specimenLowerLine2.letterSpacing} fontFamily={previewFontFamily} style={layoutTextStyle(layout.specimenLowerLine2)}>{renderTextSpans("specimenLowerLine2", copy.specimenLowerLine2, 138, "specimenLowerLine2")}</text>
                  </g>
                )}
                {!deletedElements.has("specimenSymbolLine") && (
                  <g {...editableGroupProps("specimenSymbolLine", layout.specimenSymbolLine)} onDoubleClick={() => selectAndEditInline("specimenSymbolLine")}>
                    <text x="138" y="1030" fill={layout.specimenSymbolLine.color} fontSize={layout.specimenSymbolLine.fontSize} fontWeight={layout.specimenSymbolLine.fontWeight} letterSpacing={layout.specimenSymbolLine.letterSpacing} fontFamily={previewFontFamily} style={layoutTextStyle(layout.specimenSymbolLine)}>{renderTextSpans("specimenSymbolLine", copy.specimenSymbolLine, 138, "specimenSymbolLine")}</text>
                  </g>
                )}

                {!deletedElements.has("specimenWeightLabel") && (
                  <>
                    {specimenWeightRows.map((weight, index) => {
                      const rowId = `specimenWeightLabel:${index}` as const;
                      return (
                        <g
                          key={`label-group-${weight.label}-${weight.value}`}
                          transform={`translate(${layout.specimenWeightLabel.x + 890} ${layout.specimenWeightLabel.y + weight.y + 8})`}
                          data-editor-id={rowId}
                          onPointerDown={(event) => startDrag(event, rowId)}
                          onPointerMove={dragElement}
                          onPointerUp={endDrag}
                          onPointerCancel={endDrag}
                          onPointerEnter={() => setHoveredElement(rowId)}
                          onPointerLeave={() => setHoveredElement((current) => (current === rowId ? null : current))}
                          className="cursor-move"
                        >
                      <text
                        x="0"
                        y="0"
                        fill={layout.specimenWeightLabel.color}
                        fontSize={layout.specimenWeightLabel.fontSize}
                        fontWeight={layout.specimenWeightLabel.fontWeight}
                        fontFamily={previewFontFamily}
                        style={variationTextStyle(weight.variationSettings, weight.fontStyle)}
                      >
                        {weight.label}
                      </text>
                        </g>
                      );
                    })}
                  </>
                )}
                {!deletedElements.has("specimenWeightSample") && <>
                  {specimenWeightRows.map((weight, index) => {
                    const rowId = `specimenWeightSample:${index}` as const;
                    const rowLayout = getLayoutById(rowId) || layout.specimenWeightSample;
                    return (
                      <g key={`weight-row-${weight.label}-${weight.value}`}>
                        {index < specimenWeightRows.length - 1 && (
                          <line
                            x1={SPECIMEN_WEIGHT_SAMPLE_X}
                            y1={weight.y + weight.rowGap * 0.82}
                            x2="1875"
                            y2={weight.y + weight.rowGap * 0.82}
                            stroke={currentSpecimenPalette.divider}
                            strokeWidth="1"
                            opacity="0.55"
                          />
                        )}
                        <g
                          transform={`translate(${layout.specimenWeightSample.x + SPECIMEN_WEIGHT_SAMPLE_X} ${layout.specimenWeightSample.y + weight.y + 12})`}
                          data-editor-id={rowId}
                          style={inlineEditor?.id === rowId ? { opacity: 0 } : undefined}
                          onPointerDown={(event) => startDrag(event, rowId)}
                          onPointerMove={dragElement}
                          onPointerUp={endDrag}
                          onPointerCancel={endDrag}
                          onDoubleClick={() => selectAndEditInline(rowId)}
                          onPointerEnter={() => setHoveredElement(rowId)}
                          onPointerLeave={() => setHoveredElement((current) => (current === rowId ? null : current))}
                          className="cursor-move"
                        >
                          <text
                            x="0"
                            y="0"
                            fill={rowLayout.color}
                            fontSize={rowLayout.fontSize}
                            fontWeight={rowLayout.fontWeight}
                            letterSpacing={rowLayout.letterSpacing}
                            fontFamily={previewFontFamily}
                            style={layoutTextStyle(rowLayout)}
                          >
                            {renderTextSpans(rowId, copy.specimenWeightSample, 0, `specimenWeightSample-${index}`)}
                          </text>
                        </g>
                      </g>
                    );
                  })}
                </>}
              </>
            )}

            {customTextLayers.map((layer) => (
              <g
                key={layer.id}
                {...editableGroupProps(`custom:${layer.id}`, layer)}
                onDoubleClick={() => selectAndEditInline(`custom:${layer.id}`)}
              >
                <text x="0" y="0" fill={layer.color} fontSize={layer.fontSize} fontWeight={layer.fontWeight} letterSpacing={layer.letterSpacing} style={layoutTextStyle(layer)}>
                  {renderTextSpans(`custom:${layer.id}`, layer.text, 0, layer.id)}
                </text>
              </g>
            ))}

            {marqueeRect && (marqueeRect.width > 1 || marqueeRect.height > 1) && (
              <rect
                data-editor-ui="marquee"
                x={marqueeRect.x}
                y={marqueeRect.y}
                width={marqueeRect.width}
                height={marqueeRect.height}
                fill="rgba(59, 130, 246, 0.12)"
                stroke="#3b82f6"
                strokeWidth="2"
                strokeDasharray="10 8"
                pointerEvents="none"
              />
            )}

            {selectionBoxes.length > 0 && (
              <g data-editor-ui="selection">
                {selectionBoxes.map((box) => {
                  const isSelected = selectedElements.has(box.id);
                  return (
                  <g key={box.id}>
                    <rect
                      x={box.x - 8}
                      y={box.y - 8}
                      width={box.width + 16}
                      height={box.height + 16}
                      fill="none"
                      stroke={isSelected ? "#3b82f6" : "#9ca3af"}
                      strokeWidth={isSelected ? "3" : "2"}
                      opacity={isSelected ? "1" : "0.85"}
                      pointerEvents="none"
                    />
                    {isSelected && (
                      <>
                        {resizeHandlesForBox({
                          ...box,
                          x: box.x - 8,
                          y: box.y - 8,
                          width: box.width + 16,
                          height: box.height + 16,
                        }).map((point) => (
                          <rect
                            key={`${box.id}-${point.handle}`}
                            x={point.x - 7}
                            y={point.y - 7}
                            width="14"
                            height="14"
                            rx="2"
                            fill="#ffffff"
                            stroke="#3b82f6"
                            strokeWidth="2"
                            style={{ cursor: resizeHandleCursor(point.handle) }}
                            onPointerDown={(event) => startResize(event, box, point.handle)}
                            onPointerMove={resizeSelection}
                            onPointerUp={endResize}
                            onPointerCancel={endResize}
                          />
                        ))}
                      </>
                    )}
                  </g>
                );
                })}
              </g>
            )}
            {inlineEditor && selectedCanEditText && selectedLayout && (
              <foreignObject
                data-editor-ui="inline-editor"
                x={inlineEditor.x}
                y={inlineEditor.y}
                width={inlineEditor.width}
                height={Math.max(inlineEditor.height, selectedLayout.fontSize * selectedLayout.lineHeight)}
                requiredExtensions="http://www.w3.org/1999/xhtml"
              >
                <div
                  ref={textEditorRef}
                  contentEditable
                  suppressContentEditableWarning
                  onInput={(event) => {
                    const value = event.currentTarget.innerText.replace(/\n$/, "");
                    updateSelectedText(value);
                  }}
                  onBlur={() => setInlineEditor(null)}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") {
                      event.preventDefault();
                      setInlineEditor(null);
                    }
                  }}
                  onPointerDown={(event) => event.stopPropagation()}
                  style={{
                    width: "100%",
                    minHeight: "100%",
                    margin: 0,
                    padding: 0,
                    border: 0,
                    outline: "none",
                    background: "transparent",
                    color: selectedLayout.color,
                    caretColor: selectedLayout.color,
                    fontFamily: previewFontFamily,
                    fontSize: `${selectedLayout.fontSize}px`,
                    fontWeight: selectedLayout.fontWeight,
                    fontStyle: selectedLayout.fontStyle || "normal",
                    fontVariationSettings: selectedLayout.fontVariationSettings || "normal",
                    letterSpacing: `${selectedLayout.letterSpacing}px`,
                    lineHeight: `${selectedLayout.fontSize * selectedLayout.lineHeight}px`,
                    whiteSpace: isSingleLineSpecimenText(selectedElement) ? "pre" : "pre-wrap",
                    wordBreak: "normal",
                    overflowWrap: "normal",
                    overflow: isSingleLineSpecimenText(selectedElement) ? "visible" : "hidden",
                    userSelect: "text",
                    fontKerning: "normal",
                    fontVariantLigatures: "normal",
                    fontFeatureSettings: "normal",
                  }}
                />
              </foreignObject>
            )}
          </svg>
          </div>
        </div>
      </section>
      </div>

      <aside className="bg-white border border-neutral-200/85 rounded-lg h-fit xl:sticky xl:top-24 xl:max-h-[calc(100vh-7rem)] flex flex-col overflow-hidden">
        <div className="p-4 space-y-4 overflow-y-auto">
        {activeTemplate === "technology" && (
          <div className="space-y-3 rounded-md border border-neutral-200/85 bg-white p-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-black text-neutral-800">
                <Palette className="w-3.5 h-3.5" />
                模板配色
              </div>
              <div className="text-[10px] font-mono text-neutral-400">文字 / 标题 / 背景 / 顶栏</div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {technologyPalettes.map((palette) => {
                const active = palette.id === technologyPaletteId;
                return (
                  <button
                    key={palette.id}
                    type="button"
                    onClick={() => applyTechnologyPalette(palette)}
                    className={`rounded border p-2 text-left transition-all hover:-translate-y-0.5 hover:shadow-sm active:translate-y-0 ${
                      active ? "border-neutral-900 bg-neutral-50" : "border-neutral-200 bg-white hover:border-neutral-400"
                    }`}
                  >
                    <div className="flex h-7 overflow-hidden rounded border border-black/5">
                      <span className="flex-1" style={{ backgroundColor: palette.background }} />
                      <span className="flex-1" style={{ backgroundColor: palette.topBar }} />
                      <span className="flex-1" style={{ backgroundColor: palette.text }} />
                      <span className="flex-1" style={{ backgroundColor: palette.accent }} />
                    </div>
                    <div className="mt-1 truncate text-[11px] font-bold text-neutral-700">{palette.name}</div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {activeTemplate === "life" && (
          <div className="space-y-3 rounded-md border border-neutral-200/85 bg-white p-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-black text-neutral-800">
                <Palette className="w-3.5 h-3.5" />
                模板配色
              </div>
              <div className="text-[10px] font-mono text-neutral-400">背景 / 标题 / 卡片 / 描边</div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {lifePalettes.map((palette) => {
                const active = palette.id === lifePaletteId;
                return (
                  <button
                    key={palette.id}
                    type="button"
                    onClick={() => applyLifePalette(palette)}
                    className={`rounded border p-2 text-left transition-all hover:-translate-y-0.5 hover:shadow-sm active:translate-y-0 ${
                      active ? "border-neutral-900 bg-neutral-50" : "border-neutral-200 bg-white hover:border-neutral-400"
                    }`}
                  >
                    <div className="flex h-7 overflow-hidden rounded border border-black/5">
                      <span className="flex-1" style={{ backgroundColor: palette.background }} />
                      <span className="flex-1" style={{ backgroundColor: palette.titleCard }} />
                      <span className="flex-1" style={{ backgroundColor: palette.contentCard }} />
                      <span className="flex-1" style={{ backgroundColor: palette.border }} />
                      <span className="flex-1" style={{ backgroundColor: palette.text }} />
                    </div>
                    <div className="mt-1 truncate text-[11px] font-bold text-neutral-700">{palette.name}</div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {activeTemplate === "specimen" && (
          <div className="space-y-3 rounded-md border border-neutral-200/85 bg-white p-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-black text-neutral-800">
                <Palette className="w-3.5 h-3.5" />
                模板配色
              </div>
              <div className="text-[10px] font-mono text-neutral-400">背景 / 顶栏 / 正文 / 标签</div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {specimenPalettes.map((palette) => {
                const active = palette.id === specimenPaletteId;
                return (
                  <button
                    key={palette.id}
                    type="button"
                    onClick={() => applySpecimenPalette(palette)}
                    className={`rounded border p-2 text-left transition-all hover:-translate-y-0.5 hover:shadow-sm active:translate-y-0 ${
                      active ? "border-neutral-900 bg-neutral-50" : "border-neutral-200 bg-white hover:border-neutral-400"
                    }`}
                  >
                    <div className="flex h-7 overflow-hidden rounded border border-black/5">
                      <span className="flex-1" style={{ backgroundColor: palette.background }} />
                      <span className="flex-1" style={{ backgroundColor: palette.header }} />
                      <span className="flex-1" style={{ backgroundColor: palette.text }} />
                      <span className="flex-1" style={{ backgroundColor: palette.accent }} />
                      <span className="flex-1" style={{ backgroundColor: palette.divider }} />
                    </div>
                    <div className="mt-1 truncate text-[11px] font-bold text-neutral-700">{palette.name}</div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <button
          onClick={addTextLayer}
          className="w-full h-10 rounded border border-neutral-200 bg-white text-neutral-900 text-xs font-bold flex items-center justify-center gap-1.5"
        >
          <Pencil className="w-3.5 h-3.5" />
          新增文字
        </button>

        <div className="rounded-md border border-neutral-200/85 bg-white p-3 space-y-3">
          <div className="flex items-center gap-2 text-xs font-black text-neutral-800">
            <Move className="w-3.5 h-3.5" />
            画布属性
          </div>
          <label className="block text-[11px] font-bold text-neutral-500">
            字体
            <input
              type="text"
              value={fontData.fontName}
              readOnly
              onFocus={(event) => selectInputContents(event.currentTarget)}
              className="mt-1 w-full cursor-not-allowed rounded border border-neutral-200 bg-neutral-50 px-2 py-2 text-xs font-bold text-neutral-500 outline-none"
            />
          </label>

          {selectedPropertyIds.length > 0 && (
            <>
              <div>
                <div className="mb-1.5 text-[11px] font-bold text-neutral-500">Alignment</div>
                <div className="flex items-center gap-3">
                  <div className="inline-flex overflow-hidden rounded-md border border-neutral-200 bg-neutral-100">
                    {alignButton("左对齐", "left", <AlignHorizontalJustifyStart className="h-4 w-4" strokeWidth={2.2} />)}
                    {alignButton("水平居中", "h-center", <AlignHorizontalJustifyCenter className="h-4 w-4" strokeWidth={2.2} />)}
                    {alignButton("右对齐", "right", <AlignHorizontalJustifyEnd className="h-4 w-4" strokeWidth={2.2} />)}
                  </div>
                  <div className="inline-flex overflow-hidden rounded-md border border-neutral-200 bg-neutral-100">
                    {alignButton("上对齐", "top", <AlignVerticalJustifyStart className="h-4 w-4" strokeWidth={2.2} />)}
                    {alignButton("垂直居中", "v-center", <AlignVerticalJustifyCenter className="h-4 w-4" strokeWidth={2.2} />)}
                    {alignButton("下对齐", "bottom", <AlignVerticalJustifyEnd className="h-4 w-4" strokeWidth={2.2} />)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {coordinateField("X", "x")}
                {coordinateField("Y", "y")}
              </div>

              <div className="grid grid-cols-2 gap-2">
                {numericField("字号", "fontSize", { min: 1, step: 1, precision: 0, inputStep: 1 })}
                <label className="block text-[11px] font-bold text-neutral-500">
                  字重
                  <select
                    value={selectedFontWeightValue.mixed || selectedFontVariationValue.mixed || selectedFontStyleValue.mixed ? "" : selectedWeightOptionKey}
                    onChange={(event) => updateSelectedFontWeight(event.target.value)}
                    className={`mt-1 w-full rounded border border-neutral-200 bg-white px-2 py-2 text-xs font-bold outline-none ${
                      selectedFontWeightValue.mixed || selectedFontVariationValue.mixed || selectedFontStyleValue.mixed ? "text-neutral-400" : "text-neutral-900"
                    }`}
                  >
                    {(selectedFontWeightValue.mixed || selectedFontVariationValue.mixed || selectedFontStyleValue.mixed) && (
                      <option value="" disabled>
                        Mixed
                      </option>
                    )}
                    {selectedWeightOptions.map((weight) => (
                      <option key={weight.key} value={weight.key}>
                        {weight.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block text-[11px] font-bold text-neutral-500">
                <span className="flex items-center justify-between">
                  字色
                  {selectedColorValue.mixed && <span className="font-mono text-[10px] text-neutral-400">Mixed</span>}
                </span>
                <div className="mt-1 flex h-[34px] items-center overflow-hidden rounded border border-neutral-200 bg-white transition-colors focus-within:border-blue-500">
                  <div className="relative ml-2 h-6 w-6 shrink-0">
                    <span
                      className="block h-6 w-6 rounded border border-neutral-200 bg-white"
                      style={{ backgroundColor: selectedColorValue.mixed ? "#ffffff" : selectedParsedColor.hex }}
                    />
                    <input
                      type="color"
                      value={selectedParsedColor.hex}
                      onChange={(event) => updateSelectedHexColor(event.target.value)}
                      className="absolute inset-0 h-6 w-6 cursor-pointer opacity-0"
                      aria-label="选择字色"
                    />
                  </div>
                  <input
                    type="text"
                    value={selectedHexText}
                    onFocus={(event) => selectInputContents(event.currentTarget)}
                    onChange={(event) => updateSelectedHexColor(event.target.value)}
                    className={`h-full min-w-0 flex-1 bg-transparent px-3 text-xs font-bold uppercase tracking-normal outline-none ${
                      selectedColorValue.mixed ? "text-neutral-400" : "text-neutral-900"
                    }`}
                    aria-label="十六进制字色"
                  />
                  <div className="h-full w-px bg-neutral-200" />
                  <input
                    type="text"
                    inputMode="numeric"
                    value={selectedOpacityText}
                    onFocus={(event) => selectInputContents(event.currentTarget)}
                    onChange={(event) => updateSelectedColorOpacity(event.target.value)}
                    className={`h-full w-14 bg-transparent px-2 text-right text-xs font-bold outline-none ${
                      selectedColorValue.mixed ? "text-neutral-400" : "text-neutral-900"
                    }`}
                    aria-label="字色透明度"
                  />
                  <span className="pr-3 text-xs font-bold text-neutral-500">%</span>
                </div>
              </label>

              <div className="grid grid-cols-2 gap-2">
                {numericField("字间距", "letterSpacing", { step: 0.05, precision: 2, inputStep: 0.1 })}
                {numericField("行间距", "lineHeight", { min: 0.6, max: 3, step: 0.01, precision: 2, inputStep: 0.05 })}
              </div>
            </>
          )}

        </div>

        <p className="text-[11px] text-neutral-400 font-mono leading-relaxed">{status}</p>
        {error && <p className="text-[11px] text-red-600 font-bold leading-relaxed">{error}</p>}
        </div>

      </aside>
      {false && <section className="bg-white border border-neutral-200/85 rounded-lg p-4 sm:p-5">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-neutral-500" />
            <h3 className="text-xs font-black text-neutral-800 font-mono uppercase tracking-wider">16:9 SVG 样张画布</h3>
          </div>
          <span className="text-[11px] text-neutral-400 font-mono">1920 x 1080 / SVG</span>
        </div>

        <div className="rounded-lg bg-neutral-100 p-2 sm:p-4 overflow-auto">
          <div ref={stageRef} className="relative w-full">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
            width={SVG_WIDTH}
            height={SVG_HEIGHT}
            className="w-full h-auto rounded-md shadow-sm bg-black"
            role="img"
            aria-label={`${fontData.fontName} 快速排版样张`}
          >
            <defs>
              <style>{fontFaceCss}</style>
            </defs>
            {activeTemplate === "technology" ? (
              <>
            <rect width="1920" height="1080" fill="#000000" />
            <rect width="1920" height="210" fill="#5f554f" />

            {!deletedElements.has("brand") && <g {...editableGroupProps("brand", layout.brand)} onDoubleClick={() => selectAndEditInline("brand")}>
              <text x="76" y="137" fill={layout.brand.color} fontSize={layout.brand.fontSize} fontWeight={layout.brand.fontWeight} letterSpacing={layout.brand.letterSpacing}>
                {copy.brand}
              </text>
              <path d="M171 87c27-22 75-22 102 0" fill="none" stroke="#ffffff" strokeWidth="5" strokeLinecap="round" />
              <path d="M157 102c36-32 95-32 131 0" fill="none" stroke="#ffffff" strokeWidth="5" strokeLinecap="round" />
              <path d="M158 151c36 31 94 31 130 0" fill="none" stroke="#ffffff" strokeWidth="5" strokeLinecap="round" />
              <path d="M172 166c27 21 73 21 100 0" fill="none" stroke="#ffffff" strokeWidth="5" strokeLinecap="round" />
            </g>}

            <line x1="522" y1="52" x2="522" y2="180" stroke="#ffffff" strokeWidth="2" opacity="0.9" />
            {!deletedElements.has("family") && <g {...editableGroupProps("family", layout.family)} onDoubleClick={() => selectAndEditInline("family")}>
              <text x="590" y="137" fill={layout.family.color} fontSize={layout.family.fontSize} fontWeight={layout.family.fontWeight} letterSpacing={layout.family.letterSpacing}>
                {copy.family}
              </text>
            </g>}
            <line x1="1075" y1="52" x2="1075" y2="180" stroke="#ffffff" strokeWidth="2" opacity="0.9" />

            {!deletedElements.has("weights") && <g {...editableGroupProps("weights", layout.weights)} onDoubleClick={() => selectAndEditInline("weights")}>
              <text x="1160" y="86" fill="#ffffff" fontSize="29" fontWeight="900">字重</text>
              <text x="1330" y="86" fill={layout.weights.color} fontSize={layout.weights.fontSize} fontWeight={layout.weights.fontWeight} letterSpacing={layout.weights.letterSpacing}>{copy.weights}</text>
            </g>}
            {!deletedElements.has("languages") && <g {...editableGroupProps("languages", layout.languages)} onDoubleClick={() => selectAndEditInline("languages")}>
              <text x="1160" y="160" fill="#ffffff" fontSize="29" fontWeight="900">支持语种</text>
              <text x="1330" y="160" fill={layout.languages.color} fontSize={layout.languages.fontSize} fontWeight={layout.languages.fontWeight} letterSpacing={layout.languages.letterSpacing}>{copy.languages}</text>
            </g>}

            {!deletedElements.has("glyphLabel") && <g {...editableGroupProps("glyphLabel", layout.glyphLabel)}>
              <text x={LEFT_LABEL_ANCHOR_X} y="290" fill={layout.glyphLabel.color} fontSize={layout.glyphLabel.fontSize} fontWeight={layout.glyphLabel.fontWeight} letterSpacing={layout.glyphLabel.letterSpacing} textAnchor="end">字形展示</text>
            </g>}
            {!deletedElements.has("glyphLower") && <g {...editableGroupProps("glyphLower", layout.glyphLower)} onDoubleClick={() => selectAndEditInline("glyphLower")}>
              <text x="168" y="300" fill={layout.glyphLower.color} fontSize={layout.glyphLower.fontSize} fontWeight={layout.glyphLower.fontWeight} letterSpacing={layout.glyphLower.letterSpacing}>
                {copy.glyphLower}
              </text>
            </g>}
            {!deletedElements.has("glyphUpper") && <g {...editableGroupProps("glyphUpper", layout.glyphUpper)} onDoubleClick={() => selectAndEditInline("glyphUpper")}>
              <text x="168" y="360" fill={layout.glyphUpper.color} fontSize={layout.glyphUpper.fontSize} fontWeight={layout.glyphUpper.fontWeight} letterSpacing={layout.glyphUpper.letterSpacing}>
                {copy.glyphUpper}
              </text>
            </g>}
            {!deletedElements.has("glyphNumbers") && <g {...editableGroupProps("glyphNumbers", layout.glyphNumbers)} onDoubleClick={() => selectAndEditInline("glyphNumbers")}>
              <text x="168" y="420" fill={layout.glyphNumbers.color} fontSize={layout.glyphNumbers.fontSize} fontWeight={layout.glyphNumbers.fontWeight} letterSpacing={layout.glyphNumbers.letterSpacing}>
                {copy.glyphNumbers}
              </text>
            </g>}

            {paragraphSlots.map((slot, index) => (
              <g key={`${slot.labelKey}-${slot.paragraphKey}`}>
                {paragraphLabel(slot.labelKey, displayWeights[index]?.label || "", slot.y)}
                {paragraphBody(slot.paragraphKey, slot.y, Boolean(displayWeights[index]))}
              </g>
            ))}

            {!deletedElements.has("largeGlyph") && <g {...editableGroupProps("largeGlyph", layout.largeGlyph)} onDoubleClick={() => selectAndEditInline("largeGlyph")}>
              <text x="1025" y="740" fill={layout.largeGlyph.color} fontSize={layout.largeGlyph.fontSize} fontWeight={layout.largeGlyph.fontWeight} letterSpacing={layout.largeGlyph.letterSpacing}>
                {copy.largeGlyph}
              </text>
            </g>}
            {!deletedElements.has("decorDots") && <g {...editableGroupProps("decorDots", layout.decorDots)}>
              <circle cx="1600" cy="320" r={layout.decorDots.fontSize} fill={layout.decorDots.color} />
              <circle cx="1750" cy="320" r={layout.decorDots.fontSize} fill={layout.decorDots.color} />
            </g>}

            {!deletedElements.has("tagline1") && <g {...editableGroupProps("tagline1", layout.tagline1)} onDoubleClick={() => selectAndEditInline("tagline1")}>
              <text x="1040" y="860" fill={layout.tagline1.color} fontSize={layout.tagline1.fontSize} fontWeight={layout.tagline1.fontWeight} letterSpacing={layout.tagline1.letterSpacing}>
                {copy.tagline1}
              </text>
            </g>}
            {!deletedElements.has("tagline2") && <g {...editableGroupProps("tagline2", layout.tagline2)} onDoubleClick={() => selectAndEditInline("tagline2")}>
              <text x="1040" y="945" fill={layout.tagline2.color} fontSize={layout.tagline2.fontSize} fontWeight={layout.tagline2.fontWeight} letterSpacing={layout.tagline2.letterSpacing}>
                {copy.tagline2}
              </text>
            </g>}
              </>
            ) : activeTemplate === "life" ? (
              <>
                <rect width="1920" height="1080" fill={currentLifePalette.background} />
                <rect x="44" y="76" width="820" height="210" rx="42" fill={currentLifePalette.titleCard} />
                <rect x="44" y="330" width="640" height="640" rx="42" fill={currentLifePalette.contentCard} />
                <rect x="730" y="330" width="330" height="330" rx="42" fill={currentLifePalette.contentCard} />
                <rect x="1090" y="330" width="770" height="330" rx="42" fill={currentLifePalette.contentCard} />
                <rect x="730" y="705" width="1120" height="230" rx="42" fill="none" stroke={currentLifePalette.border} strokeWidth="4" />

                {!deletedElements.has("lifeTitle") && (
                  <g {...editableGroupProps("lifeTitle", layout.lifeTitle)} onDoubleClick={() => selectAndEditInline("lifeTitle")}>
                    <text
                      x="100"
                      y="220"
                      fill={layout.lifeTitle.color}
                      fontSize={layout.lifeTitle.fontSize}
                      fontWeight={layout.lifeTitle.fontWeight}
                      letterSpacing={layout.lifeTitle.letterSpacing}
                    >
                      {copy.lifeTitle}
                    </text>
                  </g>
                )}
                {!deletedElements.has("lifeGlyph") && (
                  <g {...editableGroupProps("lifeGlyph", layout.lifeGlyph)} onDoubleClick={() => selectAndEditInline("lifeGlyph")}>
                    <text
                      x="92"
                      y="820"
                      fill={layout.lifeGlyph.color}
                      fontSize={layout.lifeGlyph.fontSize}
                      fontWeight={layout.lifeGlyph.fontWeight}
                      letterSpacing={layout.lifeGlyph.letterSpacing}
                    >
                      {copy.lifeGlyph}
                    </text>
                  </g>
                )}
                {!deletedElements.has("lifeAa") && (
                  <g {...editableGroupProps("lifeAa", layout.lifeAa)} onDoubleClick={() => selectAndEditInline("lifeAa")}>
                    <text
                      x="770"
                      y="560"
                      fill={layout.lifeAa.color}
                      fontSize={layout.lifeAa.fontSize}
                      fontWeight={layout.lifeAa.fontWeight}
                      letterSpacing={layout.lifeAa.letterSpacing}
                    >
                      {copy.lifeAa}
                    </text>
                  </g>
                )}
                {!deletedElements.has("lifeBody") && (
                  <g {...editableGroupProps("lifeBody", layout.lifeBody)} onDoubleClick={() => selectAndEditInline("lifeBody")}>
                    <text
                      x="1135"
                      y="415"
                      fill={layout.lifeBody.color}
                      fontSize={layout.lifeBody.fontSize}
                      fontWeight={layout.lifeBody.fontWeight}
                      letterSpacing={layout.lifeBody.letterSpacing}
                    >
                      {copy.lifeBody.split("\n").map((line, index) => (
                        <tspan key={`life-body-${index}`} x="1135" dy={index === 0 ? 0 : layout.lifeBody.fontSize * layout.lifeBody.lineHeight}>
                          {line}
                        </tspan>
                      ))}
                    </text>
                  </g>
                )}
                {!deletedElements.has("lifeNumbers") && (
                  <g {...editableGroupProps("lifeNumbers", layout.lifeNumbers)} onDoubleClick={() => selectAndEditInline("lifeNumbers")}>
                    <text
                      x="760"
                      y="870"
                      fill={layout.lifeNumbers.color}
                      fontSize={layout.lifeNumbers.fontSize}
                      fontWeight={layout.lifeNumbers.fontWeight}
                      letterSpacing={layout.lifeNumbers.letterSpacing}
                    >
                      {copy.lifeNumbers}
                    </text>
                  </g>
                )}
              </>
            ) : (
              <>
                <rect width="1920" height="1080" fill="#ffffff" />
                <rect width="1920" height={SPECIMEN_HEADER_HEIGHT} fill={SPECIMEN_BLUE} />

                {!deletedElements.has("brand") && <g {...editableGroupProps("brand", layout.brand)} onDoubleClick={() => selectAndEditInline("brand")}>
                  <text x="44" y="135" fill="#ffffff" fontSize="122" fontWeight="900" letterSpacing="-2" fontFamily={previewFontFamily}>
                    {copy.brand}
                  </text>
                </g>}

                <text x="1320" y="106" fill="#ffffff" fontSize="28" fontWeight="600" fontFamily={previewFontFamily}>字重：{copy.weights}</text>
                <text x="1320" y="142" fill="#ffffff" fontSize="26" fontWeight="500" fontFamily={previewFontFamily}>支持文种：{copy.languages}</text>
                <text x="28" y="352" fill={SPECIMEN_BLUE} fontSize="18" fontWeight="500">{copy.specimenCapitalLabel}</text>
                <text x="138" y="356" fill="#000000" fontSize="104" fontWeight="400" letterSpacing="-4" fontFamily={previewFontFamily}>{copy.specimenUpperLine1}</text>
                <text x="138" y="482" fill="#000000" fontSize="104" fontWeight="400" letterSpacing="-4" fontFamily={previewFontFamily}>{copy.specimenUpperLine2}</text>
                <text x="138" y="608" fill="#000000" fontSize="104" fontWeight="400" letterSpacing="-4" fontFamily={previewFontFamily}>{copy.specimenUpperLine3}</text>
                <text x="28" y="746" fill={SPECIMEN_BLUE} fontSize="18" fontWeight="500">
                  {copy.specimenLowerLabel.split("\n").map((line, index) => (
                    <tspan key={`specimen-lower-label-${index}`} x="28" dy={index === 0 ? 0 : 22}>{line}</tspan>
                  ))}
                </text>
                <text x="138" y="784" fill="#000000" fontSize="96" fontWeight="400" letterSpacing="-3" fontFamily={previewFontFamily}>{copy.specimenLowerLine1}</text>
                <text x="138" y="905" fill="#000000" fontSize="96" fontWeight="400" letterSpacing="-3" fontFamily={previewFontFamily}>{copy.specimenLowerLine2}</text>
                <text x="138" y="1030" fill="#000000" fontSize="96" fontWeight="400" letterSpacing="-3" fontFamily={previewFontFamily}>{copy.specimenSymbolLine}</text>

                {specimenWeightRows.map((weight, index) => (
                  <g key={`${weight.label}-${weight.value}`}>
                    <text x="890" y={weight.y + 8} fill={SPECIMEN_BLUE} fontSize="18" fontWeight="500" fontFamily={previewFontFamily}>{weight.label}</text>
                    <text x={SPECIMEN_WEIGHT_SAMPLE_X} y={weight.y + 12} fill="#000000" fontSize={weight.sampleSize} fontWeight={weight.value} letterSpacing="-1.5" fontFamily={previewFontFamily}>
                      {copy.specimenWeightSample}
                    </text>
                    {index < specimenWeightRows.length - 1 && <line x1="890" y1={weight.y + Math.max(54, weight.sampleSize + 28)} x2="1875" y2={weight.y + Math.max(54, weight.sampleSize + 28)} stroke="#1f1f1f" strokeWidth="1.5" opacity="0.72" />}
                  </g>
                ))}
              </>
            )}

            {customTextLayers.map((layer) => (
              <g
                key={layer.id}
                {...editableGroupProps(`custom:${layer.id}`, layer)}
                onDoubleClick={() => selectAndEditInline(`custom:${layer.id}`)}
              >
                <text
                  x="0"
                  y="0"
                  fill={layer.color}
                  fontSize={layer.fontSize}
                  fontWeight={layer.fontWeight}
                  letterSpacing={layer.letterSpacing}
                >
                  {layer.text.split("\n").map((line, index) => (
                    <tspan key={`${layer.id}-${index}`} x="0" dy={index === 0 ? 0 : layer.fontSize * layer.lineHeight}>
                      {line}
                    </tspan>
                  ))}
                </text>
              </g>
            ))}

            {selectionBoxes.length > 0 && (
              <g data-editor-ui="selection">
                {selectionBoxes.map((box) => (
                  <g key={box.id}>
                    <rect
                      x={box.x - 8}
                      y={box.y - 8}
                      width={box.width + 16}
                      height={box.height + 16}
                      fill="none"
                      stroke="#3b82f6"
                      strokeWidth="3"
                      strokeDasharray={box.id === selectedElement ? "10 8" : "4 6"}
                      pointerEvents="none"
                    />
                    {box.id === selectedElement && (
                      <rect
                        x={box.x + box.width + 4}
                        y={box.y - 22}
                        width="10"
                        height="10"
                        fill="#3b82f6"
                        pointerEvents="none"
                      />
                    )}
                  </g>
                ))}
              </g>
            )}
          </svg>
          {inlineEditor && selectedCanEditText && selectedLayout && (
            <textarea
              ref={textEditorRef}
              value={selectedTextValue}
              onChange={(event) => updateSelectedText(event.target.value)}
              onBlur={() => setInlineEditor(null)}
              onKeyDown={(event) => {
                if (event.key === "Escape") setInlineEditor(null);
              }}
              onPointerDown={(event) => event.stopPropagation()}
              className="absolute z-20 resize-none overflow-hidden rounded-none border-0 bg-transparent p-0 outline-none"
              style={{
                left: inlineEditor.left,
                top: inlineEditor.top,
                width: inlineEditor.width,
                height: inlineEditor.height,
                backgroundColor: "transparent",
                boxShadow: "0 0 0 1px #3b82f6",
                boxSizing: "border-box",
                caretColor: selectedLayout.color,
                fontFamily: previewFontFamily,
                fontSize: Math.max(12, selectedLayout.fontSize * ((svgRef.current?.getBoundingClientRect().width || SVG_WIDTH) / SVG_WIDTH)),
                fontWeight: selectedLayout.fontWeight,
                fontStyle: selectedLayout.fontStyle || "normal",
                fontVariationSettings: selectedLayout.fontVariationSettings || "normal",
                letterSpacing: selectedLayout.letterSpacing * ((svgRef.current?.getBoundingClientRect().width || SVG_WIDTH) / SVG_WIDTH),
                lineHeight: selectedLayout.lineHeight,
                color: selectedLayout.color,
              }}
            />
          )}
          </div>
        </div>
      </section>}
    </div>
  );
}
