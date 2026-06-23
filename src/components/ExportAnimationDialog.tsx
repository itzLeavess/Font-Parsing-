import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, X } from "lucide-react";
import {
  AnimationExportSettings,
  AxisAnimationSettings,
  ExportFormat,
  ExportProgress,
  exportMP4,
  exportWebM,
  getFrameAxisValues,
  getTotalFrames,
  isVideoExportSupported,
  renderFrameToCanvas,
  VariableAxisOption,
} from "../utils/animationExport";
import { EasingName } from "../utils/easing";

interface ExportAnimationDialogProps {
  open: boolean;
  onClose: () => void;
  onExportStart?: () => void;
  fontFamily: string;
  fontBuffer?: ArrayBuffer;
  axes: VariableAxisOption[];
  previewText: string;
  previewSize: number;
  letterSpacing: number;
  lineHeight: number;
  textColor: string;
  textAlign: "left" | "center" | "right";
  verticalAlign: "top" | "middle" | "bottom";
  backgroundColor: string;
  previewRect?: DOMRect | null;
  axisConfigs: Array<AxisAnimationSettings & { enabled: boolean; fixedValue: number }>;
  duration: number;
  fps: number;
  cycles: number;
  loopMode: "pingpong" | "once";
  sizeRatio: SizeRatio;
}

type SizeRatio = "auto" | "1:1" | "4:3" | "3:4" | "16:9" | "9:16";
type VideoQuality = "small" | "balanced" | "high" | "max";

const fallbackText = "ABCDEFGHIJKL\n0123456789\nabcdefghijkl";

const easingOptions: Array<{ value: EasingName; label: string }> = [
  { value: "linear", label: "线性" },
  { value: "quad", label: "柔和" },
  { value: "cubic", label: "明显" },
  { value: "quart", label: "强烈" },
  { value: "quint", label: "冲击" },
  { value: "easeIn", label: "渐入" },
  { value: "easeOut", label: "渐出" },
  { value: "easeInOut", label: "渐入渐出" },
];

const getFormatLabel = (format: ExportFormat) => {
  if (format === "webm") return "WebM 视频";
  return "MP4 视频";
};

const videoQualityOptions: Array<{ value: VideoQuality; label: string; description: string; bitrate: number; targetHeight: number }> = [
  { value: "small", label: "小文件", description: "480P，体积更小", bitrate: 4_000_000, targetHeight: 480 },
  { value: "balanced", label: "均衡", description: "720P，清晰度和体积平衡", bitrate: 8_000_000, targetHeight: 720 },
  { value: "high", label: "高清", description: "1080P，文件更大", bitrate: 14_000_000, targetHeight: 1080 },
  { value: "max", label: "超清", description: "2K，最高分辨率和码率", bitrate: 28_000_000, targetHeight: 1440 },
];

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

const getAxisRange = (axes: VariableAxisOption[], tag: string) => {
  const axis = axes.find((candidate) => candidate.tag.toLowerCase() === tag.toLowerCase());
  if (!axis) return null;
  return {
    min: Math.min(axis.min, axis.max),
    max: Math.max(axis.min, axis.max),
  };
};

const formatFontWeightDescriptor = (axes: VariableAxisOption[]) => {
  const range = getAxisRange(axes, "wght");
  if (!range) return "1 1000";
  return `${Math.max(1, Math.round(range.min))} ${Math.min(1000, Math.round(range.max))}`;
};

const formatFontStretchDescriptor = (axes: VariableAxisOption[]) => {
  const range = getAxisRange(axes, "wdth");
  if (!range) return "25% 151%";
  return `${Math.max(1, range.min)}% ${Math.max(1, range.max)}%`;
};

const formatFontStyleDescriptor = (axes: VariableAxisOption[]) => {
  const range = getAxisRange(axes, "slnt");
  if (!range) return "normal";
  return `oblique ${range.min}deg ${range.max}deg`;
};

export default function ExportAnimationDialog({
  open,
  onClose,
  onExportStart,
  fontFamily,
  fontBuffer,
  axes,
  previewText,
  previewSize,
  letterSpacing,
  lineHeight,
  textColor,
  textAlign,
  verticalAlign,
  backgroundColor,
  previewRect,
  axisConfigs,
  duration,
  fps,
  cycles,
  loopMode,
  sizeRatio,
}: ExportAnimationDialogProps) {
  const animationRef = useRef<number>(0);
  const [format, setFormat] = useState<ExportFormat>("mp4");
  const [videoQuality, setVideoQuality] = useState<VideoQuality>("max");
  const [previewAxisValues, setPreviewAxisValues] = useState<Record<string, number>>({});
  const [progress, setProgress] = useState<ExportProgress>({ status: "idle", message: "", percent: 0 });
  const [fontDataUrl, setFontDataUrl] = useState("");

  const selectedQuality = useMemo(() => {
    return videoQualityOptions.find((option) => option.value === videoQuality) || videoQualityOptions[1];
  }, [videoQuality]);

  const exportSize = useMemo(() => {
    const maxWidth = 2560;
    const maxHeight = 1440;
    const targetHeight = Math.min(selectedQuality.targetHeight, maxHeight);
    const normalizeSize = (width: number, height: number) => {
      const scaleDown = Math.min(1, maxWidth / width, maxHeight / height);
      return {
        width: Math.max(320, Math.round(width * scaleDown)),
        height: Math.max(180, Math.round(height * scaleDown)),
      };
    };

    const currentWidth = Math.min(1920, Math.max(320, Math.round(previewRect?.width || 960)));
    const currentHeight = Math.min(1080, Math.max(180, Math.round(previewRect?.height || 540)));

    const currentRatio = currentWidth / currentHeight || 16 / 9;
    if (sizeRatio === "auto") {
      const height = targetHeight;
      return normalizeSize(Math.round(height * currentRatio), height);
    }

    const ratio = sizeRatio === "1:1"
      ? 1
      : sizeRatio === "4:3"
        ? 4 / 3
        : sizeRatio === "3:4"
          ? 3 / 4
          : sizeRatio === "9:16"
            ? 9 / 16
            : 16 / 9;
    const height = targetHeight;
    return normalizeSize(Math.round(height * ratio), height);
  }, [previewRect, selectedQuality.targetHeight, sizeRatio]);

  const previewAspectRatio = useMemo(() => `${exportSize.width} / ${exportSize.height}`, [exportSize.height, exportSize.width]);
  const previewWidth = useMemo(() => `min(100%, calc(62vh * ${exportSize.width / exportSize.height}))`, [exportSize.height, exportSize.width]);

  const enabledAxes = useMemo(() => axisConfigs.filter((axis) => axis.enabled), [axisConfigs]);
  const fixedAxisValues = useMemo(() => (
    Object.fromEntries(axisConfigs.filter((axis) => !axis.enabled).map((axis) => [axis.tag, axis.fixedValue]))
  ), [axisConfigs]);

  const settings = useMemo<AnimationExportSettings>(() => ({
    format,
    axes: enabledAxes.map(({ enabled: _enabled, ...axis }) => axis),
    duration,
    fps,
    loopMode,
    cycles,
    width: exportSize.width,
    height: exportSize.height,
    videoBitrate: selectedQuality.bitrate,
    backgroundColor,
    transparentBackground: false,
  }), [backgroundColor, cycles, duration, enabledAxes, exportSize.height, exportSize.width, format, fps, loopMode, selectedQuality.bitrate]);

  const totalFrames = getTotalFrames(settings);
  const isBusy = ["rendering", "exporting"].includes(progress.status);
  const webmSupported = isVideoExportSupported("webm");
  const mp4Supported = isVideoExportSupported("mp4");
  const maxFrames = 600;
  const previewVariationSettings = useMemo(() => (
    Object.entries(previewAxisValues)
      .map(([tag, value]) => `"${tag}" ${value}`)
      .join(", ")
  ), [previewAxisValues]);

  useEffect(() => {
    if (!open) return;
    setProgress({ status: "idle", message: "", percent: 0 });
  }, [open]);

  useEffect(() => {
    if (!fontBuffer) {
      setFontDataUrl("");
      return;
    }

    let cancelled = false;
    const reader = new FileReader();
    reader.onload = () => {
      if (!cancelled) setFontDataUrl(typeof reader.result === "string" ? reader.result : "");
    };
    reader.onerror = () => {
      if (!cancelled) setFontDataUrl("");
    };
    reader.readAsDataURL(new Blob([fontBuffer], { type: "font/ttf" }));
    return () => {
      cancelled = true;
      if (reader.readyState === FileReader.LOADING) reader.abort();
    };
  }, [fontBuffer]);

  const validate = useCallback(() => {
    if (!fontBuffer) return "当前没有上传字体";
    if (axes.length === 0) return "当前字体不是可变字体，无法导出轴变化动画";
    if (enabledAxes.length === 0) return "请至少选择一条参与动画的可变轴";
    if (duration < 1 || duration > 10) return "持续时间需在 1 - 10 秒之间";
    if (cycles < 1 || cycles > 8) return "来回次数需在 1 - 8 之间";
    if (totalFrames > maxFrames) return `总帧数过高，请降低持续时间或 FPS（当前格式上限 ${maxFrames} 帧）`;
    const maxPixels = 2560 * 1440;
    if (exportSize.width * exportSize.height > maxPixels) return "导出尺寸过大，请降低精度或缩小外部预览区域后再导出";
    if (format === "webm" && !webmSupported) return "当前浏览器不支持 WebM 导出";
    if (format === "mp4" && !mp4Supported) return "当前浏览器暂不支持 MP4 导出，请使用 WebM";
    return "";
  }, [axes.length, cycles, duration, enabledAxes.length, exportSize, fontBuffer, format, maxFrames, mp4Supported, totalFrames, webmSupported]);

  const ensureFontLoaded = useCallback(async () => {
    if (!fontBuffer) throw new Error("当前没有上传字体");
    try {
      await document.fonts.load(`600 ${previewSize}px "${fontFamily}"`, previewText || fallbackText);
      await document.fonts.ready;
    } catch {
      const face = new FontFace(fontFamily, fontBuffer.slice(0), {
        weight: formatFontWeightDescriptor(axes),
        stretch: formatFontStretchDescriptor(axes),
        style: formatFontStyleDescriptor(axes),
      });
      await face.load();
      document.fonts.add(face);
      await document.fonts.ready;
    }
  }, [axes, fontBuffer, fontFamily, previewSize, previewText]);

  const renderFrameTo = useCallback(async (canvas: HTMLCanvasElement, frameIndex: number, frameCount: number, frameSettings: AnimationExportSettings) => {
    const axisValues = { ...fixedAxisValues, ...getFrameAxisValues(frameSettings, frameIndex, frameCount) };
    if (canvas.width !== frameSettings.width) canvas.width = frameSettings.width;
    if (canvas.height !== frameSettings.height) canvas.height = frameSettings.height;
    await renderFrameToCanvas({
      canvas,
      fontFamily,
      fontBuffer,
      fontDataUrl,
      preferSvg: false,
      variableAxes: axes,
      sourceWidth: previewRect?.width,
      sourceHeight: previewRect?.height,
      text: previewText || fallbackText,
      fontSize: previewSize,
      letterSpacing,
      lineHeight,
      color: textColor,
      textAlign,
      verticalAlign,
      axisValues,
      backgroundColor: frameSettings.backgroundColor,
      transparentBackground: false,
    });
  }, [axes, fixedAxisValues, fontBuffer, fontDataUrl, fontFamily, letterSpacing, lineHeight, previewRect?.height, previewRect?.width, previewSize, previewText, textAlign, textColor, verticalAlign]);

  const startPreview = useCallback(() => {
    cancelAnimationFrame(animationRef.current);
    if (enabledAxes.length === 0) return;

    const startedAt = performance.now();
    const frameCount = Math.max(2, Math.round(settings.duration * 60));

    const tick = (time: number) => {
      const elapsed = ((time - startedAt) / 1000) % settings.duration;
      const frameIndex = Math.min(frameCount - 1, Math.floor((elapsed / settings.duration) * frameCount));
      setPreviewAxisValues({ ...fixedAxisValues, ...getFrameAxisValues(settings, frameIndex, frameCount) });
      animationRef.current = requestAnimationFrame(tick);
    };

    setPreviewAxisValues({ ...fixedAxisValues, ...Object.fromEntries(enabledAxes.map((axis) => [axis.tag, axis.startValue])) });
    animationRef.current = requestAnimationFrame(tick);
  }, [enabledAxes, fixedAxisValues, settings]);

  useEffect(() => {
    return () => cancelAnimationFrame(animationRef.current);
  }, []);

  useEffect(() => {
    if (!open || isBusy) {
      cancelAnimationFrame(animationRef.current);
      return;
    }
    startPreview();
  }, [isBusy, open, startPreview]);

  const exportAnimation = useCallback(async () => {
    const error = validate();
    if (error) {
      setProgress({ status: "error", message: error, percent: 0 });
      return;
    }

    const canvas = document.createElement("canvas");
    cancelAnimationFrame(animationRef.current);
    onExportStart?.();
    setProgress({ status: "exporting", message: "准备导出", percent: 0 });

    try {
      await ensureFontLoaded();
      const render = (frameIndex: number, frameCount: number) => renderFrameTo(canvas, frameIndex, frameCount, settings);
      if (format === "webm") {
        await exportWebM(canvas, settings, render, setProgress);
      } else {
        await exportMP4(canvas, settings, render, setProgress);
      }
      setProgress({ status: "success", message: "导出完成", percent: 100 });
      startPreview();
    } catch (error) {
      setProgress({ status: "error", message: error instanceof Error ? error.message : "导出失败", percent: 0 });
    }
  }, [ensureFontLoaded, format, onExportStart, renderFrameTo, settings, startPreview, validate]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[300] bg-black/35 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-6xl max-h-[92vh] overflow-hidden bg-white rounded-lg border border-neutral-200 shadow-xl flex flex-col">
        <div className="px-5 py-4 border-b border-neutral-100 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-extrabold text-neutral-900 font-mono tracking-wider">导出动画</h3>
            <p className="text-[11px] text-neutral-400 mt-1">按帧计算可变轴曲线，导出时在前端绘制并合成。</p>
          </div>
          <button type="button" onClick={onClose} disabled={isBusy} className="w-8 h-8 rounded border border-neutral-200 flex items-center justify-center hover:bg-neutral-50 disabled:opacity-50 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-auto">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1.5 block">
              <span className="text-[10px] text-neutral-500 font-mono font-bold">导出格式</span>
              <select value={format} onChange={(e) => setFormat(e.target.value as ExportFormat)} disabled={isBusy} className="w-full h-9 rounded border border-neutral-200 bg-neutral-50 px-2 text-xs font-bold disabled:opacity-50">
                <option value="webm">WebM 视频</option>
                <option value="mp4">MP4 视频{mp4Supported ? "" : "（当前浏览器不支持）"}</option>
              </select>
            </label>
            <label className="space-y-1.5 block">
              <span className="text-[10px] text-neutral-500 font-mono font-bold">视频精度</span>
              <select value={videoQuality} onChange={(e) => setVideoQuality(e.target.value as VideoQuality)} disabled={isBusy} className="w-full h-9 rounded border border-neutral-200 bg-neutral-50 px-2 text-xs font-bold disabled:opacity-50">
                {videoQualityOptions.map((option) => (
                  <option key={option.value} value={option.value}>{option.label} - {option.description}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="rounded border border-neutral-200 bg-neutral-50/60 p-3 grid grid-cols-2 sm:grid-cols-4 gap-3 text-[10px] font-mono">
            <div>
              <span className="block text-neutral-400 font-bold">导出尺寸</span>
              <span className="text-neutral-800 font-extrabold">{exportSize.width} x {exportSize.height}</span>
            </div>
            <div>
              <span className="block text-neutral-400 font-bold">时间 / FPS</span>
              <span className="text-neutral-800 font-extrabold">{duration}s / {fps}</span>
            </div>
            <div>
              <span className="block text-neutral-400 font-bold">循环</span>
              <span className="text-neutral-800 font-extrabold">{loopMode === "pingpong" ? "往返" : "单程"} · {cycles} 次</span>
            </div>
            <div>
              <span className="block text-neutral-400 font-bold">帧数 / 码率</span>
              <span className="text-neutral-800 font-extrabold">{totalFrames} 帧 · {Math.round(selectedQuality.bitrate / 1_000_000)} Mbps</span>
            </div>
          </div>

          <div className="rounded border border-neutral-200 p-3">
            <div className="text-[10px] text-neutral-500 font-mono font-bold mb-2">动画轴设置来自外部预览区</div>
            <div className="flex flex-wrap gap-2">
              {axisConfigs.map((axis) => (
                <span key={axis.tag} className={`text-[10px] font-mono font-bold px-2 py-1 rounded border ${axis.enabled ? "bg-blue-50 text-blue-700 border-blue-100" : "bg-neutral-50 text-neutral-400 border-neutral-200"}`}>
                  {axis.enabled ? `${axis.tag}: ${axis.startValue} -> ${axis.endValue}` : `${axis.tag}: 固定 ${axis.fixedValue}`}
                </span>
              ))}
            </div>
          </div>

          {progress.message && (
            <div className={`text-xs font-mono ${progress.status === "error" ? "text-red-600" : "text-neutral-500"}`}>
              {progress.message} {progress.percent > 0 && `${progress.percent}%`}
            </div>
          )}
        </div>

        <div className="px-5 py-4 border-t border-neutral-100 flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} disabled={isBusy} className="h-9 px-4 rounded border border-neutral-200 text-xs font-bold text-neutral-600 hover:bg-neutral-50 disabled:opacity-50">取消</button>
          <button type="button" onClick={exportAnimation} disabled={isBusy} className="h-9 px-4 rounded bg-neutral-900 text-white text-xs font-bold hover:bg-neutral-800 disabled:opacity-50 flex items-center gap-2">
            <Download className="w-3.5 h-3.5" />
            导出 {getFormatLabel(format)}
          </button>
        </div>
      </div>
    </div>
  );
}
