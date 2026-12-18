import { musicCreditLine } from "./core/onlineMusic";
import UpdateDialog from "./components/UpdateDialog";
import TemplateDialog from "./components/TemplateDialog";
import SpeechDialog from "./components/SpeechDialog";
import SpeechSetup from "./components/SpeechSetup";
import AudioMixDialog from "./components/AudioMixDialog";
import DerivativeDialog from "./components/DerivativeDialog";
import { version as appVersion } from "../package.json";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  AudioLines,
  Check,
  CheckCircle2,
  ChevronDown,
  CloudOff,
  Download,
  FilePlus2,
  Captions,
  Clapperboard,
  FolderOpen,
  Info,
  Keyboard,
  LoaderCircle,
  Monitor,
  Music2,
  Shapes,
  Play,
  Save,
  Settings2,
  Sparkles,
  Subtitles,
  Type,
  Upload,
  Video,
  WandSparkles,
  X,
} from "lucide-react";
import { useEditorStore } from "./editor/store";
import { assistantMediaSelection } from "./core/assistantEdits";
import type { AssistantMediaSelection } from "./core/assistantTypes";
import { usePreviewProxies } from "./editor/usePreviewProxies";
import { setPluginProjectReady } from "./editor/pluginBridge";
import {
  clone,
  createTrack,
  formatTime,
  id,
  projectDuration,
  validateProject,
} from "./core/model";
import type {
  CapcutImportSelection,
  Clip,
  ExportOptions,
  ExportProgress,
  MediaAsset,
  Project,
  RecentProject,
} from "./core/types";
import { detachLinkedAudio } from "./core/timelineEdits";
import { parseSubtitles, stringifySubtitles } from "./core/subtitles";
import { importCapcutDraft, importCapcutTimelines, type CapcutImportResult } from "./core/capcutImport";
import { MAX_PROJECT_TIMELINES } from "./core/projectTimelines";
import SubtitlePanel from "./components/SubtitlePanel";
import PackageDialog from "./components/PackageDialog";
import { resolveExportRange, selectedClipRange } from "./core/exportRange";
import AssistantPanel from "./components/AssistantPanel";
import AssetLibrary from "./components/AssetLibrary";
import { RESSOA_CODEX_AGENT_ENABLED } from "./ressoa/flags"; // RESSOA
import YoutubeDialog from "./ressoa/YoutubeDialog"; // RESSOA: baixar do YouTube
import { buildCutsProject, buildSingleCutProject } from "./ressoa/cuts/buildCutsProject"; // RESSOA (Fase 2b) + "já é um corte"
import { recaptionTimeline, timelineVideoPath } from "./ressoa/cuts/recaption"; // RESSOA (Fase 2b)
import { appendCutsToProject } from "./ressoa/cuts/buildCutsProject"; // RESSOA: "Mais cortes"
import { ManualCutBar, useManualCut } from "./ressoa/cuts/ManualCutBar"; // RESSOA: Entrada/Saída no vídeo completo
import { useClosedTabs } from "./ressoa/workspace/closedTabs"; // RESSOA: fechar a aba do corte
import { projectTimelineLabels as timelineLabelsForTabs } from "./core/projectTimelines"; // RESSOA: abas fechadas
import { MoreCutsDialog } from "./ressoa/cuts/MoreCutsDialog"; // RESSOA: "Mais cortes"
import { CaptionStudio } from "./ressoa/captions/CaptionStudio"; // RESSOA (Fase 5)
import { TranscribeHere } from "./ressoa/workspace/TranscribeHere"; // RESSOA: "já é um corte" pela Mídia
import { levelAudio } from "./ressoa/edit/levels"; // RESSOA: níveis medidos (voz igual, trilha 13 dB abaixo)
import { findFaceZones } from "./ressoa/captions/faceAvoid"; // RESSOA: legenda longe do rosto
import { styleTargets } from "./ressoa/captions/applyStyle";
import { applyStyleToProject, canvasMeasure, deleteSavedTemplate, loadProjectStyle, loadSavedTemplates, saveProjectStyle, saveTemplate } from "./ressoa/captions/applyStyle"; // RESSOA (Fase 5)
import { timelineWords, type CaptionWord } from "./ressoa/captions/engine"; // RESSOA (Fase 5)
import { preloadCaptionFonts } from "./ressoa/captions/textFont"; // RESSOA (Fase 5)
import type { CaptionEditsData } from "./ressoa/types"; // RESSOA (Fase 5)
import type { StyleScope } from "./ressoa/captions/applyStyle"; // RESSOA
import { BUILT_IN_TEMPLATES, type CaptionTemplate } from "./ressoa/captions/templates"; // RESSOA
import { EditStudio } from "./ressoa/edit/EditStudio"; // RESSOA (Fase 6)
import { RessoaRail, type RessoaStep } from "./ressoa/workspace/RessoaRail"; // RESSOA: trilho de etapas
import { useCutsJob } from "./ressoa/cutsJob"; // RESSOA: trabalho da etapa Vídeo (segue com a tela fechada)
import { analyzeRecorteFaces, analyzeSpeakerTrack } from "./ressoa/edit/recorteFaces"; // RESSOA: recorte (rosto -> caixa alta/larga) e sempre enquadrar
import { FOLLOW_SAMPLE_SECONDS } from "./ressoa/edit/followSpeaker"; // RESSOA: sempre enquadrar quem fala
import { applySilhouettesToProject, silhouetteRequests, silhouetteTargets, silhouetteTimes, type SilhouetteRequest } from "./ressoa/edit/silhouette"; // RESSOA: silhueta branca
import { applyPopOutToProject, applyRecorteToProject, popOutPlan, recorteSampleTimes, removeRecorteFromProject } from "./ressoa/edit/recorteProject"; // RESSOA: recorte
import { makePersonMatte } from "./ressoa/edit/personMatte"; // RESSOA: recorte (pessoa saindo da caixa)
import { CutsPanel } from "./ressoa/workspace/CutsPanel"; // RESSOA
import { PublishPanel } from "./ressoa/workspace/PublishPanel"; // RESSOA
import { RessoaEmpty } from "./ressoa/workspace/RessoaEmpty"; // RESSOA
import { useRessoaVideo } from "./ressoa/workspace/useRessoaVideo"; // RESSOA
import { cutCards, loadCutStatuses, saveCutStatus, type CutStatus } from "./ressoa/workspace/cuts"; // RESSOA
import { publishCuts } from "./ressoa/workspace/publish"; // RESSOA
import { applyEditToProject, loadProjectEdit, saveProjectEdit, type EditScope, type EditTemplate } from "./ressoa/edit/applyEdit"; // RESSOA (Fase 6)
import { normalizeRecorte, type RecorteSettings } from "./ressoa/edit/recorte"; // RESSOA: recorte
import type { EditModel } from "./ressoa/edit/editModels"; // RESSOA: estilos (legenda + recorte + edição)
import { accentColor } from "./ressoa/edit/transitions"; // RESSOA (Fase 6b)
import { prepareOverlays } from "./ressoa/edit/overlayAssets"; // RESSOA (Fase 7)
import { cleanContent, cleanProject, findRemovals, wordsInClips } from "./ressoa/cuts/cleanSpeech"; // RESSOA (Fase 8)
import { applyPiecesToContent, type PlacedPiece } from "./ressoa/edit/pieces"; // RESSOA (Fase 8)
import { timelineContent } from "./core/projectTimelines"; // RESSOA (Fase 8)
import { soundsInUse, type SoundId } from "./ressoa/edit/sounds";
import { AudioTools, TextTools, ToolSwitch } from "./ressoa/tools/RessoaToolPanels";
import { AiKeysPanel } from "./ressoa/settings/AiKeysPanel"; // RESSOA: chaves de IA (modo local) // RESSOA: Texto e Áudio para cortes
import { addSermonText, hookFromTimeline, loadSermonInfo, saveSermonInfo, SERMON_TEXTS, type SermonInfo, type SermonTextKind } from "./ressoa/tools/sermonText";
import { cutRange, placeMusicInCut, placeSoundAt } from "./ressoa/tools/cutAudio";
import { findBundledTrack } from "./ressoa/edit/bundledMusic";
import { timelineWords as wordsOnTimeline } from "./ressoa/edit/recorteProject";
import { effectiveMusicPick, loadMusicPick, musicPickGain, musicPickName, resolveMusicPick, saveMusicPick, type MusicPick } from "./ressoa/edit/musicPick";
import type { BuiltinAsset } from "./core/builtinAssets";
import MediaLibrary from "./components/MediaLibrary";
import SourcePreview from "./components/SourcePreview";
import EditorWorkspace from "./components/EditorWorkspace";
import TimelineTabs from "./components/TimelineTabs";
import BeatTools from "./components/BeatTools";
import Timeline from "./components/Timeline";
import EffectsPanel from "./components/EffectsPanel";
import { TextLibrary, TransitionLibrary } from "./components/CreativeLibrary";
import { addTextPreset, applyTransition, type TextPreset, type TransitionId } from "./core/creativePresets";
import Player, { AgentPlanPreview } from "./components/Player";
import Inspector from "./components/Inspector";
import { useUITranslation, translateUI, useTranslation, useLanguageStore, type LanguagePreference, type TranslationKey } from "./i18n";
import { createEditorProject } from "./editor/localizedDefaults";
import { localizeMessage } from "./i18n/messages";
import "./styles.css";
type Modal = "updates" | "templates" | "reverse" | "freeze" | "package" | "export" | "settings" | "shortcuts" | "about" | "capcut" | "normalize" | "duck" | "speech-setup" | "agent-speech-setup" | null;
type PendingCapcutImport = {
  selection: CapcutImportSelection;
  capturedProject: Project;
};
const shortcuts: Array<[TranslationKey, string]> = [
  ["shortcuts.playPause", "Space"],
  ["shortcuts.split", "⌘ / Ctrl + B"],
  ["shortcuts.deleteClip", "Delete / Backspace"],
  ["shortcuts.undoRedo", "⌘ + Z / ⇧ + ⌘ + Z"],
  ["shortcuts.copyPaste", "⌘ + C / ⌘ + V"],
  ["shortcuts.duplicate", "⌘ / Ctrl + D"],
  ["shortcuts.selectAll", "⌘ / Ctrl + A"],
  ["shortcuts.prevNextFrame", "← / →"],
  ["shortcuts.newOpenSave", "⌘ + N / O / S"],
  ["shortcuts.importExport", "⌘ + I / E"],
  ["shortcuts.zoomInOut", "+ / −"],
  ["shortcuts.jumpStartEnd", "Home / End"],
];
function ModalShell({
  title,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`modal ${wide ? "modal-wide" : ""}`}
      >
        <header>
          <h2>{title}</h2>
          <button aria-label={t("dialog.close")} onClick={onClose}>
            <X size={18} />
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}
function ExportDialog({
  project,
  selectedIds,
  onClose,
  notify,
}: {
  project: Project;
  selectedIds: string[];
  onClose: () => void;
  notify: (message: string) => void;
}) {
  const ui = useUITranslation();
  const [options, setOptions] = useState<ExportOptions>({
      path: "",
      width: project.width + (project.width % 2),
      height: project.height + (project.height % 2),
      fps: project.fps,
      quality: "standard",
      format: "mp4",
      encoder: "software",
    }),
    [progress, setProgress] = useState<ExportProgress | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [scope, setScope] = useState("all");
  const [videoToolbox, setVideoToolbox] = useState(false);
  const exportName = project.otherTimelines?.length ? `${project.name} - ${project.activeTimeline?.name}` : project.name;
  const [rangeStart, setRangeStart] = useState("0"), [rangeEnd, setRangeEnd] = useState(String(projectDuration(project)));
  const selectedRange = selectedClipRange(project, selectedIds);
  const rangeOptions = scope === "all" ? undefined : scope === "selected" ? selectedRange : { start: Number(rangeStart), end: Number(rangeEnd) };
  const exportDuration = rangeOptions ? Math.max(0, rangeOptions.end - rangeOptions.start) : projectDuration(project);
  const musicCredits = [...new Set(project.clips.filter(clip => {
    const track = project.tracks.find(item => item.id === clip.trackId);
    return clip.assetId && !clip.muted && track && !track.muted &&
      (!rangeOptions || clip.start < rangeOptions.end && clip.start + clip.duration > rangeOptions.start);
  }).flatMap(clip => {
    const credit = project.assets.find(asset => asset.id === clip.assetId)?.musicCredit;
    return credit?.license === "CC BY" ? [musicCreditLine(credit) +
      ui(" · 在视频中用作配乐，可能经过剪裁、音量调整及淡化。", " · Used as background music; may be trimmed, faded and mixed.")] : [];
  }))];
  const [musicCreditStatus, setMusicCreditStatus] = useState("");
  const job = useRef<string | null>(null);
  const exporting =
    busy &&
    !["complete", "error", "cancelled"].includes(progress?.status ?? "");
  useEffect(
    () =>
      window.editorAPI?.onExportProgress((event) => {
        if (!job.current || event.jobId === job.current) {
          setProgress(event);
          if (["complete", "error", "cancelled"].includes(event.status)) {
            setBusy(false);
            if (event.status === "error") setError(event.message ?? translateUI("导出失败", "Export failed"));
          }
        }
      }),
    [],
  );
  useEffect(() => {
    let subscribed = true;
    void window.editorAPI?.getExportEncoders?.().then(result => {
      if (subscribed) setVideoToolbox(result.videoToolbox);
    }).catch(() => {});
    return () => { subscribed = false; };
  }, []);
  const choose = async () => {
    try {
      const path = await window.editorAPI?.chooseExportPath(
        exportName,
        options.format,
      );
      if (path) setOptions((p) => ({ ...p, path }));
    } catch (error) {
      setError(String(error));
    }
  };
  const exportVideo = async () => {
    if (!window.editorAPI) {
      setError(ui("视频导出需要桌面版和本地 FFmpeg。", "Video export requires the desktop app and local FFmpeg."));
      return;
    }
    try {
      setError("");
      if (scope === "selected" && !selectedRange) throw new Error(ui("请先选择时间线片段", "Select timeline clips first"));
      if (scope === "custom" && (!rangeStart.trim() || !rangeEnd.trim())) throw new Error(ui("请填写区间起止时间", "Enter the range start and end times"));
      resolveExportRange(project, { ...options, range: rangeOptions });
      let path = options.path;
      if (!path) {
        path =
          (await window.editorAPI.chooseExportPath(
            exportName,
            options.format,
          )) ?? "";
        if (!path) return;
        setOptions((p) => ({ ...p, path }));
      }
      job.current = null;
      setBusy(true);
      setProgress({ jobId: "", progress: 0, status: "preparing" });
      const result = await window.editorAPI.exportProject(clone(project), {
        ...options,
        range: rangeOptions,
        path,
      });
      job.current = result.jobId;
    } catch (error) {
      setBusy(false);
      setError(error instanceof Error ? error.message : String(error));
    }
  };
  const status = progress?.status;
  return (
    <ModalShell
      title={ui("导出视频", "Export video")}
      onClose={() => {
        if (!exporting) onClose();
      }}
    >
      <div className="export-preview">
        <div>
          <Video size={28} />
          <strong>{project.name}</strong>
          <span>
            {formatTime(exportDuration, project.fps)} ·{" "}
            {project.clips.length} {ui("个片段", " clips")}</span>
        </div>
        <span className="export-badge">{ui("本地渲染", "Local rendering")}</span>
      </div>
      <div className="modal-body">
        <label className="stacked-label">
          {ui("保存位置", "Save location")}<div className="file-picker">
            <input
              aria-label={ui("导出位置", "Export location")}
              readOnly
              value={options.path}
              placeholder={ui("选择视频保存位置", "Choose where to save the video")}
            />
            <button disabled={exporting} onClick={choose}>
              <FolderOpen size={16} />
            </button>
          </div>
        </label>
        <label className="stacked-label">{ui("导出范围", "Export range")}<select aria-label={ui("导出范围", "Export range")} value={scope} disabled={exporting} onChange={e => setScope(e.target.value)}>
            <option value="all">{ui("整个时间线", "Entire timeline")}</option><option value="selected" disabled={!selectedRange}>{ui("选中片段所在区间", "Selected clip range")}</option><option value="custom">{ui("自定义区间", "Custom range")}</option>
          </select>
        </label>
        {scope === "custom" && <div className="export-fields"><label>{ui("起点（秒）", "Start (seconds)")}<input aria-label={ui("区间起点", "Range start")} type="number" min="0" step={1 / project.fps} disabled={exporting} value={rangeStart} onChange={e => setRangeStart(e.target.value)} /></label><label>{ui("终点（秒）", "End (seconds)")}<input aria-label={ui("区间终点", "Range end")} type="number" min="0" step={1 / project.fps} disabled={exporting} value={rangeEnd} onChange={e => setRangeEnd(e.target.value)} /></label></div>}
        {scope === "selected" && selectedRange && <p className="field-hint">{selectedRange.start.toFixed(3)}–{selectedRange.end.toFixed(3)} {ui("秒，包含该区间内所有可见画面和声音。", " seconds, including all visible video and sound in this range.")}</p>}
        <div className="export-fields">
          <label>
            {ui("分辨率", "Resolution")}<select
              aria-label={ui("导出分辨率", "Export resolution")}
              disabled={exporting}
              value={`${options.width}:${options.height}`}
              onChange={(e) => {
                const [width, height] = e.target.value.split(":").map(Number);
                setOptions((p) => ({ ...p, width, height }));
              }}
            >
              <option
                value={`${project.width + (project.width % 2)}:${project.height + (project.height % 2)}`}
              >
                {ui("原始 ·", "Original · ")}{project.width}×{project.height}
              </option>
              {[720, 1080, 1440, 2160].map((height) => {
                const width =
                  Math.round((height * project.width) / project.height / 2) * 2;
                return (
                  <option key={height} value={`${width}:${height}`}>
                    {height}p · {width}×{height}
                  </option>
                );
              })}
            </select>
          </label>
          <label>
            {ui("帧率", "Frame rate")}<select
              aria-label={ui("导出帧率", "Export frame rate")}
              value={options.fps}
              disabled={exporting}
              onChange={(e) =>
                setOptions((p) => ({ ...p, fps: Number(e.target.value) }))
              }
            >
              {[24, 25, 30, 50, 60].map((fps) => (
                <option key={fps}>{fps}</option>
              ))}
            </select>
          </label>
          <label>
            {ui("画质", "Quality")}<select
              aria-label={ui("导出画质", "Export quality")}
              disabled={exporting}
              value={options.quality}
              onChange={(e) =>
                setOptions((p) => ({
                  ...p,
                  quality: e.target.value as ExportOptions["quality"],
                }))
              }
            >
              <option value="draft">{ui("草稿 · 更快", "Draft · Faster")}</option>
              <option value="standard">{ui("标准 · 推荐", "Standard · Recommended")}</option>
              <option value="high">{ui("高画质", "High quality")}</option>
            </select>
          </label>
          <label>
            {ui("格式", "Format")}<select
              aria-label={ui("导出格式", "Export format")}
              disabled={exporting}
              value={options.format}
              onChange={(e) => {
                job.current = null;
                setOptions((p) => ({
                  ...p,
                  format: e.target.value as "mp4" | "mov",
                  path: "",
                }));
              }}
            >
              <option value="mp4">MP4 · H.264 / AAC</option>
              <option value="mov">MOV · H.264 / AAC</option>
            </select>
          </label>
          {videoToolbox && <label>
            {ui("H.264 编码器", "H.264 encoder")}
            <select aria-label={ui("H.264 编码器", "H.264 encoder")} value={options.encoder}
              disabled={exporting} onChange={event => setOptions(previous => ({
                ...previous, encoder: event.target.value as ExportOptions["encoder"],
              }))}>
              <option value="software">{ui("软件编码", "Software encoding")}</option>
              <option value="videotoolbox">{ui("硬件编码 · VideoToolbox", "Hardware encoding · VideoToolbox")}</option>
            </select>
          </label>}
        </div>
        <p className="field-hint">
          {ui("导出原始素材和所有可见画面轨道，按音频设置混音。无需登录或上传。", "Renders original media and all visible video tracks, with audio mixed using your settings. No sign-in or upload required.")}</p>
        {!!musicCredits.length && <details className="field-hint">
          <summary>{ui("配乐署名", "Music credits")}</summary>
          <textarea aria-label={ui("配乐署名文本", "Music attribution text")} readOnly rows={3} value={musicCredits.join("\n")} />
          <button type="button" onClick={() => void navigator.clipboard.writeText(musicCredits.join("\n")).then(
            () => setMusicCreditStatus(ui("已复制，可粘贴到发布说明。", "Copied. Paste into your video description.")),
            () => setMusicCreditStatus(ui("无法复制，请从文本框选取。", "Select and copy the text instead.")),
          )}>{ui("复制配乐署名", "Copy music credits")}</button>
          <p role="status">{musicCreditStatus || ui("请随视频发布署名；RessoaApp 不会把署名烧录进画面。", "Include credits when publishing. RessoaApp does not burn them into the video.")}</p>
        </details>}
        {progress && (
          <div
            className={`export-progress ${status === "complete" ? "is-complete" : ""}`}
          >
            {progress.encoderFallback && <p role="status">{ui("硬件编码不可用，已切换到软件编码。", "Hardware encoding unavailable. Using software encoding.")}</p>}
            <div>
              <span>
                {status === "complete"
                  ? ui("导出完成", "Export complete")
                  : status === "cancelled"
                    ? ui("导出已取消", "Export cancelled")
                    : status === "preparing"
                      ? ui("正在准备素材", "Preparing media")
                      : status === "error"
                        ? ui("导出失败", "Export failed")
                        : ui("正在渲染视频", "Rendering video")}
              </span>
              <strong>{Math.round(progress.progress * 100)}%</strong>
            </div>
            <progress value={progress.progress} max={1} />
          </div>
        )}
        {error && (
          <div role="alert" className="inline-warning">
            {localizeMessage(error)}
          </div>
        )}
      </div>
      <footer>
        {exporting ? (
          <>
            <span className="muted">
              <LoaderCircle size={14} className="spin" />
              {ui("编辑会在本地渲染完成后继续", "Editing resumes after local rendering finishes")}</span>
            <button
              onClick={() => {
                if (job.current)
                  void window.editorAPI
                    ?.cancelExport(job.current)
                    .catch((error) => setError(String(error)));
              }}
            >
              {ui("取消导出", "Cancel export")}</button>
          </>
        ) : status === "complete" ? (
          <>
            <button
              onClick={() =>
                void window.editorAPI
                  ?.revealPath(progress?.path ?? options.path)
                  .catch((error) => notify(String(error)))
              }
            >
              <FolderOpen size={15} />
              {ui("在访达中查看", "Show in folder")}</button>
            <button className="primary" onClick={onClose}>
              <Check size={15} />
              {ui("完成", "Done")}</button>
          </>
        ) : (
          <>
            <button onClick={onClose}>{ui("取消", "Cancel")}</button>
            <button
              className="primary"
              onClick={exportVideo}
              disabled={!project.clips.length}
            >
              <Download size={16} />
              {ui("开始导出", "Start export")}</button>
          </>
        )}
      </footer>
    </ModalShell>
  );
}
async function browserAssets(files: File[]): Promise<MediaAsset[]> {
  const results: MediaAsset[] = [];
  for (const file of files) {
    const url = URL.createObjectURL(file);
    const kind = file.type.startsWith("image/")
      ? "image"
      : file.type.startsWith("audio/")
        ? "audio"
        : "video";
    if (kind === "image") {
      const image = new Image();
      image.src = url;
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error(translateUI(`无法读取 ${file.name}`, `Cannot read ${file.name}`)));
      });
      results.push({
        id: id(),
        name: file.name,
        path: file.name,
        url,
        kind,
        duration: 0,
        width: image.width,
        height: image.height,
        fps: 0,
        hasAudio: false,
        thumbnail: url,
      });
    } else {
      const element = document.createElement(kind);
      element.preload = "metadata";
      element.src = url;
      await new Promise<void>((resolve, reject) => {
        element.onloadedmetadata = () => resolve();
        element.onerror = () => reject(new Error(translateUI(`无法读取 ${file.name}`, `Cannot read ${file.name}`)));
      });
      const video = element instanceof HTMLVideoElement ? element : null;
      results.push({
        id: id(),
        name: file.name,
        path: file.name,
        url,
        kind,
        duration: element.duration,
        width: video?.videoWidth ?? 0,
        height: video?.videoHeight ?? 0,
        fps: 30,
        hasAudio: true,
      });
      element.removeAttribute("src");
      element.load();
    }
  }
  return results;
}
export default function App() {
  const ui = useUITranslation();
  const s = useEditorStore();
  const previewProxies = usePreviewProxies(s.project);
  const [speechMode, setSpeechMode] = useState<"asr" | "tts" | null>(null);
  // RESSOA: etapas do trilho (Vídeo, Cortes, Legenda, Edição, Publicar, Ferramentas).
  const [ressoaStep, setRessoaStep] = useState<RessoaStep>(() => (window.ressoaAPI ? "cortes" : "ferramentas"));
  // RESSOA: atalho das Ferramentas para uma aba da Edição (vale só para a próxima abertura).
  const [editTab, setEditTab] = useState<"limpeza" | "trilha" | "sons" | undefined>();
  useEffect(() => { if (ressoaStep !== "edicao") setEditTab(undefined); }, [ressoaStep]);
  const ressoaJob = useCutsJob();
  const [cutStatuses, setCutStatuses] = useState<Record<string, CutStatus>>({});
  const publishCancel = useRef(false);
  const publishJob = useRef<string | null>(null);
  const rv = useRessoaVideo(s.project); // RESSOA: vídeo do corte aberto + transcrição
  // RESSOA: Ferramentas › Texto — dados do corte (quem fala, igreja, série, @, versículo), por projeto.
  const [sermonInfo, setSermonInfo] = useState<SermonInfo>(() => loadSermonInfo(s.project.id));
  useEffect(() => { setSermonInfo(loadSermonInfo(s.project.id)); }, [s.project.id]);
  const updateSermonInfo = (info: SermonInfo) => { setSermonInfo(info); saveSermonInfo(useEditorStore.getState().project.id, info); };
  const addCutText = (kind: SermonTextKind): string => {
    const state = useEditorStore.getState();
    const project = state.project;
    const range = cutRange(project, rv.asset?.id);
    if (range.end - range.start < 0.5) throw new Error("Abra um corte antes de adicionar textos.");
    const playhead = Math.min(Math.max(state.playhead, range.start), Math.max(range.start, range.end - 1));
    const result = addSermonText(project, kind, sermonInfo, {
      width: project.width, height: project.height, fps: project.fps, playhead, end: range.end,
      hook: hookFromTimeline(project.activeTimeline?.name), fonts: loadProjectStyle(project.id).fonts,
    });
    state.commit(result.project);
    state.select([result.clip.id]);
    const name = SERMON_TEXTS.find((t) => t.id === kind)?.name ?? "Texto";
    return `"${name}" adicionado em ${result.clip.start.toFixed(1)} s, na faixa Textos. Troque as palavras no painel da direita. Ctrl+Z desfaz.`;
  };
  const addCutMusic = async (trackId: string): Promise<string> => {
    const track = findBundledTrack(trackId);
    if (!track || !rv.asset) throw new Error("Abra um corte para colocar a trilha.");
    const before = useEditorStore.getState().project;
    const music = await resolveMusicPick({ kind: "bundled", id: trackId }, before.assets, { downloadOnlineMusic: window.editorAPI!.downloadOnlineMusic, importMedia: window.editorAPI!.importMedia, bundledMusic: window.ressoaAPI!.bundledMusic });
    const store = useEditorStore.getState();
    if (store.project !== before) throw new Error("O projeto mudou enquanto a música era preparada. Clique de novo.");
    const words = rv.transcript ? wordsOnTimeline(store.project, rv.asset, rv.transcript) : [];
    const placed = placeMusicInCut(store.project, music, { videoAssetId: rv.asset.id, words, pauses: rv.pauses ?? [], mood: track.moods[0], gain: track.gain });
    if (!placed.placed) throw new Error("Não deu para colocar a trilha neste corte.");
    // Volume medido: voz no alvo e a trilha 13 dB abaixo dela (como na Edição).
    const leveled = await levelAudio(placed.project, rv.asset.id, "atual", window.editorAPI!.analyzeAudio, 0.45)
      .catch(() => ({ project: placed.project, leveled: 0 }));
    if (useEditorStore.getState().project !== store.project) throw new Error("O projeto mudou enquanto o volume era medido. Clique de novo.");
    store.updateProject(leveled.project);
    saveMusicPick(store.project.id, { kind: "bundled", id: trackId });
    return `Trilha "${musicPickName({ kind: "bundled", id: trackId })}" no corte inteiro, abaixando quando a pessoa fala. Ctrl+Z desfaz.`;
  };
  const addCutSound = async (soundId: SoundId): Promise<string> => {
    const sound = await window.ressoaAPI!.soundAsset(soundId);
    const store = useEditorStore.getState();
    const result = placeSoundAt(store.project, sound, soundId, store.playhead);
    store.commit(result.project);
    return `Som "${result.clip.name}" no ponto ${store.playhead.toFixed(1)} s, na faixa Efeitos sonoros. Ctrl+Z desfaz.`;
  };
  useEffect(() => { setCutStatuses(loadCutStatuses(s.project.id)); }, [s.project.id]);
  const ressoaCards = useMemo(() => cutCards(s.project, cutStatuses), [s.project, cutStatuses]);
  const [moreCutsAsset, setMoreCutsAsset] = useState<MediaAsset | null>(null); // RESSOA: "Mais cortes"
  const [retranscribing, setRetranscribing] = useState(false); // RESSOA: painel "Retranscrever" na Legenda
  // RESSOA: agente Codex desligado — o painel nunca abre e o botão some (ver src/ressoa/flags.ts).
  const assistantOpen = RESSOA_CODEX_AGENT_ENABLED && s.agentOpen;
  const setAssistantOpen = s.setAgentOpen;
  const [agentInspectorOpen, setAgentInspectorOpen] = useState(false);
  const agentAssetIds = useMemo(() => new Set(assistantMediaSelection(s.project, s.agentMedia).map(item => item.assetId)), [s.project, s.agentMedia]);
  const previewedPlan = s.agentPlan?.id === s.agentPreviewId && s.agentPlan?.base === s.project ? s.agentPlan : null;
  const [sourceSelection, setSourceSelection] = useState<AssistantMediaSelection | null>(null);
  const sourceAsset = s.project.assets.find(asset => asset.id === sourceSelection?.assetId);
  const [addingBuiltin, setAddingBuiltin] = useState<string | null>(null);
  const [tab, setTab] = useState("素材"),
    [modal, setModal] = useState<Modal>(null),
    [fileMenu, setFileMenu] = useState(false),
    [toast, setToast] = useState(""),
    [importing, setImporting] = useState(false),
    [system, setSystem] = useState<{
      ffmpeg: boolean;
      version?: string;
      ffmpegVersion?: string;
      ffmpegPath?: string;
    }>({ ffmpeg: false }),
    [recent, setRecent] = useState<RecentProject[]>([]),
    [recover, setRecover] = useState<Project | null>(null),
    [initialized, setInitialized] = useState(false);
  useEffect(() => { setSourceSelection(null); }, [s.project.id, modal, s.selectedIds]);
  useEffect(() => { if (s.playing || s.agentPreviewId) setSourceSelection(null); }, [s.playing, s.agentPreviewId]);
  useEffect(() => { if (modal || speechMode || recover) s.setAgentPreview(null); }, [modal, speechMode, recover, s.setAgentPreview]);
  const [timelineHeight, setTimelineHeight] = useState(() =>
    Math.max(220, Math.min(420, window.innerHeight * 0.34)),
  );
  const [beatSnapping, setBeatSnapping] = useState(false);
  const timelineResize = useRef<{ y: number; height: number } | null>(null);
  const resizeTimeline = (height: number) =>
    setTimelineHeight(
      Math.max(190, Math.min(window.innerHeight - 290, height)),
    );
  useEffect(() => {
    const clamp = () =>
      setTimelineHeight((height) =>
        Math.max(190, Math.min(window.innerHeight - 290, height)),
      );
    window.addEventListener("resize", clamp);
    return () => window.removeEventListener("resize", clamp);
  }, []);
  const addBuiltin = async (definition: BuiltinAsset) => {
    if (!window.editorAPI) throw new Error(ui("添加内置素材需要桌面版", "Adding built-in assets requires the desktop app"));
    if (addingBuiltin) return;
    const projectId = useEditorStore.getState().project.id;
    setAddingBuiltin(definition.id);
    try {
      const imported = await window.editorAPI.importBuiltinAsset(definition.id);
      const state = useEditorStore.getState();
      if (state.project.id !== projectId) throw new Error(ui("项目已切换，请重新添加素材", "The project changed. Add the asset again."));
      state.beginTransaction();
      try {
        state.addAssets([{ ...imported, name: definition.name }]);
        const latest = useEditorStore.getState();
        const asset = latest.project.assets.find(a => a.path === imported.path)!;
        const name = definition.category === "backgrounds" ? ui("内置背景", "Built-in backgrounds") : definition.kind === "audio" ? ui("内置音效", "Built-in sounds") : ui("内置装饰", "Built-in decorations");
        let track = latest.project.tracks.find(t => t.name === name && t.kind === definition.kind && !t.locked);
        if (!track) {
          track = createTrack(definition.kind, name);
          const tracks = [...latest.project.tracks];
          if (definition.category === "backgrounds" || definition.kind === "audio") tracks.push(track);
          else { const at = tracks.findIndex(t => t.kind !== "text"); tracks.splice(at < 0 ? tracks.length : at, 0, track); }
          latest.updateProject({ tracks });
        }
        latest.addAssetClip(asset.id, latest.playhead, track.id);
        const after = useEditorStore.getState();
        if (definition.category === "stickers" && after.selectedIds[0]) after.updateClip(after.selectedIds[0], { transform: { ...after.project.clips.find(c => c.id === after.selectedIds[0])!.transform, scale: .35 } });
      } finally { useEditorStore.getState().endTransaction(); }
    } finally { setAddingBuiltin(null); }
  };
  const saving = useRef(false);
  const [capcutImport, setCapcutImport] =
    useState<PendingCapcutImport | null>(null);
  const [capcutTimelineId, setCapcutTimelineId] = useState("");
  const [capcutBusy, setCapcutBusy] = useState(false);
  const capcutImportRef = useRef<PendingCapcutImport | null>(null);
  const capcutBusyRef = useRef(false);
  useEffect(
    () => () => {
      const token = capcutImportRef.current?.selection.token;
      if (token)
        void window.editorAPI?.discardCapcutProject(token).catch(() => {});
    },
    [],
  );
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const subtitleInput = useRef<HTMLInputElement>(null);
  const [subtitleAction, setSubtitleAction] = useState<"import" | "draft">(
    "import",
  );
  const notify = useCallback((message: string) => {
    setToast(localizeMessage(message));
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 5000);
  }, []);
  const manualCut = useManualCut(s.project, s.playhead, rv, notify); // RESSOA: I/O e "Criar corte" no vídeo completo
  // RESSOA: abas de corte fechadas na linha do tempo (2 cliques na galeria abrem de novo).
  const tabs = useClosedTabs(s.project.id, timelineLabelsForTabs(s.project), s.project.activeTimeline?.id ?? s.project.id, s.openTimeline);
  const safe = useCallback(
    async (action: () => unknown) => {
      try {
        await action();
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        notify(message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, ""));
      }
    },
    [notify],
  );
  /**
   * RESSOA: aplica um estilo de legenda — do estúdio, do "Relegendar" ou depois de retranscrever.
   * `transcriptOverride`: transcrição recém-feita (o painel ainda não recarregou a guardada).
   */
  const applyCaptionStyle = async (
    template: CaptionTemplate, scope: StyleScope, edits: CaptionEditsData, transcriptOverride?: { word: string; start: number; end: number }[],
  ): Promise<string> => {
    try {
      const asset = rv.asset;
      const transcript = transcriptOverride ?? rv.transcript;
      if (!asset || !transcript) throw new Error("Abra um corte com o vídeo transcrito.");
      const kept = await window.ressoaAPI!.saveCaptionEdits({ filepath: asset.path, edits });
      await preloadCaptionFonts();
      // Legenda longe do rosto: acha o rosto em cada corte (alguns quadros, no computador). Falhou? Só não desvia.
      const faceZones = template.avoidFace === false ? undefined
        : await findFaceZones(useEditorStore.getState().project, asset, scope, window.ressoaAPI!.faceFrames).catch((err) => {
          console.warn("[ressoa] detecção de rosto indisponível:", err);
          return undefined;
        });
      const store = useEditorStore.getState();
      const result = applyStyleToProject(store.project, { asset, transcript, template, measure: canvasMeasure, edits: kept, scope, faceZones });
      if (!result.timelines) throw new Error("Nenhum timeline com este vídeo para aplicar o estilo.");
      store.updateProject(result.project);
      saveProjectStyle(store.project.id, template);
      rv.setEdits(kept);
      const skipped = result.skipped.length ? ` Ficaram como estavam: ${result.skipped.join(", ")}.` : "";
      const faces = faceZones?.size ? ` Legenda longe do rosto em ${faceZones.size} corte(s).` : "";
      const done = `Estilo "${template.name}" aplicado em ${result.timelines} timeline(s), ${result.words} palavras.${faces}${skipped} Ctrl+Z desfaz.`;
      notify(done); // também no aviso do app: o painel pode estar rolado
      return done;
    } catch (err) {
      console.error("[ressoa] aplicar legenda:", err);
      notify(`Não deu para aplicar a legenda: ${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  };

  /** RESSOA: legenda especial só em trechos que a IA escolhe em cada corte; no resto fica a do projeto. */
  const applyCaptionInParts = async (template: CaptionTemplate, scope: StyleScope, edits: CaptionEditsData, max: number): Promise<string> => {
    try {
      const asset = rv.asset;
      const transcript = rv.transcript;
      if (!asset || !transcript) throw new Error("Abra um corte com o vídeo transcrito.");
      const before = useEditorStore.getState().project;
      const base = loadProjectStyle(before.id);
      if (base.id === template.id) throw new Error(`"${template.name}" já é a legenda do projeto. Escolha outro estilo para os trechos (por exemplo, o Espalhado).`);
      const kept = await window.ressoaAPI!.saveCaptionEdits({ filepath: asset.path, edits });
      await preloadCaptionFonts();
      const targets = styleTargets(before, asset, scope);
      if (!targets.length) throw new Error("Nenhum corte com este vídeo para legendar.");
      const ranges = new Map<string, { start: number; end: number }[]>();
      for (const [i, t] of targets.entries()) {
        notify(`A IA está escolhendo os trechos: corte ${i + 1} de ${targets.length}…`);
        const words = timelineWords(t.content, asset, transcript, kept.corrections).map((w) => ({ w: w.word, s: w.start, e: w.end }));
        // eslint-disable-next-line no-await-in-loop
        const found = await window.ressoaAPI!.captionMoments({ words, max, style: `${template.name}: ${template.description}` });
        if (found.length) ranges.set(t.id, found.map(({ start, end }) => ({ start, end })));
      }
      const store = useEditorStore.getState();
      if (store.project !== before) throw new Error("O projeto mudou enquanto a IA escolhia os trechos. Aplique de novo.");
      if (!ranges.size) throw new Error("A IA não achou trechos fortes nesses cortes. Tente com mais trechos por corte.");
      const result = applyStyleToProject(store.project, { asset, transcript, template, measure: canvasMeasure, edits: kept, scope, trechos: { base, ranges } });
      store.updateProject(result.project);
      rv.setEdits(kept);
      const count = [...ranges.values()].reduce((n, r) => n + r.length, 0);
      const skipped = result.skipped.length ? ` Sem trecho forte (ficaram como estavam): ${result.skipped.join(", ")}.` : "";
      const done = `"${template.name}" em ${count} trecho(s) escolhido(s) pela IA, em ${result.timelines} corte(s). No resto, a legenda continua "${base.name}".${skipped} Ctrl+Z desfaz.`;
      notify(done);
      return done;
    } catch (err) {
      console.error("[ressoa] legenda em trechos:", err);
      notify(`Não deu para legendar os trechos: ${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  };

  /** RESSOA: Recorte (aba Recorte e Estilos) — rosto, fundo de imagem, trecho e pessoa saindo da caixa. */
  const runRecorte = async (settings: RecorteSettings, scope: "atual" | "cortes", range: { start: number; end: number } | null, onProgress: (text: string) => void): Promise<string> => {
            const asset = rv.asset!;
            let backgroundAsset: MediaAsset | null = null;
            if (settings.background.kind === "imagem") {
              const path = settings.background.path;
              backgroundAsset = useEditorStore.getState().project.assets.find((a) => a.path === path && a.kind === "image")
                ?? (await window.editorAPI!.importMedia([path])).find((a) => a.kind === "image") ?? null;
              if (!backgroundAsset) throw new Error("Não achei a imagem do fundo. Escolha de novo.");
            }
            // Rosto só quando precisa (caixa automática ou acompanhar quem fala); falhou, segue com caixa alta e centro.
            const needFaces = settings.shape === "auto" || settings.follow || settings.popOut;
            const times = needFaces ? recorteSampleTimes(useEditorStore.getState().project, asset, range ? "atual" : scope) : [];
            if (times.length) onProgress("Olhando onde está quem fala…");
            const samples = times.length
              ? await analyzeRecorteFaces(asset.path, times, window.ressoaAPI!.faceFrames).catch((err) => { console.warn("[ressoa] rosto para o recorte:", err); return []; })
              : [];
            // Calcula sobre o projeto de agora (a análise leva alguns segundos).
            const store = useEditorStore.getState();
            const result = applyRecorteToProject(store.project, { asset, transcript: rv.transcript!, settings, scope, range, samples, backgroundAsset });
            const bg = backgroundAsset;
            const assets = bg && !store.project.assets.some((a) => a.id === bg.id) ? [...store.project.assets, bg] : store.project.assets;
            store.updateProject({ ...result.project, assets });
            const noFace = needFaces && !samples.some((x) => x.face) ? " Não achei o rosto nos quadros: a caixa ficou alta e no centro." : "";
            const where = range ? `no trecho de ${range.start.toFixed(1)} s a ${range.end.toFixed(1)} s` : `em ${result.timelines} corte(s)`;
            const parts = ([[result.shots.alta, "alta"], [result.shots.larga, "larga"], [result.shots.quadrada, "quadrada"], [result.shots.cartao, "cartão"], [result.shots.personalizada, "do modelo"]] as const).filter(([n]) => n > 0).map(([n, k]) => `${n} com caixa ${k}`).join(", ");
            // Pessoa saindo da caixa: um vídeo só da pessoa por pedaço (no computador), posto acima da caixa.
            let pop = "";
            if (settings.popOut) {
              const requests = popOutPlan(useEditorStore.getState().project, asset, range ? "atual" : scope, samples);
              const mattes = new Map<string, { asset: MediaAsset; request: (typeof requests)[number] }>();
              for (const [i, request] of requests.entries()) {
                // eslint-disable-next-line no-await-in-loop
                const matte = await makePersonMatte(window.ressoaAPI!, { ...request, filepath: asset.path }, (done, total) => onProgress(`Recortando a pessoa: pedaço ${i + 1} de ${requests.length} — ${Math.round((done / total) * 100)}%`));
                mattes.set(request.clipId, { asset: matte, request });
              }
              const latest = useEditorStore.getState();
              const withPop = applyPopOutToProject(latest.project, asset, mattes);
              const newAssets = [...mattes.values()].map((m) => m.asset).filter((a, j, all) => all.findIndex((x) => x.id === a.id) === j && !latest.project.assets.some((x) => x.id === a.id));
              latest.updateProject({ ...withPop.project, assets: [...withPop.project.assets, ...newAssets] });
              pop = withPop.clips ? ` Pessoa saindo da caixa em ${withPop.clips} pedaço(s).` : " A pessoa não sai da caixa no plano aberto (caixa larga).";
            }
            return `Recorte aplicado ${where}: ${parts}.${pop}${noFace} Ctrl+Z desfaz.`;
  };

  /** RESSOA: silhueta branca da pessoa na primeira troca (acento de cor) de cada corte. */
  const addSilhouettes = async (scope: EditScope): Promise<string> => {
    const asset = rv.asset!;
    const before = useEditorStore.getState().project;
    const plan = silhouetteTargets(before, scope).map((t) => ({ t, times: silhouetteTimes(t.content) })).filter((p) => p.times.length);
    if (!plan.length) return " Sem troca de cor nos cortes: a silhueta branca precisa de um acento de transição.";
    // Onde está quem fala em cada troca (alguns quadros, no computador).
    const sourceTimes = plan.flatMap((p) => silhouetteRequests(p.t.content, asset, p.times).map((r) => r.start + (r.at - r.timelineStart)));
    const faces = await analyzeRecorteFaces(asset.path, sourceTimes, window.ressoaAPI!.faceFrames).catch(() => []);
    const byTimeline = new Map<string, { asset: MediaAsset; request: SilhouetteRequest }[]>();
    for (const p of plan) {
      for (const request of silhouetteRequests(p.t.content, asset, p.times, faces)) {
        // eslint-disable-next-line no-await-in-loop
        const matte = await makePersonMatte(window.ressoaAPI!, { filepath: asset.path, start: request.start, duration: request.duration, x: request.x, y: request.y, side: request.side, fill: "branca" });
        byTimeline.set(p.t.id, [...(byTimeline.get(p.t.id) ?? []), { asset: matte, request }]);
      }
    }
    const latest = useEditorStore.getState();
    if (latest.project !== before) throw new Error("o projeto mudou enquanto a pessoa era recortada; aplique de novo.");
    const result = applySilhouettesToProject(latest.project, asset, byTimeline);
    const mattes = [...byTimeline.values()].flat().map((m) => m.asset).filter((a, i, all) => all.findIndex((x) => x.id === a.id) === i && !latest.project.assets.some((x) => x.id === a.id));
    latest.updateProject({ ...result.project, assets: [...result.project.assets, ...mattes] });
    return result.clips ? ` Silhueta branca em ${result.clips} corte(s).` : "";
  };

  /** RESSOA: Edição (aba Edição e Estilos) — cor, zoom, transições, sons, trilha e volume medido. */
  const runEdit = async (chosenEdit: EditTemplate, scope: EditScope, chosenPick: MusicPick | null): Promise<string> => {
          // Painel/flash precisam da imagem de cor sólida (criada e importada uma vez por cor).
          const solidAsset = chosenEdit.transitions.enabled && chosenEdit.transitions.style !== "overlay" ? await window.ressoaAPI!.solidAsset(accentColor(chosenEdit.transitions.color)) : null;
          // Overlays da biblioteca (Fase 7): os escolhidos, ou todos os de transição; importados uma vez cada.
          const overlays = await prepareOverlays(chosenEdit.transitions);
          if (chosenEdit.transitions.enabled && chosenEdit.transitions.style === "overlay" && !overlays.length) {
            throw new Error("Nenhum overlay na biblioteca para usar. Adicione seus vídeos na aba Transições (ou escolha outro tipo).");
          }
          // Sons de efeito: importados uma vez cada (os sintetizados são gerados na primeira vez).
          const soundIds = soundsInUse(chosenEdit.sounds);
          const soundAssets = Object.fromEntries(await Promise.all(soundIds.map(async (id) => [id, await window.ressoaAPI!.soundAsset(id)] as const)));
          // Sem música escolhida, vale a faixa incluída do clima (Tenso e Épico não têm).
          const musicPick = chosenEdit.music.enabled ? effectiveMusicPick(chosenPick, chosenEdit.music.mood) : null;
          const musicAsset = musicPick ? await resolveMusicPick(musicPick, useEditorStore.getState().project.assets, { downloadOnlineMusic: window.editorAPI!.downloadOnlineMusic, importMedia: window.editorAPI!.importMedia, bundledMusic: window.ressoaAPI!.bundledMusic }) : null;
          const gain = musicPickGain(musicPick);
          const edit = gain === 1 ? chosenEdit : { ...chosenEdit, music: { ...chosenEdit.music, volume: Math.round(chosenEdit.music.volume * gain * 100) / 100 } };
          // Sempre enquadrar quem fala: onde está a pessoa principal em cada meio segundo (no computador).
          const faces = chosenEdit.video.follow !== false
            ? await analyzeSpeakerTrack(rv.asset!.path, recorteSampleTimes(useEditorStore.getState().project, rv.asset!, scope, FOLLOW_SAMPLE_SECONDS), window.ressoaAPI!.faceFrames)
              .catch((err) => { console.warn("[ressoa] rosto para enquadrar:", err); return []; })
            : [];
          const store = useEditorStore.getState();
          const result = applyEditToProject(store.project, {
            asset: rv.asset!, transcript: rv.transcript!, captionTemplate: loadProjectStyle(store.project.id),
            edits: rv.edits, edit, scope, solidAsset, soundAssets, musicAsset, silences: rv.pauses, overlays, faces,
          });
          if (!result.timelines) throw new Error("Nenhum corte com este vídeo para aplicar a edição.");
          // Níveis medidos (ideia da fabrica): voz de todos os cortes no mesmo alvo e trilha 13 dB abaixo dela.
          const leveled = await levelAudio(result.project, rv.asset!.id, scope, window.editorAPI!.analyzeAudio, chosenEdit.music.volume)
            .catch((err) => { console.warn("[ressoa] medição de volume:", err); return { project: result.project, leveled: 0 }; });
          if (useEditorStore.getState().project !== store.project) throw new Error("O projeto mudou enquanto o volume era medido. Aplique de novo.");
          store.updateProject(leveled.project);
          saveProjectEdit(store.project.id, chosenEdit);
          // Silhueta branca na primeira troca de cada corte (a pessoa recortada no computador, pintada de branco).
          const silhouette = chosenEdit.transitions.enabled && chosenEdit.transitions.silhouette
            ? await addSilhouettes(scope).catch((err) => {
              console.warn("[ressoa] silhueta branca:", err);
              return ` A silhueta branca não deu certo: ${err instanceof Error ? err.message : String(err)}`;
            })
            : "";
          const pb = (result.pbMoments ? `, ${result.pbMoments} momento(s) P&B` : "") + (result.accents ? `, ${result.accents} acento(s) de transição${result.overlays ? ` (${result.overlays} overlay(s) seus)` : ""}` : "") + (result.sounds ? `, ${result.sounds} som(ns) de efeito` : "") + (result.music ? `, trilha em ${result.music} corte(s)` : "");
          const noMusic = edit.music.enabled && !musicPick ? " A trilha ficou como estava: esse clima não tem faixa incluída, escolha uma música na aba Trilha." : "";
          const usedBundled = !chosenPick && musicPick ? ` Trilha: "${musicPickName(musicPick)}" (incluída no app).` : "";
          const levels = leveled.leveled ? ` Volume medido em ${leveled.leveled} corte(s): voz igual em todos${result.music ? ", trilha 13 dB abaixo" : ""}.` : "";
          return `Edição "${edit.name}" aplicada em ${result.timelines} corte(s): ${result.beats} troca(s) de enquadramento${pb}.${silhouette}${levels}${noMusic}${usedBundled} Ctrl+Z desfaz.`;
  };

  /** RESSOA: Estilo em um clique — recorte (ou tela cheia) → legenda → edição, nessa ordem, no(s) corte(s). */
  const runStyle = async (style: EditModel, scope: "atual" | "cortes", onProgress: (text: string) => void): Promise<string> => {
    const projectId = useEditorStore.getState().project.id;
    const done: string[] = [];
    if (style.recorte) {
      onProgress("1/3 Recorte: preparando a caixa…");
      await runRecorte(style.recorte, scope, null, onProgress);
      localStorage.setItem(`ressoa.recorte.${projectId}`, JSON.stringify(style.recorte));
      done.push("recorte");
    } else {
      try {
        const store = useEditorStore.getState();
        store.updateProject(removeRecorteFromProject(store.project, rv.asset!, scope).project);
        done.push("tela cheia");
      } catch {
        /* já estava em tela cheia */
      }
    }
    if (style.legenda) {
      onProgress("2/3 Legenda: aplicando o estilo das palavras…");
      await applyCaptionStyle(style.legenda, scope, rv.edits);
      done.push(`legenda "${style.legenda.name}"`);
    }
    if (style.especial) {
      const special = style.especial.template ?? [...BUILT_IN_TEMPLATES, ...loadSavedTemplates()].find((t) => t.id === style.especial!.templateId);
      if (special) {
        onProgress(`2/3 Legenda: a IA escolhe o trecho para o "${special.name}"…`);
        try {
          await applyCaptionInParts(special, scope, rv.edits, style.especial.perCut);
          done.push(`"${special.name}" nos trechos fortes`);
        } catch (err) {
          // Sem IA (ou sem trecho forte), o resto do estilo continua.
          done.push(`sem "${special.name}" (${err instanceof Error ? err.message : String(err)})`);
        }
      }
    }
    if (style.edit) {
      onProgress("3/3 Edição: cor, zoom, transições, sons e trilha…");
      await runEdit(style.edit, scope, loadMusicPick(projectId));
      done.push(`edição "${style.edit.name}"`);
    }
    return `Estilo "${style.name}" aplicado ${scope === "cortes" ? "em todos os cortes" : "neste corte"}: ${done.join(", ")}. Ctrl+Z desfaz (um passo para cada parte).`;
  };
  const showSource = (selection: AssistantMediaSelection) => {
    s.setAgentPreview(null);
    s.setPlaying(false);
    setSourceSelection(selection);
  };
  const active = s.project.clips.find((c) => c.id === s.selectedIds[0]);
  const activeTrack = s.project.tracks.find((t) => t.id === active?.trackId);
  const { t, language } = useTranslation();
  const languagePreference = useLanguageStore((s) => s.preference);
  const setLanguage = useLanguageStore((s) => s.setLanguage);
  const refreshSystem = async () => {
    if (window.editorAPI) setSystem(await window.editorAPI.getSystemInfo());
  };
  useEffect(() => {
    void safe(async () => {
      await refreshSystem();
      if (window.editorAPI) {
        setRecent(await window.editorAPI.getRecentProjects());
        let startup;
        try {
          startup = await window.editorAPI.getStartupProject();
        } catch (error) {
          notify(
            translateUI(`启动项目无法打开：${error instanceof Error ? error.message : String(error)}`, `Cannot open startup project: ${error instanceof Error ? error.message : String(error)}`),
          );
        }
        if (startup) {
          s.setProject(startup.project, startup.path);
          setInitialized(true);
          return;
        }
        const autosave = await window.editorAPI.getAutosave();
        if (autosave && (autosave.clips.length || autosave.assets.length))
          setRecover(autosave);
      }
      setInitialized(true);
    }).finally(() => setInitialized(true));
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, []);
  useEffect(() => {
    window.editorAPI?.setDirty(s.dirty);
  }, [s.dirty]);
  useEffect(() => {
    if (window.reacutPlugin) setPluginProjectReady(initialized && !recover);
  }, [initialized, recover]);
  useEffect(() => {
    if (!initialized || recover || !window.editorAPI) return;
    const timer = setTimeout(() => {
      void window
        .editorAPI!.autosaveProject(s.project)
        .catch((error) => notify(translateUI(`自动保存失败：${String(error)}`, `Autosave failed: ${String(error)}`)));
    }, 1000);
    return () => clearTimeout(timer);
  }, [s.project, initialized, recover]);
  const confirmReplace = () =>
    !useEditorStore.getState().dirty ||
    window.confirm(ui("当前项目有未保存修改，继续会关闭当前项目。建议先保存。", "This project has unsaved changes. Continuing will close it. Save your changes first."));
  const importMedia = async (paths?: string[]) => {
    if (!window.editorAPI) {
      notify(ui("浏览器预览可用拖拽文件导入。完整文件操作请运行桌面版。", "Drag local files into the browser preview to import them. Use the desktop app for full file operations."));
      return;
    }
    const projectId = useEditorStore.getState().project.id;
    setImporting(true);
    try {
      const assets = await window.editorAPI.importMedia(paths);
      if (useEditorStore.getState().project.id !== projectId) {
        notify(ui("项目已切换，导入素材未加入新项目", "The project changed. Imported assets were not added to the new project."));
        return;
      }
      s.addAssets(assets);
      if (assets.length) notify(ui(`已导入 ${assets.length} 个素材`, `Imported ${assets.length} assets`));
    } finally {
      setImporting(false);
    }
  };
  const save = async (as = false) => {
    if (saving.current) {
      notify(ui("项目正在保存，请稍候", "Saving the project. Please wait."));
      return false;
    }
    if (!window.editorAPI) {
      const blob = new Blob([JSON.stringify(s.project, null, 2)], {
          type: "application/json",
        }),
        url = URL.createObjectURL(blob),
        a = document.createElement("a");
      a.href = url;
      a.download = s.project.name + ".reacut";
      a.click();
      URL.revokeObjectURL(url);
      notify(ui("已下载项目 JSON。浏览器素材链接不支持跨会话恢复。", "Project JSON downloaded. Browser media links cannot be restored across sessions."));
      return false;
    }
    saving.current = true;
    try {
      const state = useEditorStore.getState(),
        captured = state.project,
        file = await window.editorAPI.saveProject(
          captured,
          as ? undefined : state.path,
        );
      if (!file) return false;
      setRecent(await window.editorAPI.getRecentProjects());
      const latest = useEditorStore.getState();
      if (latest.project.id !== captured.id) {
        notify(ui("原项目快照已保存", "Original project snapshot saved"));
        return false;
      }
      const unchanged = latest.project === captured;
      if (unchanged) latest.markSaved(file);
      else useEditorStore.setState({ path: file, dirty: true });
      notify(unchanged ? ui("项目已保存", "Project saved") : ui("当前快照已保存，后续编辑尚未保存", "Snapshot saved. Newer edits are not saved yet."));
      return unchanged;
    } finally {
      saving.current = false;
    }
  };
  const open = async () => {
    if (!confirmReplace()) return;
    if (!window.editorAPI) {
      notify(ui("打开本地项目需要桌面版。", "Opening local projects requires the desktop app."));
      return;
    }
    const result = await window.editorAPI.openProject();
    if (result) s.setProject(result.project, result.path);
  };
  const newProject = () => {
    if (confirmReplace()) s.setProject(createEditorProject());
  };
  const closeSpeechSetup = () => setModal(modal === "speech-setup" ? "settings" : null);
  const handleAction = async (action: string) => {
    // Native menu accelerators bypass DOM key handlers; keep modal workflows intact.
    if ((modal || speechMode || recover) && action !== "save-and-close") return;
    setFileMenu(false);
    switch (action) {
      case "check-for-updates":
        setModal("updates");
        break;
      case "settings":
        setModal("settings");
        break;
      case "templates":
        s.setPlaying(false); setModal("templates");
        break;
      case "new":
        newProject();
        break;
      case "open":
        await open();
        break;
      case "open-external":
        if (confirmReplace()) {
          const result = await window.editorAPI?.getStartupProject();
          if (result) s.setProject(result.project, result.path);
        }
        break;
      case "save":
        await save();
        break;
      case "save-as":
        await save(true);
        break;
      case "save-and-close":
        try {
          if (await save()) {
            window.editorAPI?.setDirty(false);
            window.editorAPI?.closeWindow();
          } else window.editorAPI?.cancelCloseRequest();
        } catch (error) {
          window.editorAPI?.cancelCloseRequest();
          throw error;
        }
        break;
      case "import":
        await importMedia();
        break;
      case "export":
        s.setPlaying(false);
        setModal("export");
        break;
      case "undo":
        s.undo();
        break;
      case "redo":
        s.redo();
        break;
      case "shortcuts":
        setModal("shortcuts");
        break;
      case "about":
        setModal("about");
        break;
    }
  };
  const actionRef = useRef(handleAction);
  actionRef.current = handleAction;
  useEffect(
    () =>
      window.editorAPI?.onMenuAction(
        (action) => void safe(() => actionRef.current(action)),
      ),
    [safe],
  );
  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      if (modal === "capcut") {
        if (e.key === "Escape") {
          e.preventDefault();
          cancelCapcutImport();
        }
        return;
      }
      const target = e.target as HTMLElement;
      if (target.closest("input,textarea,select,[contenteditable=true]"))
        return;
      if (modal || speechMode || recover) {
        if (e.key === "Escape" && modal !== "templates" && modal !== "export" && modal !== "package" && modal !== "reverse" && modal !== "freeze" && modal !== "normalize" && modal !== "duck") {
          setModal(null);
        }
        return;
      }
      const state = useEditorStore.getState(),
        modifier = e.metaKey || e.ctrlKey;
      if (e.key === "Escape" && state.agentPreviewId && !e.defaultPrevented) {
        state.setAgentPreview(null);
        e.preventDefault();
        return;
      }
      if (e.defaultPrevented || (e.key === " " && state.agentPreviewId)) return;
      let handled = true;
      if (modifier) {
        switch (e.key.toLowerCase()) {
          case ",":
            void safe(() => actionRef.current("settings"));
            break;
          case "n":
            void safe(() => actionRef.current("new"));
            break;
          case "o":
            void safe(() => actionRef.current("open"));
            break;
          case "s":
            void safe(() => actionRef.current(e.shiftKey ? "save-as" : "save"));
            break;
          case "i":
            void safe(() => actionRef.current("import"));
            break;
          case "e":
            void safe(() => actionRef.current("export"));
            break;
          case "b":
            state.split();
            break;
          case "d":
            state.duplicate();
            break;
          case "z":
            e.shiftKey ? state.redo() : state.undo();
            break;
          case "y":
            state.redo();
            break;
          case "c":
            state.copy();
            break;
          case "v":
            state.paste();
            break;
          case "a":
            state.select(state.project.clips.map((c) => c.id));
            break;
          default:
            handled = false;
        }
      } else
        switch (e.key) {
          case " ":
            if (state.playhead >= projectDuration(state.project)) state.seek(0);
            state.setPlaying(!state.playing && !!state.project.clips.length);
            break;
          case "Backspace":
          case "Delete":
            void safe(() => state.deleteSelected());
            break;
          case "ArrowLeft":
            state.seek(
              Math.max(
                0,
                state.playhead - (e.shiftKey ? 1 : 1 / state.project.fps),
              ),
            );
            break;
          case "ArrowRight":
            state.seek(
              Math.min(
                projectDuration(state.project),
                state.playhead + (e.shiftKey ? 1 : 1 / state.project.fps),
              ),
            );
            break;
          case "Home":
            state.seek(0);
            break;
          case "End":
            state.seek(projectDuration(state.project));
            break;
          case "+":
          case "=":
            state.setZoom(state.zoom * 1.25);
            break;
          case "-":
            state.setZoom(state.zoom / 1.25);
            break;
          case "Escape":
            state.select([]);
            setFileMenu(false);
            break;
          default:
            handled = false;
        }
      if (handled) e.preventDefault();
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [modal, speechMode, recover, safe]);
  const addStyledText = (preset: TextPreset) => {
    const result = addTextPreset(s.project, preset, s.playhead);
    s.commit(result.project);
    s.select([result.clip.id]);
    setTab("文本");
  };
  const readSubtitles = async () => {
    if (!window.editorAPI) {
      setSubtitleAction("import");
      subtitleInput.current?.click();
      return;
    }
    const result = await window.editorAPI.readTextFile(["srt", "vtt"]);
    if (!result) return;
    const cues = parseSubtitles(result.text);
    if (!cues.length) throw new Error(ui("没有读取到有效的 SRT / VTT 字幕", "No valid SRT / VTT captions found"));
    s.addSubtitles(cues);
    notify(ui(`已导入 ${cues.length} 条字幕`, `Imported ${cues.length} captions`));
  };
  const exportSubtitles = async () => {
    const cues = s.project.clips
      .filter((c) => c.text)
      .sort((a, b) => a.start - b.start)
      .map((c) => ({
        start: c.start,
        end: c.start + c.duration,
        text: c.text!.text,
      }));
    if (!cues.length) throw new Error(ui("项目没有文字或字幕", "The project has no text or captions"));
    const text = stringifySubtitles(cues);
    if (window.editorAPI)
      await window.editorAPI.writeTextFile(text, s.project.name + ".srt");
    else {
      const url = URL.createObjectURL(
          new Blob([text], { type: "text/plain;charset=utf-8" }),
        ),
        a = document.createElement("a");
      a.href = url;
      a.download = s.project.name + ".srt";
      a.click();
      URL.revokeObjectURL(url);
    }
  };
  const cancelCapcutImport = () => {
    if (capcutBusyRef.current) return;
    const token = capcutImportRef.current?.selection.token;
    capcutImportRef.current = null;
    setCapcutImport(null);
    setModal(null);
    if (token)
      void window.editorAPI?.discardCapcutProject(token).catch(() => {});
  };
  const finishCapcutImport = async (
    pending: PendingCapcutImport,
    timelineId?: string,
    all = false,
  ) => {
    if (!window.editorAPI) return;
    capcutBusyRef.current = true;
    setCapcutBusy(true);
    try {
      let imported: CapcutImportResult, warnings: string[];
      if (all) {
        const result = await window.editorAPI.readCapcutTimelines(pending.selection.token);
        imported = importCapcutTimelines(result.drafts, pending.selection.name, timelineId);
        warnings = result.warnings;
      } else {
        const result = await window.editorAPI.readCapcutDraft(pending.selection.token, timelineId);
        imported = importCapcutDraft(result.text, { name: result.name });
        warnings = result.warnings;
      }
      const loaded: MediaAsset[] = [];
      for (const asset of imported.project.assets) {
        try {
          const probed = (await window.editorAPI.importMedia([asset.path]))[0];
          if (!probed) throw new Error(ui("素材无法读取", "Cannot read the media"));
          loaded.push({ ...asset, ...probed, id: asset.id, kind: asset.kind });
        } catch {
          loaded.push({
            ...asset,
            missing: true,
            url: `reacut-media://asset?path=${encodeURIComponent(asset.path)}`,
          });
        }
      }
      const latest = useEditorStore.getState();
      if (latest.project.id !== pending.capturedProject.id) {
        notify(ui("项目已切换，请在当前项目中重新导入剪映草稿。", "The project changed. Import the CapCut draft again into the current project."));
        return;
      }
      if (latest.project !== pending.capturedProject && !confirmReplace())
        return;
      imported.project.assets = loaded;
      s.setProject(imported.project);
      notify([...new Set([...warnings, ...imported.warnings])].join(" "));
    } finally {
      await window.editorAPI
        .discardCapcutProject(pending.selection.token)
        .catch(() => {});
      capcutImportRef.current = null;
      setCapcutImport(null);
      setModal((value) => (value === "capcut" ? null : value));
      capcutBusyRef.current = false;
      setCapcutBusy(false);
    }
  };
  const importDraft = async (mode: "file" | "directory" = "file") => {
    setFileMenu(false);
    if (capcutBusyRef.current || capcutImportRef.current) {
      notify(ui("请先完成当前剪映项目的导入。", "Finish importing the current CapCut project first."));
      return;
    }
    if (!window.editorAPI && mode === "directory") {
      notify(ui("导入剪映项目文件夹需要桌面版。", "Importing a CapCut project folder requires the desktop app."));
      return;
    }
    if (!confirmReplace()) return;
    if (!window.editorAPI) {
      setSubtitleAction("draft");
      subtitleInput.current?.click();
      return;
    }
    const capturedProject = useEditorStore.getState().project;
    capcutBusyRef.current = true;
    setCapcutBusy(true);
    try {
      const selection = await window.editorAPI.chooseCapcutProject(mode);
      if (!selection) return;
      const pending = { selection, capturedProject };
      capcutImportRef.current = pending;
      if (selection.requiresTimelineChoice) {
        setCapcutImport(pending);
        setCapcutTimelineId(
          selection.recommendedTimelineId ?? selection.timelines[0]?.id ?? "",
        );
        setModal("capcut");
      } else {
        await finishCapcutImport(pending, selection.recommendedTimelineId);
      }
    } finally {
      capcutBusyRef.current = false;
      setCapcutBusy(false);
    }
  };
  const detachAudio = () => {
    if (!active) return;
    const result = detachLinkedAudio(s.project, active.id);
    s.commit(result.project);
    s.select([active.id]);
    notify(ui("音频已分离，画声保持关联；可在底部解除关联", "Audio detached. Video and audio remain linked; use Unlink video and audio to separate them."));
  };
  const applySceneTransition = (transition: TransitionId, seconds: number) => {
    if (!active) throw new Error(ui("请选择一个画面片段", "Select a video or image clip"));
    const result = applyTransition(s.project, active.id, transition, seconds);
    s.commit(result.project);
    notify(transition === "dissolve"
      ? ui(`已添加 ${result.duration.toFixed(2)} 秒叠化（后片段提前重叠）`, `Added a ${result.duration.toFixed(2)} second crossfade (the following clip overlaps earlier)`)
      : ui(`已添加 ${result.duration.toFixed(2)} 秒转场，可撤销`, `Added a ${result.duration.toFixed(2)} second transition; you can undo this`));
  };
  return (
    <div
      className="app-shell"
      style={{ "--timeline-height": `${timelineHeight}px` } as CSSProperties}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) e.preventDefault();
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        const files = Array.from(e.dataTransfer.files);
        void safe(async () => {
          if (window.editorAPI)
            await importMedia(
              files
                .map((file) => window.editorAPI!.getPathForFile(file))
                .filter(Boolean),
            );
          else s.addAssets(await browserAssets(files));
        });
      }}
    >
      <header className="titlebar">
        <div className="brand">
          <span className="brand-icon">
            <img src="./icons/ressoa.png" alt="" />
          </span>
          <strong>Ressoa</strong>{/* RESSOA: marca */}
        </div>
        <div className="titlebar-menus">
          <div className="file-menu-container">
            <button
              aria-label={t("toolbar.fileMenu.aria")}
              onClick={() => setFileMenu(!fileMenu)}
            >
              {t("toolbar.file")}
              <ChevronDown size={12} />
            </button>
            {fileMenu && (
              <div className="file-menu">
                {[
                  ["new", t("toolbar.newProject"), "⌘N"],
                  ["open", t("toolbar.openProject"), "⌘O"],
                  ["save", t("toolbar.saveProject"), "⌘S"],
                  ["save-as", t("toolbar.saveAs"), "⇧⌘S"],
                  ["import", t("toolbar.importMedia"), "⌘I"],
                  ["export", t("toolbar.exportVideo"), "⌘E"],
                ].map(([action, label, shortcut]) => (
                  <button
                    key={action}
                    onClick={() => void safe(() => handleAction(action))}
                  >
                    {label}
                    <kbd>{shortcut}</kbd>
                  </button>
                ))}
                <hr />
                <button onClick={() => void safe(() => handleAction("templates"))} disabled={!window.editorAPI}>{ui("工程模板…", "Project templates…")}</button>
                <button onClick={() => { setFileMenu(false); setModal("package"); }}>{t("toolbar.collectAssets")}</button>
              </div>
            )}
          </div>
          <button onClick={() => setModal("shortcuts")}>{t("toolbar.shortcuts")}</button>
        </div>
        <div className="project-title">
          <input
            aria-label={t("toolbar.projectName.aria")}
            value={s.project.name}
            onFocus={() => s.beginTransaction()}
            onBlur={() => s.endTransaction()}
            onChange={(e) => s.updateProject({ name: e.target.value })}
          />
          <span
            title={s.dirty ? t("toolbar.dirty") : t("toolbar.saved")}
            className={`save-dot ${s.dirty ? "dirty" : ""}`}
          />
        </div>
        <div className="titlebar-actions">
          {RESSOA_CODEX_AGENT_ENABLED && <button aria-label={t("toolbar.assistant.aria")} aria-pressed={assistantOpen} disabled={!window.editorAPI} className={assistantOpen ? "active" : ""} onClick={() => setAssistantOpen(!assistantOpen)}><Sparkles size={15} />{t("toolbar.assistant")}</button>}
          {/* RESSOA: baixar vídeo do YouTube direto para a biblioteca do projeto */}
          {/* RESSOA: o fluxo (vídeo → cortes → legenda → edição → publicar) fica no trilho à esquerda */}
          {window.ressoaAPI && <button className="ressoa-youtube-button" title="Exportar os cortes aprovados" onClick={() => setRessoaStep("publicar")}><Upload size={15} />Publicar cortes</button>}
          <span className="offline-pill">
            <CloudOff size={12} />
            {t("toolbar.offline")}
          </span>
          <button
            title={t("toolbar.saveProject.title")}
            aria-label={t("toolbar.saveProject.aria")}
            onClick={() => void safe(() => save())}
          >
            <Save size={16} />
          </button>
          <button
            title={ui("设置 / Settings · 语言 / Language", "Settings · Language")}
            aria-label={ui("设置 / Settings", "Settings")}
            onClick={() => setModal("settings")}
          >
            <Settings2 size={16} /><span>{ui("设置 / Settings", "Settings")}</span>
          </button>
          <button
            className="primary export-button"
            onClick={() => {
              s.setPlaying(false);
              setModal("export");
            }}
          >
            <Upload size={15} />
            {t("toolbar.export")}
          </button>
        </div>
      </header>
      <EditorWorkspace assistantOpen={assistantOpen}>
        <section className={`resource-panel panel${window.ressoaAPI ? " ressoa-left" : ""}`}>
          {window.ressoaAPI && <RessoaRail step={ressoaStep} onStep={setRessoaStep} working={ressoaJob.phase !== "idle"} pending={ressoaCards.filter((c) => !c.isFull && c.status === "revisar").length} />}
          {(!window.ressoaAPI || ressoaStep === "ferramentas") ? <div className="ressoa-tools">
          <nav className="resource-tabs">
            {[
              ["素材", Video],
              ["音频", Music2],
              ["文本", Type],
              ["贴纸", Shapes],
              ["特效", WandSparkles],
              ["转场", Sparkles],
              ["字幕", Subtitles],
            ].map(([label, Icon]) => (
              <button
                key={label as string}
                className={tab === label ? "active" : ""}
                onClick={() => setTab(label as string)}
              >
                {typeof Icon !== "string" && <Icon size={19} />}
                <span>{ui(label as string, ({ 素材: "Media", 音频: "Audio", 文本: "Text", 贴纸: "Stickers", 特效: "Effects", 转场: "Transitions", 字幕: "Captions" } as Record<string, string>)[label as string])}</span>
              </button>
            ))}
          </nav>
          <div className="resource-body">
            {tab === "贴纸" && <AssetLibrary onAdd={addBuiltin} addingId={addingBuiltin} />}
            {tab === "音频" && window.ressoaAPI && (
              <ToolSwitch labels={["Trilha e sons", "Seus áudios"]}>{[
                <AudioTools key="ressoa" onMusic={addCutMusic} onSound={addCutSound} onOpenEdit={(t) => { setEditTab(t); setRessoaStep("edicao"); }} />,
                <MediaLibrary key="seus" project={{ ...s.project, assets: s.project.assets.filter((a) => a.kind === "audio") }}
                  onImport={(paths) => void safe(() => importMedia(paths))}
                  onPreviewAsset={assetId => showSource({ assetId })}
                  onAddAsset={(assetId) => { setSourceSelection(null); s.addAssetClip(assetId); }}
                  onRemoveAsset={(assetId) => void safe(() => s.removeAsset(assetId))}
                  importing={importing}
                  onImportFiles={(files) => void safe(async () => s.addAssets(await browserAssets(files)))}
                />,
              ]}</ToolSwitch>
            )}
            {(tab === "素材" || (tab === "音频" && !window.ressoaAPI)) && (
              <MediaLibrary
                project={
                  tab === "音频"
                    ? {
                        ...s.project,
                        assets: s.project.assets.filter(
                          (a) => a.kind === "audio",
                        ),
                      }
                    : s.project
                }
                onImport={(paths) => void safe(() => importMedia(paths))}
                onBrowseExamples={tab === "素材" && window.editorAPI
                  ? () => void safe(() => handleAction("templates"))
                  : undefined}
                onPreviewAsset={assetId => showSource({ assetId })}
                agentAssetIds={agentAssetIds}
                onToggleAgentAsset={window.editorAPI ? assetId => void safe(() => {
                  if (agentAssetIds.has(assetId)) s.removeAgentMedia(assetId);
                  else s.attachAgentMedia({ assetId });
                }) : undefined}
                onAddAsset={(assetId) => { setSourceSelection(null); s.addAssetClip(assetId); }}
                onRemoveAsset={(assetId) =>
                  void safe(() => s.removeAsset(assetId))
                }
                importing={importing}
                onImportFiles={(files) =>
                  void safe(async () => s.addAssets(await browserAssets(files)))
                }
                onRevealAsset={(assetId) =>
                  void safe(() => {
                    const asset = s.project.assets.find(
                      (a) => a.id === assetId,
                    );
                    if (asset?.missing) return relink(asset);
                    if (asset && window.editorAPI)
                      return window.editorAPI.revealPath(asset.path);
                  })
                }
              />
            )}
            {tab === "文本" && (window.ressoaAPI
              ? <ToolSwitch labels={["Para cortes", "Todos os modelos"]}>{[
                  <TextTools key="cortes" info={sermonInfo} onInfo={updateSermonInfo} hook={hookFromTimeline(s.project.activeTimeline?.name)} onAdd={addCutText} />,
                  <TextLibrary key="todos" onAdd={addStyledText} onBlank={s.addText} />,
                ]}</ToolSwitch>
              : <TextLibrary onAdd={addStyledText} onBlank={s.addText} />)}
            {tab === "字幕" && <SubtitlePanel onSpeech={setSpeechMode} onImport={() => safe(readSubtitles)} onExport={() => safe(exportSubtitles)} />}
            {tab === "特效" && (
              <EffectsPanel
                clip={active}
                project={s.project}
                kind={activeTrack?.kind}
                locked={activeTrack?.locked}
                onApply={(patch) => {
                  if (active) s.updateClip(active.id, patch);
                  else notify(ui("先选择一个时间线片段", "Select a timeline clip first"));
                }}
              />
            )}
            {tab === "转场" && <TransitionLibrary
              disabled={!active || !!active.text || activeTrack?.kind === "audio" || !!activeTrack?.locked}
              onApply={(transition,seconds)=>void safe(()=>applySceneTransition(transition,seconds))}
            />}
          </div>
          </div> : <div className="ressoa-left__main">
            {ressoaStep === "video" && <YoutubeDialog
        embedded
        onClose={() => setRessoaStep("cortes")}
        onDownloaded={(result) => importMedia([result.filepath])}
        confirmNewProject={confirmReplace}
        projectVideos={s.project.assets.filter((a) => a.kind === "video" && !a.missing)}
        importVideo={async () => {
          const assets = await window.editorAPI!.importMedia();
          return assets.find((a) => a.kind === "video") ?? null;
        }}
        onTranscribed={async ({ source, transcript }) => {
          // RESSOA: "já é um corte" — projeto 9:16 com o vídeo inteiro e a legenda simples; segue para a Legenda.
          const asset = source.asset ?? (await window.editorAPI!.importMedia([source.filepath]))[0];
          if (!asset) throw new Error("Não consegui importar o vídeo.");
          s.setProject(buildSingleCutProject({ asset, words: transcript.words, projectName: source.title }));
          setRessoaStep("legenda");
          notify(`Vídeo transcrito (${transcript.words.length} palavras). Escolha o estilo da legenda e clique em Aplicar.`);
        }}
        onCutsReady={async ({ source, cuts, videoType, requested }) => {
          // RESSOA (Fase 2b): projeto novo com 1 timeline por corte (vídeo baixado, do computador ou do projeto).
          const asset = source.asset ?? (await window.editorAPI!.importMedia([source.filepath]))[0];
          if (!asset) throw new Error("Não consegui importar o vídeo.");
          s.setProject(buildCutsProject({ asset, cuts: cuts.cuts, words: cuts.words, speech: cuts.speech, silences: cuts.silences, videoType, projectName: source.title }));
          const made = cuts.cuts.length;
          notify(made < requested
            ? `${made} de ${requested} cortes prontos — a IA não achou mais trechos bons neste vídeo.`
            : `${made} cortes prontos. Revise na galeria de cortes.`);
        }}
      />}
            {ressoaStep === "cortes" && <CutsPanel
              cards={ressoaCards}
              onOpen={(id) => s.openTimeline(id)}
              onReopen={tabs.reopen} // RESSOA: 2 cliques trazem a aba de volta
              onStatus={(id, status) => setCutStatuses(saveCutStatus(s.project.id, id, status))}
              onMoreCuts={() => {
                if (!rv.asset) { notify("Abra um corte com o vídeo para pedir mais cortes."); return; }
                setMoreCutsAsset(rv.asset);
              }}
              onNewVideo={() => setRessoaStep("video")}
            />}
            {(ressoaStep === "legenda" || ressoaStep === "edicao") && !rv.asset && <RessoaEmpty onVideo={() => setRessoaStep("video")} text="Abra um corte (na galeria de cortes) para editar a legenda e a edição." />}
            {(ressoaStep === "legenda" || ressoaStep === "edicao") && rv.asset && !rv.transcript && (rv.loading
              ? <RessoaEmpty onVideo={() => setRessoaStep("video")} text="Carregando a transcrição…" />
              : <TranscribeHere
                key={rv.asset.id}
                asset={rv.asset}
                onVideo={() => setRessoaStep("video")}
                onTranscribed={(result) => {
                  // "Já é um corte" (importado pela Mídia): legenda simples nos trechos do timeline e segue na Legenda.
                  s.updateProject(recaptionTimeline(s.project, { assetPath: rv.asset!.path, videoType: "culto", words: result.words }));
                  rv.reload();
                  const vertical = s.project.height > s.project.width;
                  notify(`Vídeo transcrito (${result.words.length} palavras) e legenda simples colocada.${vertical ? "" : " O projeto não está em 9:16: ajuste o formato nas propriedades do projeto se for para Reels/Shorts."}`);
                }}
              />)}
            {ressoaStep === "legenda" && rv.asset && rv.transcript && <>
              <div className="ressoa-left__tools ressoa-left__tools--bar" role="toolbar" aria-label="Ferramentas da legenda">
                <button type="button" title="Legenda simples a partir da transcrição (depois de estender ou encurtar um corte)"
                  onClick={() => void safe(async () => {
                    if (!window.confirm("Refazer a legenda simples deste timeline a partir da transcrição? A legenda atual deste timeline será substituída (Ctrl+Z desfaz).")) return;
                    s.updateProject(recaptionTimeline(s.project, { assetPath: rv.asset!.path, videoType: "culto", words: rv.transcript! }));
                    notify("Legenda simples refeita para os trechos que estão no timeline.");
                  })}><Captions size={14} /> Refazer legenda simples</button>
                <button type="button" title="Reaplica o estilo em uso em todos os cortes, com os tempos da transcrição alinhados à fala"
                  onClick={() => void safe(() => applyCaptionStyle(loadProjectStyle(s.project.id), "cortes", rv.edits))}>
                  <Captions size={14} /> Relegendar todos os cortes
                </button>
                <button type="button" title="Transcreve o vídeo de novo (no computador ou na nuvem) e relegenda os cortes" onClick={() => setRetranscribing(true)}>
                  <Captions size={14} /> Retranscrever
                </button>
              </div>
              {retranscribing && <TranscribeHere
                again
                key={`re-${rv.asset.id}`}
                asset={rv.asset}
                onVideo={() => setRetranscribing(false)}
                onTranscribed={async (result) => {
                  // Transcrição nova (as edições da pessoa já foram levadas para ela): relegenda os cortes no estilo em uso.
                  setRetranscribing(false);
                  rv.reload();
                  await safe(() => applyCaptionStyle(loadProjectStyle(s.project.id), "cortes", result.edits ?? rv.edits, result.words));
                }}
              />}
              <CaptionStudio
        embedded
        key={`cap-${s.project.id}-${rv.asset.id}`}
        videoName={rv.asset.name}
        words={timelineWords(s.project, rv.asset, rv.transcript!)}
        initialTemplate={loadProjectStyle(s.project.id)}
        savedTemplates={loadSavedTemplates()}
        initialEdits={rv.edits}
        onClose={() => setRessoaStep("cortes")}
        onSaveTemplate={saveTemplate}
        onDeleteTemplate={deleteSavedTemplate}
        onChooseReferences={() => window.ressoaAPI!.chooseReferences()}
        onStudy={(request) => window.ressoaAPI!.studyCaptions(request)}
        onCancelStudy={() => void window.ressoaAPI?.cancelStudy()}
        onApply={(template, scope, edits, trechos) => (trechos ? applyCaptionInParts(template, scope, edits, trechos.max) : applyCaptionStyle(template, scope, edits))}
      />
            </>}
            {ressoaStep === "edicao" && rv.asset && rv.transcript && <EditStudio
        embedded
        key={`ed-${s.project.id}-${rv.asset.id}`}
        initialTab={editTab}
        videoName={rv.asset.name}
        initialEdit={loadProjectEdit(s.project.id)}
        initialMusicPick={loadMusicPick(s.project.id)}
        onMusicPick={(pick) => saveMusicPick(s.project.id, pick)}
        onClose={() => setRessoaStep("cortes")}
        analyzeClean={(options, excluded) => {
          // Limpeza (Fase 8): o que sairia do timeline aberto e quanto ele encurta.
          const project = useEditorStore.getState().project;
          const words = wordsInClips(project, rv.asset!, rv.transcript!);
          const removals = findRemovals(words, options);
          const chosen = new Set(removals.filter((r) => !excluded.has(r.id)).flatMap((r) => r.words));
          const result = cleanContent(project, rv.asset!, words, chosen, options.pace);
          return { removals, before: result.before, after: result.pieces ? result.after : result.before };
        }}
        study={{
          // RESSOA: Estudar edição — a legenda do modelo vai para todos os cortes e fica nos modelos de legenda.
          onApplyCaption: async (template) => {
            saveTemplate(template);
            return applyCaptionStyle(template, "cortes", rv.edits);
          },
        }}
        recorte={{
          // RESSOA: vídeo numa caixa arredondada sobre fundo de cor/imagem (aba Recorte).
          storageKey: `ressoa.recorte.${s.project.id}`,
          duration: projectDuration(s.project),
          playhead: () => useEditorStore.getState().playhead,
          sampleFrame: async () => {
            const project = useEditorStore.getState().project;
            const first = project.clips.filter((c) => c.assetId === rv.asset!.id && !c.text).sort((a, b) => a.start - b.start)[0];
            if (!first) return null;
            const t = first.sourceIn + Math.min(1, first.duration / 2) * (first.speed > 0 ? first.speed : 1);
            const [shot] = await window.ressoaAPI!.faceFrames({ filepath: rv.asset!.path, times: [t] });
            return shot?.jpeg ?? null;
          },
          pickImage: async () => {
            const assets = await window.editorAPI!.importMedia();
            if (!assets.length) return null;
            const image = assets.find((a) => a.kind === "image");
            if (!image) throw new Error("Escolha uma imagem (JPG, PNG ou WebP) para o fundo.");
            return { path: image.path, name: image.name, url: image.url };
          },
          onApply: runRecorte,
          onRemove: async (scope) => {
            const store = useEditorStore.getState();
            const result = removeRecorteFromProject(store.project, rv.asset!, scope);
            store.updateProject(result.project);
            return `Recorte tirado de ${result.timelines} corte(s): o vídeo voltou para a tela cheia. Ctrl+Z desfaz.`;
          },
        }}
        pieces={{
          storageKey: `ressoa.pieces.${s.project.id}`,
          onGenerate: async (settings, ids) => {
            // Animações (Fase 8): a IA escolhe momentos e textos na fala do corte aberto (com o roteiro);
            // cada peça é desenhada no visual escolhido e entra na faixa "Animações".
            const api = window.ressoaAPI!;
            const before = useEditorStore.getState().project;
            const words = timelineWords(before, rv.asset!, rv.transcript!, rv.edits.corrections).map((w) => ({ w: w.word, s: w.start, e: w.end }));
            const plan = await api.planPieces({ words, brief: settings.brief, ids, density: settings.density, max: settings.max });
            if (!plan.length) return "A IA não achou momentos para animação neste corte (tente outro ritmo, mais tipos ou um roteiro).";
            const placed: PlacedPiece[] = [];
            const failed: string[] = [];
            for (const item of plan) {
              try {
                const r = await api.renderPiece({ id: item.id, values: item.values, dur: item.dur, theme: settings.theme });
                placed.push({ asset: r.asset, at: item.at, duration: r.duration });
              } catch (err) {
                failed.push(`${item.id} (${err instanceof Error ? err.message : String(err)})`);
              }
            }
            const store = useEditorStore.getState();
            if (store.project !== before) throw new Error("O projeto mudou enquanto as animações eram desenhadas. Gere de novo.");
            const result = applyPiecesToContent(timelineContent(store.project), placed);
            const assets = placed.map((p) => p.asset).filter((a, i, all) => all.findIndex((x) => x.path === a.path) === i && !store.project.assets.some((x) => x.path === a.path));
            const byPath = new Map([...store.project.assets, ...assets].map((a) => [a.path, a.id]));
            const content = { ...result.content, clips: result.content.clips.map((c) => {
              const asset = placed.find((p) => p.asset.id === c.assetId)?.asset;
              return asset ? { ...c, assetId: byPath.get(asset.path) ?? c.assetId } : c;
            }) };
            store.updateProject({ ...store.project, ...content, assets: [...store.project.assets, ...assets] });
            const nope = failed.length ? ` Não deu para desenhar: ${failed.join("; ")}.` : "";
            return `${result.pieces} animação(ões) neste corte: ${plan.slice(0, result.pieces).map((p) => p.why || p.id).join(" · ")}.${nope} Ctrl+Z desfaz.`;
          },
          onClear: () => {
            const store = useEditorStore.getState();
            const result = applyPiecesToContent(timelineContent(store.project), []);
            store.updateProject({ ...store.project, ...result.content });
            return "Animações tiradas deste corte. Ctrl+Z desfaz.";
          },
        }}
        onClean={async (options, excluded, scope) => {
          const store = useEditorStore.getState();
          const result = cleanProject(store.project, { asset: rv.asset!, transcript: rv.transcript!, options, excluded: new Set(excluded), scope });
          if (!result.timelines) throw new Error("Nada para limpar neste timeline.");
          store.updateProject(result.project);
          // A legenda sai dos trechos que ficaram: refeita no estilo em uso, já alinhada.
          await applyCaptionStyle(loadProjectStyle(store.project.id), scope, rv.edits);
          return `Fala limpa em ${result.timelines} corte(s): ${result.removals} trecho(s) tirados e os respiros encurtados — ${result.removedSeconds.toFixed(1)} s a menos. Legenda refeita e alinhada. Aplique a Edição de novo para zoom, transições e trilha. Ctrl+Z desfaz.`;
        }}
        onApply={runEdit}
        styles={{
          onApply: runStyle,
          // O visual que está no projeto agora vira um estilo (recorte só se algum corte está em caixa).
          snapshot: (name) => {
            const project = useEditorStore.getState().project;
            const framed = [project, ...(project.otherTimelines ?? [])].some((t) => t.clips.some((c) => c.frame));
            const saved = localStorage.getItem(`ressoa.recorte.${project.id}`);
            return {
              id: `meu-${Date.now().toString(36)}`, name, description: "Salvo do visual de um projeto.",
              recorte: framed && saved ? normalizeRecorte(JSON.parse(saved)) : null,
              legenda: { ...loadProjectStyle(project.id), name, builtIn: false },
              edit: loadProjectEdit(project.id),
              createdAt: new Date().toISOString(),
            };
          },
        }}
      />}
            {ressoaStep === "publicar" && <PublishPanel
              key={`pub-${s.project.id}`}
              cards={ressoaCards}
              onCancel={() => {
                publishCancel.current = true;
                if (publishJob.current) void window.editorAPI?.cancelExport(publishJob.current);
              }}
              onPublish={async (ids, quality, onProgress, loudness) => {
                if (!window.editorAPI) throw new Error("Exportar precisa do app instalado.");
                publishCancel.current = false;
                const api = window.editorAPI;
                return publishCuts({
                  api: { publishFolder: (names) => window.ressoaAPI!.publishFolder(names), exportProject: (project, options) => api.exportProject(clone(project), options), onExportProgress: api.onExportProgress },
                  project: useEditorStore.getState().project, statuses: cutStatuses, ids, quality, onProgress,
                  isCancelled: () => publishCancel.current, loudness,
                  onJob: (id) => { publishJob.current = id; },
                });
              }}
            />}
          </div>}
        </section>
        {previewedPlan ? <AgentPlanPreview key={previewedPlan.id} plan={previewedPlan} proxies={previewProxies} onClose={() => s.setAgentPreview(null)} /> : sourceAsset ? <SourcePreview
          asset={sourceAsset}
          fps={s.project.fps}
          initialRange={sourceSelection?.range}
          tracks={s.project.tracks.filter(t => t.kind === sourceAsset.kind || (sourceAsset.kind === "image" && t.kind === "video"))}
          onClose={() => setSourceSelection(null)}
          onUseInAgent={window.editorAPI ? range => void safe(() => s.attachAgentMedia({ assetId: sourceAsset.id, range })) : undefined}
          onAddRange={(sourceIn, duration, mode, trackId) => void safe(() => {
            s.placeAsset(sourceAsset.id, trackId, { sourceIn, duration }, mode ?? "insert");
            setSourceSelection(null);
          })}
        /> : <Player
          project={s.project}
          proxies={previewProxies}
          selectedIds={s.selectedIds}
          playhead={s.playhead}
          playing={s.playing}
          onSelect={s.select}
          onUpdateClip={s.updateClip}
          onSeek={s.seek}
          onPlayingChange={s.setPlaying}
        />}
        <div className={`editor-right-dock${assistantOpen && agentInspectorOpen ? " inspector-visible" : ""}`}>
          {(!assistantOpen || agentInspectorOpen) && <Inspector
            project={s.project}
            clip={active}
            playhead={s.playhead}
            onUpdate={(patch) => active && s.updateClip(active.id, patch)}
            onProjectUpdate={s.updateProject}
            onNormalizeAudio={window.editorAPI && !activeTrack?.locked ? () => { s.setPlaying(false); setModal("normalize"); } : undefined}
          />}
          {assistantOpen && <AssistantPanel
            inspectorVisible={agentInspectorOpen}
            onToggleInspector={() => setAgentInspectorOpen(!agentInspectorOpen)}
            importing={importing}
            onImportMedia={() => void safe(() => importMedia())}
            onPreviewMedia={selection => { setTab("素材"); showSource(selection); }}
            onSpeechSetup={() => { s.setPlaying(false); setModal("agent-speech-setup"); }}
            onClose={() => setAssistantOpen(false)}
          />}
        </div>
        <div className="timeline-pane">
          <div
            className="timeline-resize"
            role="separator"
            tabIndex={0}
            aria-label={ui("调整时间线高度", "Resize timeline height")}
            aria-orientation="horizontal"
            aria-valuenow={Math.round(timelineHeight)}
            aria-valuemin={190}
            aria-valuemax={Math.max(190, window.innerHeight - 290)}
            title={ui("拖动调整时间线高度", "Drag to resize the timeline")}
            onKeyDown={(event) => {
              if (event.key === "ArrowUp" || event.key === "ArrowDown") {
                event.preventDefault();
                resizeTimeline(
                  timelineHeight + (event.key === "ArrowUp" ? 20 : -20),
                );
              }
            }}
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              event.preventDefault();
              timelineResize.current = {
                y: event.clientY,
                height: timelineHeight,
              };
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              const drag = timelineResize.current;
              if (drag) resizeTimeline(drag.height + drag.y - event.clientY);
            }}
            onPointerUp={(event) => {
              timelineResize.current = null;
              if (event.currentTarget.hasPointerCapture(event.pointerId))
                event.currentTarget.releasePointerCapture(event.pointerId);
            }}
            onPointerCancel={() => {
              timelineResize.current = null;
            }}
          />
          <TimelineTabs
            key={s.project.id}
            project={s.project}
            onOpen={s.openTimeline}
            onCreate={(name, defaultName, duplicate) => void safe(() => s.createTimeline(name, defaultName, duplicate))}
            onRename={s.renameTimeline}
            onDelete={s.deleteTimeline} // RESSOA
            closedIds={tabs.closed} // RESSOA: fechar a aba do corte
            onCloseTab={tabs.close}
          />
          <Timeline
            project={s.project}
            selectedIds={s.selectedIds}
            playhead={s.playhead}
            playing={s.playing}
            zoom={s.zoom}
            onSeek={(time) => { setSourceSelection(null); s.seek(time); }}
            onSelect={(ids) => { setSourceSelection(null); s.select(ids); }}
            onClipUpdate={s.updateClip}
            onMoveClips={s.moveClips}
            onTrim={s.trim}
            onSplit={s.split}
            onDelete={() => void safe(s.deleteSelected)}
            onZoom={s.setZoom}
            onTrackUpdate={s.updateTrack}
            onTrackDelete={s.deleteTrack}
            onTrackMove={s.reorderTrack}
            onAddTrack={s.addTrack}
            onDropAsset={(assetId, time, trackId) => {
              setSourceSelection(null); s.addAssetClip(assetId, time, trackId);
            }}
            snapping={s.snapping}
            onSnappingChange={s.setSnapping}
            magnetic={s.magnetic}
            onMagneticChange={s.setMagnetic}
            onDuplicate={s.duplicate}
            onAddText={s.addText}
            onDuckAudio={window.editorAPI ? () => { s.setPlaying(false); setModal("duck"); } : undefined}
            beatSnapping={beatSnapping}
            beatTools={<BeatTools snapping={beatSnapping} setSnapping={setBeatSnapping} notify={notify} />}
            onUndo={s.undo}
            onRedo={s.redo}
            canUndo={s.past.length > 0}
            canRedo={s.future.length > 0}
            inOut={manualCut.enabled ? manualCut.marks : undefined} // RESSOA: corte manual
            onInOutDrag={manualCut.enabled ? manualCut.drag : undefined}
            rangeTools={<ManualCutBar cut={manualCut} playhead={s.playhead} />}
          />
        </div>
      </EditorWorkspace>
      <footer className="app-status">
        <span>
          <span className="status-dot" />{" "}
              {t("toolbar.statusBar.summary", {
                platform: window.editorAPI ? t("toolbar.statusBar.desktop") : t("toolbar.statusBar.browser"),
                assets: s.project.assets.length,
                clips: s.project.clips.length,
              })}
        </span>
        <div>
          {active && s.project.assets.find(a => a.id === active.assetId)?.kind === "video" && <>
            <button disabled={activeTrack?.locked} onClick={() => { s.setPlaying(false); setModal("reverse"); }}>{ui("倒放", "Reverse")}</button>
            <button disabled={activeTrack?.locked} onClick={() => { s.setPlaying(false); setModal("freeze"); }}>{ui("定格", "Freeze frame")}</button>
          </>}
          {active?.linkId && <button onClick={() => { s.unlinkSelected(); }} disabled={s.project.clips.some(c => c.linkId === active.linkId && s.project.tracks.find(t => t.id === c.trackId)?.locked)}>{ui("解除画声关联", "Unlink video and audio")}</button>}
          {active?.assetId &&
            s.project.assets.find((a) => a.id === active.assetId)?.kind === "video" &&
            s.project.assets.find((a) => a.id === active.assetId)?.hasAudio && !active.linkId && (
              <button onClick={() => void safe(detachAudio)}>{ui("分离音频", "Detach audio")}</button>
            )}
          {s.project.assets.some((a) => a.missing) && (
            <button
              onClick={() =>
                void safe(() =>
                  relink(s.project.assets.find((a) => a.missing)!),
                )
              }
            >
              {ui("重新链接丢失素材", "Relink missing media")}</button>
          )}
          <span>{s.dirty ? t("toolbar.status.dirty") : t("toolbar.status.ready")}</span>
          <button title={t("toolbar.recentProjects")} onClick={() => setModal("settings")}>
            <FolderOpen size={12} />
          </button>
        </div>
      </footer>
      {toast && (
        <div role="status" className="toast">
          <Info size={16} />
          <span>{localizeMessage(toast, language)}</span>
          <button aria-label={ui("关闭提示", "Dismiss notification")} onClick={() => setToast("")}>
            <X size={13} />
          </button>
        </div>
      )}
      {speechMode && <SpeechDialog mode={speechMode} onClose={() => setSpeechMode(null)} />}
      {/* RESSOA: o arquivo baixado entra pelo mesmo fluxo de importação do ReaCut */}
      
      
      {moreCutsAsset && <MoreCutsDialog
        videoName={moreCutsAsset.name}
        defaultCount={(() => { try { return Number(JSON.parse(localStorage.getItem("ressoa.youtube") || "{}").count) || 5; } catch { return 5; } })()}
        onClose={() => setMoreCutsAsset(null)}
        onCancel={() => void window.ressoaAPI?.cancelCuts()}
        onRun={async (count) => {
          const result = await window.ressoaAPI!.moreCuts({ filepath: moreCutsAsset.path, count });
          const { project, added } = appendCutsToProject(useEditorStore.getState().project, {
            asset: moreCutsAsset, cuts: result.cuts, words: result.words, speech: result.speech, silences: result.silences,
          });
          if (!added) throw new Error("A IA não encontrou outros trechos bons neste vídeo além dos que já sugeriu.");
          useEditorStore.getState().updateProject(project);
          notify(added < count
            ? `${added} de ${count} cortes novos — a IA não achou mais trechos diferentes.`
            : `${added} cortes novos adicionados antes do vídeo completo.`);
        }}
      />}
      
      {(modal === "normalize" || modal === "duck") && <AudioMixDialog mode={modal} onClose={() => setModal(null)} />}
      {(modal === "reverse" || modal === "freeze") && <DerivativeDialog mode={modal} onClose={() => setModal(null)} />}
      {modal === "templates" && <TemplateDialog onClose={() => setModal(null)} onCreate={(base, replaced) => {
        if (!confirmReplace()) return false;
        const store=useEditorStore.getState(); store.setProject(base); store.commit(replaced);
        useEditorStore.setState({dirty:true}); return true;
      }} />}
      {modal === "package" && <PackageDialog project={clone(s.project)} onClose={() => setModal(null)} />}
      {modal === "export" && (
        <ExportDialog
          project={s.project}
          selectedIds={s.selectedIds}
          onClose={() => setModal(null)}
          notify={notify}
        />
      )}
      {modal === "capcut" && capcutImport && (
        <ModalShell title={ui("选择剪映时间线", "Choose a CapCut timeline")} onClose={cancelCapcutImport}>
          <div className="modal-body">
            <p>
              <strong>{capcutImport.selection.name}</strong>{" "}
              {ui("包含多条时间线。可导入一条或合并到同一个 RessoaApp 工程。", "contains multiple timelines. Import one or keep them together in one RessoaApp project.")}</p>
            <label>
              {ui("时间线", "Timeline")}<select
                aria-label={ui("剪映时间线", "CapCut timeline")}
                value={capcutTimelineId}
                disabled={capcutBusy}
                onChange={(event) => setCapcutTimelineId(event.target.value)}
              >
                {capcutImport.selection.timelines.map((timeline) => (
                  <option key={timeline.id} value={timeline.id}>
                    {timeline.name}
                    {timeline.isActive ? ui(" · 当前编辑", " · Currently editing") : ""}
                    {timeline.isMain ? ui(" · 主时间线", " · Main timeline") : ""}
                  </option>
                ))}
              </select>
            </label>
            {capcutImport.selection.warnings.map((warning) => (
              <p className="muted" key={warning}>
                {localizeMessage(warning, language)}
              </p>
            ))}
            <p className="muted">{ui("导入后请核对画面、文字和效果。", "Review video, text and effects after importing.")}</p>
          </div>
          <footer>
            <button disabled={capcutBusy} onClick={cancelCapcutImport}>
              {ui("取消", "Cancel")}</button>
            {capcutImport.selection.timelines.length <= MAX_PROJECT_TIMELINES && <button
              disabled={capcutBusy}
              onClick={() => void safe(() => finishCapcutImport(capcutImport, capcutTimelineId, true))}
            >{ui("导入全部时间线", "Import all timelines")}</button>}
            <button
              className="primary"
              disabled={capcutBusy || !capcutTimelineId}
              onClick={() =>
                void safe(() =>
                  finishCapcutImport(capcutImport, capcutTimelineId),
                )
              }
            >
              {capcutBusy ? ui("正在导入…", "Importing…") : ui("导入所选时间线", "Import selected timeline")}
            </button>
          </footer>
        </ModalShell>
      )}
      {modal === "shortcuts" && (
        <ModalShell title={t("shortcuts.title")} onClose={() => setModal(null)}>
          <div className="shortcut-list">
            {shortcuts.map(([action, keys]) => (
              <div key={action}>
                <span>{t(action)}</span>
                <kbd>{keys}</kbd>
              </div>
            ))}
          </div>
          <footer>
            <span className="muted small">
              {t("shortcuts.windowsHint")}
            </span>
            <button className="primary" onClick={() => setModal(null)}>
              {t("dialog.ok")}
            </button>
          </footer>
        </ModalShell>
      )}
      {modal === "about" && (
        <ModalShell title={ui("关于 Ressoa", "About Ressoa")} onClose={() => setModal(null)}>
          <div className="about-body">
            <div className="about-logo">
              <img src="./icons/ressoa.png" width="58" height="58" alt={ui("RessoaApp 图标", "RessoaApp icon")} />
            </div>
            <h2>Ressoa</h2>
            {/* RESSOA: atribuição do projeto de origem (licença MIT) */}
            <p>{ui("基于开源编辑器 ReaCut（MIT 许可证）。", "Editor based on the open-source ReaCut project (MIT License). Editor baseado no ReaCut, de código aberto (licença MIT).")}</p>
            <span>{appVersion} {ui("· 独立开源桌面视频编辑器", " · Independent open-source desktop video editor")}</span>
            <p>
              {ui("利用 REA 研究可观察的剪辑流程，以独立代码实现离线编辑。核心源码采用 MIT 许可证。macOS 安装包内置 FFmpeg / FFprobe 与 x264（GPL-2.0-or-later），对应源码、构建脚本及许可文件位于应用资源的 media-tools 目录。", "ReaCut uses REA to study observable editing workflows and independently implements offline editing. Core source code is MIT licensed. The macOS app bundles FFmpeg / FFprobe and x264 (GPL-2.0-or-later); corresponding source, build scripts and licenses are in the application resources' media-tools directory.")}</p>
            <p className="muted">
              {ui("非剪映官方产品。不包含剪映的专有代码、库或素材。", "Not an official CapCut product. Contains no proprietary CapCut code, libraries or assets.")}</p>
          </div>
          <footer>
            <button className="primary" onClick={() => setModal(null)}>
              {ui("关闭", "Close")}</button>
          </footer>
        </ModalShell>
      )}
      {modal === "updates" && <UpdateDialog autoCheck onClose={() => setModal(null)} />}
      {(modal === "speech-setup" || modal === "agent-speech-setup") && (
        <ModalShell title={ui("本地字幕设置", "Local caption setup")} onClose={closeSpeechSetup}>
          <div className="modal-body"><SpeechSetup /></div>
          <footer>
            <button onClick={closeSpeechSetup}>
              {modal === "speech-setup" ? ui("返回设置", "Back to settings") : ui("完成", "Done")}
            </button>
          </footer>
        </ModalShell>
      )}
      {modal === "settings" && (
        <ModalShell title={t("settings.title")} onClose={() => setModal(null)}>
          <div className="modal-body">
          {/* RESSOA: sem "Verificar atualizações" do ReaCut (GitHub) — a atualização do Ressoa é interna. */}
          <h3>{ui("语言 / Language", t("settings.language"))}</h3>
              <p className="muted small">{t("settings.language.description")}</p>
              <select
                aria-label={ui("语言 / Language", t("settings.language"))}
                value={languagePreference}
                onChange={(e) => setLanguage(e.target.value as LanguagePreference)}
                style={{ marginTop: "0.5rem", marginBottom: "1rem" }}
              >
                <option value="system">{t("settings.language.system")}</option>
                <option value="pt-BR">{t("settings.language.pt-BR")}</option>
                <option value="zh-CN">{t("settings.language.zh-CN")}</option>
                <option value="en">{t("settings.language.en")}</option>
                <option value="tr">{t("settings.language.tr")}</option>
              </select>
            <AiKeysPanel /> {/* RESSOA: chaves de IA (modo local) */}
            <div className={`engine-status ${system.ffmpeg ? "ready" : ""}`}>
              {system.ffmpeg ? <CheckCircle2 size={18} /> : <Info size={18} />}
              <div>
                <strong>
                  {system.ffmpeg ? t("settings.engine.ready") : t("settings.engine.missing")}
                </strong>
                <span>
                  {system.ffmpegVersion ?? t("settings.engine.hint")}
                </span>
              </div>
            </div>
            <p className="muted small">
              {system.ffmpegPath ?? t("settings.engine.bundledHint")}
            </p>
            <div className="button-row">
              <button
                onClick={() =>
                  void safe(async () => {
                    await window.editorAPI?.chooseMediaTool("ffmpeg");
                    await refreshSystem();
                  })
                }
              >
                {t("settings.engine.chooseFfmpeg")}
              </button>
              <button
                onClick={() =>
                  void safe(async () => {
                    await window.editorAPI?.chooseMediaTool("ffprobe");
                    await refreshSystem();
                  })
                }
              >
                {t("settings.engine.chooseFfprobe")}
              </button>
            </div>
            {window.editorAPI && <>
              <h3>{ui("预览性能", "Preview performance")}</h3>
              <label className="settings-proxy-toggle">
                <input type="checkbox" checked={previewProxies.enabled} onChange={previewProxies.toggle} />
                <span>{ui("代理模式", "Proxy mode")}</span>
              </label>
              <p className="muted small">{ui("为时间线里的高清素材生成较小的预览文件。导出使用原素材。", "Makes smaller preview files for high-resolution timeline media. Exports use the original files.")}</p>
              <h3>{ui("本地字幕", "Local captions")}</h3>
              <button onClick={() => setModal("speech-setup")}>{ui("配置本地字幕…", "Configure local captions…")}</button>
            </>}
            <h3>{t("settings.recentProjects")}</h3>
            {recent.length === 0 ? (
              <p className="muted small">{t("settings.recentProjects.empty")}</p>
            ) : (
              <div className="recent-list">
                {recent.map((p) => (
                  <button
                    key={p.path}
                    onClick={() =>
                      void safe(async () => {
                        if (!confirmReplace()) return;
                        const result =
                          await window.editorAPI?.openRecentProject(p.path);
                        if (result) {
                          s.setProject(result.project, result.path);
                          setModal(null);
                        }
                      })
                    }
                  >
                    <FolderOpen size={16} />
                    <div>
                      <strong>{p.name}</strong>
                      <span>{p.path}</span>
                    </div>
                  </button>
                ))}
              </div>
            )}
            <div className="future-feature">
              <CloudOff size={16} />
              <div>
                <strong>{t("settings.futureFeatures.title")}</strong>
                <p>{t("settings.futureFeatures.description")}</p>
              </div>
            </div>
          </div>
          <footer>
            <button onClick={() => setModal("about")}>{t("settings.about")}</button>
            <button className="primary" onClick={() => setModal(null)}>
              {t("settings.done")}
            </button>
          </footer>
        </ModalShell>
      )}
      {recover && (
        <ModalShell
          title={ui("恢复上次编辑", "Recover previous edits")}
          onClose={() => {
            setRecover(null);
          }}
        >
          <div className="modal-body">
            <p>
              {ui("发现本机自动保存的项目", "Found a locally autosaved project: ")}<strong>{recover.name}</strong>{ui("，包含", " with ")}{" "}
              {recover.clips.length} {ui("个片段。", " clips.")}</p>
            <p className="muted">{ui("恢复后可继续编辑，并另存为项目文件。", "Recover to continue editing, then save as a project file.")}</p>
          </div>
          <footer>
            <button onClick={() => setRecover(null)}>{ui("新建空项目", "Start a blank project")}</button>
            <button
              className="primary"
              onClick={() => {
                s.setProject(recover);
                setRecover(null);
                notify(ui("已恢复上次编辑", "Previous edits recovered"));
              }}
            >
              {ui("恢复项目", "Recover project")}</button>
          </footer>
        </ModalShell>
      )}
      <input
        ref={subtitleInput}
        type="file"
        style={{ display: "none" }}
        accept={subtitleAction === "draft" ? ".json" : ".srt,.vtt"}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file)
            void safe(async () => {
              const text = await file.text();
              if (subtitleAction === "draft") {
                const imported = importCapcutDraft(text);
                s.setProject(imported.project);
                notify(imported.warnings.join(" "));
              } else {
                const cues = parseSubtitles(text);
                if (!cues.length) throw new Error(ui("字幕文件没有有效字幕", "The subtitle file contains no valid captions"));
                s.addSubtitles(cues);
              }
            });
          e.target.value = "";
        }}
      />
    </div>
  );
  async function relink(asset: MediaAsset) {
    if (!window.editorAPI) return;
    const projectId = useEditorStore.getState().project.id;
    const result = await window.editorAPI.relinkAsset(asset);
    if (!result) return;
    // A separated audio layer still references the same video source. Relink every
    // reference together, preserving its role and identity within the project.
    let source = result;
    if (
      result.kind === "audio" &&
      useEditorStore
        .getState()
        .project.assets.some((a) => a.path === asset.path && a.kind === "video")
    )
      source = (await window.editorAPI.importMedia([result.path]))[0] ?? result;
    const current = useEditorStore.getState();
    if (current.project.id !== projectId) return;
    if (current.project.assets.some((a) => a.id === asset.id))
      current.commit(validateProject({
        ...current.project,
        assets: current.project.assets.map((a) =>
          a.path === asset.path
            ? {
                ...source,
                id: a.id,
                name: a.name,
                kind: a.kind,
                ...(a.kind === "audio"
                  ? { width: 0, height: 0, thumbnail: undefined }
                  : {}),
              }
            : a,
        ),
      }));
  }
}
