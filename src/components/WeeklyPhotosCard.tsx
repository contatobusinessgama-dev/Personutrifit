import React, { useEffect, useMemo, useRef, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import {
  AlertTriangle,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  Cloud,
  Columns2,
  Crosshair,
  Download,
  Expand,
  Eye,
  EyeOff,
  ImagePlus,
  Layers,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Ruler,
  Save,
  ScanLine,
  SlidersHorizontal,
  Sparkles,
  SplitSquareHorizontal,
  Target,
  Trash2,
  X,
} from "lucide-react";
import { getTodayIso } from "../hooks/useBiancoState";
import { auth } from "../lib/firebase";
import {
  deleteCloudProgressPhotoRecord,
  subscribeCloudProgressPhotos,
  upsertCloudProgressPhotoRecord,
} from "../lib/firestoreSync";
import { BodyMeasurement, StudentGoals, StudentProfile } from "../types";
import {
  AiBodyMeasurementsEstimate,
  CircumferenceKey,
  CircumferenceTraceLine,
  compressProgressPhoto,
  deleteWeeklyPhotoRecord,
  loadWeeklyPhotoRecords,
  PhotoAngle,
  saveWeeklyPhotoRecord,
  shrinkDataUrlForCloud,
  WeeklyPhotoRecord,
} from "../utils/weeklyPhotoStorage";
import {
  DEFAULT_EDGE_DETECTION_CONFIG,
  EDGE_DETECTION_PRESETS,
  EdgeDetectionConfig,
  loadEdgeDetectionConfig,
  saveEdgeDetectionConfig,
} from "../utils/bodyEdgeDetection";
import {
  AnnotatedProgressPhoto,
  buildAutoSeedTracesForAngle,
  buildFallbackTracesForAngle,
  computeIdealBodyTarget,
  downloadAnnotatedPhotoPng,
  getCircumferenceColor,
  IdealBodyOverlayConfig,
} from "./AnnotatedProgressPhoto";
import { DateComparisonSplitView } from "./DateComparisonSplitView";

interface WeeklyPhotosCardProps {
  profile: StudentProfile;
  goals?: StudentGoals;
  measurements: BodyMeasurement[];
  currentWeightKg: number;
  onAddMeasurement: (entry: Omit<BodyMeasurement, "id">) => void;
  onToast: (message: string, tone?: "success" | "info" | "warning") => void;
}

const PHOTO_ANGLES: {
  key: PhotoAngle;
  label: string;
  poseHint: string;
}[] = [
  {
    key: "front",
    label: "Frente",
    poseHint: "Corpo inteiro de frente, braços soltos e boa luz frontal.",
  },
  {
    key: "side",
    label: "Lado",
    poseHint: "Perfil lateral alinhado para medir projeção da barriga e postura.",
  },
  {
    key: "back",
    label: "Costas",
    poseHint: "De costas com ombros neutros para avaliar dorsal, cintura e pernas.",
  },
];

interface CircumferenceField {
  key: CircumferenceKey;
  label: string;
  shortLabel: string;
  preferLower?: boolean;
}

const CIRCUMFERENCE_FIELDS: CircumferenceField[] = [
  { key: "abdomenCm", label: "Barriga (Abdômen)", shortLabel: "Barriga", preferLower: true },
  { key: "waistCm", label: "Cintura", shortLabel: "Cintura", preferLower: true },
  { key: "chestCm", label: "Peito / Tórax", shortLabel: "Peito" },
  { key: "hipCm", label: "Quadril / Glúteos", shortLabel: "Quadril" },
  { key: "thighRightCm", label: "Perna / Coxa Dir.", shortLabel: "Coxa D" },
  { key: "thighLeftCm", label: "Perna / Coxa Esq.", shortLabel: "Coxa E" },
  { key: "calfCm", label: "Panturrilha", shortLabel: "Panturrilha" },
  { key: "armRightCm", label: "Braço Direito", shortLabel: "Braço D" },
  { key: "armLeftCm", label: "Braço Esquerdo", shortLabel: "Braço E" },
  { key: "neckCm", label: "Pescoço", shortLabel: "Pescoço" },
];

const CIRCUMFERENCE_LIMITS: Record<
  CircumferenceKey,
  { min: number; max: number }
> = {
  neckCm: { min: 15, max: 80 },
  chestCm: { min: 45, max: 220 },
  waistCm: { min: 30, max: 250 },
  abdomenCm: { min: 30, max: 250 },
  hipCm: { min: 45, max: 250 },
  armRightCm: { min: 10, max: 100 },
  armLeftCm: { min: 10, max: 100 },
  thighRightCm: { min: 20, max: 150 },
  thighLeftCm: { min: 20, max: 150 },
  calfCm: { min: 15, max: 90 },
};

const TRACE_LEGEND = [
  { label: "Barriga / Cintura", color: "#FF6B00" },
  { label: "Peito / Pescoço", color: "#38BDF8" },
  { label: "Quadril / Pernas", color: "#10B981" },
  { label: "Braços", color: "#F59E0B" },
];

function formatDateBr(isoDate?: string): string {
  if (!isoDate) return "—";
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function formatShortDateBr(isoDate?: string): string {
  if (!isoDate) return "—";
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}`;
}

function countPhotos(record?: WeeklyPhotoRecord | null): number {
  if (!record) return 0;
  let count = 0;
  if (record.photos.front) count += 1;
  if (record.photos.side) count += 1;
  if (record.photos.back) count += 1;
  return count;
}

function countOverlays(est?: AiBodyMeasurementsEstimate): number {
  if (!est?.overlays) return 0;
  return (
    (est.overlays.front?.length || 0) +
    (est.overlays.side?.length || 0) +
    (est.overlays.back?.length || 0)
  );
}

function createWeekRecord(
  weekNumber: number,
  currentWeightKg: number
): WeeklyPhotoRecord {
  return {
    id: `week_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    weekLabel: `Semana ${weekNumber}`,
    date: getTodayIso(),
    weightKg: Number.isFinite(currentWeightKg)
      ? Number(currentWeightKg.toFixed(1))
      : undefined,
    note: "",
    photos: {},
    photoDates: {},
    updatedAt: new Date().toISOString(),
  };
}

function sortRecordsByDateDesc(list: WeeklyPhotoRecord[]): WeeklyPhotoRecord[] {
  return [...list].sort(
    (a, b) =>
      b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt)
  );
}

export const WeeklyPhotosCard: React.FC<WeeklyPhotosCardProps> = ({
  profile,
  goals,
  measurements,
  currentWeightKg,
  onAddMeasurement,
  onToast,
}) => {
  const [records, setRecords] = useState<WeeklyPhotoRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);
  const [uploadingAngle, setUploadingAngle] = useState<PhotoAngle | null>(null);
  const [dragOverAngle, setDragOverAngle] = useState<PhotoAngle | null>(null);
  const [justSavedDate, setJustSavedDate] = useState(false);

  // Cross-device cloud sync state (phone <-> computer)
  const [authUid, setAuthUid] = useState<string | null>(
    () => auth.currentUser?.uid ?? null
  );
  const [cloudSyncState, setCloudSyncState] = useState<
    "idle" | "syncing" | "synced" | "local"
  >("idle");

  // AI Body Circumference Analysis, Permanent Photo Traces (all weeks) & Green Ideal Weight/Posture Shadow state
  const [isAnalyzingAi, setIsAnalyzingAi] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [showTraces, setShowTraces] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(
        "bianco_show_horizontal_traces_all_weeks"
      );
      return saved === null ? true : saved === "true";
    } catch {
      return true;
    }
  });
  const [showIdealShadow, setShowIdealShadow] = useState(true);
  const [highlightedKey, setHighlightedKey] = useState<CircumferenceKey | null>(
    null
  );
  const [isDownloadingPng, setIsDownloadingPng] = useState(false);

  const toggleShowTracesAllWeeks = () => {
    setShowTraces((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(
          "bianco_show_horizontal_traces_all_weeks",
          String(next)
        );
      } catch {
        // Ignore storage write errors
      }
      return next;
    });
  };

  const enableShowTracesAllWeeks = () => {
    setShowTraces(true);
    try {
      window.localStorage.setItem(
        "bianco_show_horizontal_traces_all_weeks",
        "true"
      );
    } catch {
      // Ignore storage write errors
    }
  };

  // Adjustable MediaPipe segmentation threshold & edge refinement state (persisted in localStorage)
  const [edgeConfig, setEdgeConfig] = useState<EdgeDetectionConfig>(() =>
    loadEdgeDetectionConfig()
  );
  const [showEdgeControls, setShowEdgeControls] = useState(false);
  const [isCalibratingHandles, setIsCalibratingHandles] = useState(false);
  const [angleEdgeMeta, setAngleEdgeMeta] = useState<
    Partial<
      Record<
        PhotoAngle,
        {
          confidencePct: number;
          snappedCount: number;
          totalTraces: number;
          engine?: "mediapipe" | "sobel-fallback";
        }
      >
    >
  >({});

  const updateEdgeConfig = (patch: Partial<EdgeDetectionConfig>) => {
    setEdgeConfig((prev) => {
      const next = { ...prev, ...patch };
      saveEdgeDetectionConfig(next);
      return next;
    });
  };

  const handleResetEdgeConfig = () => {
    const reset = { ...DEFAULT_EDGE_DETECTION_CONFIG };
    setEdgeConfig(reset);
    saveEdgeDetectionConfig(reset);
  };

  const activePresetId = useMemo(() => {
    const match = EDGE_DETECTION_PRESETS.find(
      (p) =>
        p.config.sensitivity === edgeConfig.sensitivity &&
        p.config.smoothing === edgeConfig.smoothing &&
        p.config.marginBias === edgeConfig.marginBias
    );
    return match?.id ?? null;
  }, [edgeConfig.sensitivity, edgeConfig.smoothing, edgeConfig.marginBias]);

  const edgeAlignmentSummary = useMemo(() => {
    const entries = Object.values(angleEdgeMeta).filter(
      (m): m is { confidencePct: number; snappedCount: number; totalTraces: number } =>
        Boolean(m && m.totalTraces > 0)
    );
    if (entries.length === 0) return null;
    const avgConfidence = Math.round(
      entries.reduce((acc, m) => acc + m.confidencePct, 0) / entries.length
    );
    const snapped = entries.reduce((acc, m) => acc + m.snappedCount, 0);
    const total = entries.reduce((acc, m) => acc + m.totalTraces, 0);
    return { avgConfidence, snapped, total };
  }, [angleEdgeMeta]);

  // Inline editing state for the 10 body circumferences
  const [isEditingAiMeasures, setIsEditingAiMeasures] = useState(false);
  const [aiMeasureDraft, setAiMeasureDraft] = useState<
    Record<CircumferenceKey, string>
  >({
    neckCm: "",
    chestCm: "",
    waistCm: "",
    abdomenCm: "",
    hipCm: "",
    armRightCm: "",
    armLeftCm: "",
    thighRightCm: "",
    thighLeftCm: "",
    calfCm: "",
  });
  const [aiMeasureError, setAiMeasureError] = useState<string | null>(null);

  // Lightbox modal state
  const [lightboxAngle, setLightboxAngle] = useState<PhotoAngle | null>(null);

  // View modes: single week, all weeks gallery, or date comparison ("Comparativo de Datas")
  const [showAllWeeksMode, setShowAllWeeksMode] = useState(false);
  const [compareMode, setCompareMode] = useState(false);
  const [compareLayout, setCompareLayout] = useState<"split" | "side-by-side">(
    "split"
  );
  const [compareAngle, setCompareAngle] = useState<PhotoAngle>("front");
  const [compareBeforeId, setCompareBeforeId] = useState<string>("");
  const [compareAfterId, setCompareAfterId] = useState<string>("");

  const fileInputRefs = useRef<Record<PhotoAngle, HTMLInputElement | null>>({
    front: null,
    side: null,
    back: null,
  });
  const localRecordsRef = useRef<WeeklyPhotoRecord[]>([]);
  const migratedUidsRef = useRef<Set<string>>(new Set());
  const metaSyncTimerRef = useRef<number | null>(null);

  // Track signed-in user for cross-device Firestore photo sync
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setAuthUid(user?.uid ?? null);
    });
    return () => unsub();
  }, []);

  // Load initial local IndexedDB cache immediately
  useEffect(() => {
    let active = true;
    void loadWeeklyPhotoRecords().then((loaded) => {
      if (!active) return;
      localRecordsRef.current = loaded;
      if (loaded.length === 0) {
        const initial = createWeekRecord(1, currentWeightKg);
        setRecords([initial]);
        setSelectedId(initial.id);
      } else {
        setRecords(loaded);
        setSelectedId((prev) => prev || loaded[0].id);
      }
      setIsLoaded(true);
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Real-time Firestore cloud subscription + automatic migration of older local-only phone photos
  useEffect(() => {
    if (!authUid) {
      setCloudSyncState("local");
      return;
    }

    setCloudSyncState("syncing");
    const unsub = subscribeCloudProgressPhotos(
      authUid,
      async (cloudRecords) => {
        // Cache every cloud record into IndexedDB so it's fast offline too
        for (const rec of cloudRecords) {
          void saveWeeklyPhotoRecord(rec).catch(() => {});
        }

        // One-time migration: push any local-only records (that already have photos or AI data) to cloud
        if (!migratedUidsRef.current.has(authUid)) {
          migratedUidsRef.current.add(authUid);
          const localList =
            localRecordsRef.current.length > 0
              ? localRecordsRef.current
              : await loadWeeklyPhotoRecords();
          const cloudIds = new Set(cloudRecords.map((c) => c.id));
          const toMigrate = localList.filter(
            (loc) =>
              !cloudIds.has(loc.id) &&
              (countPhotos(loc) > 0 || Boolean(loc.aiMeasurements))
          );

          if (toMigrate.length > 0) {
            for (const loc of toMigrate) {
              try {
                const prepared: WeeklyPhotoRecord = {
                  ...loc,
                  photos: {
                    ...(loc.photos.front
                      ? { front: await shrinkDataUrlForCloud(loc.photos.front) }
                      : {}),
                    ...(loc.photos.side
                      ? { side: await shrinkDataUrlForCloud(loc.photos.side) }
                      : {}),
                    ...(loc.photos.back
                      ? { back: await shrinkDataUrlForCloud(loc.photos.back) }
                      : {}),
                  },
                };
                await upsertCloudProgressPhotoRecord(authUid, prepared);
              } catch {
                // Non-fatal: keep local copy
              }
            }
          }
        }

        if (cloudRecords.length > 0) {
          setRecords(cloudRecords);
          setSelectedId((prev) =>
            prev && cloudRecords.some((r) => r.id === prev)
              ? prev
              : cloudRecords[0].id
          );
        } else {
          // No cloud records yet — preserve an active empty draft card so the user can upload immediately
          setRecords((prev) => {
            if (prev.length > 0) return prev;
            const initial = createWeekRecord(1, currentWeightKg);
            setSelectedId(initial.id);
            return [initial];
          });
        }
        setIsLoaded(true);
        setCloudSyncState("synced");
      },
      () => {
        setCloudSyncState("local");
      }
    );

    return () => {
      unsub();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authUid]);

  // Reset inline measurement edit state and edge readout when switching weeks
  useEffect(() => {
    setIsEditingAiMeasures(false);
    setAiMeasureError(null);
    setAngleEdgeMeta({});
  }, [selectedId]);

  // Cleanup debounce timer on unmount
  useEffect(() => {
    return () => {
      if (metaSyncTimerRef.current) {
        window.clearTimeout(metaSyncTimerRef.current);
      }
    };
  }, []);

  const activeRecord = useMemo(() => {
    if (records.length === 0) return null;
    return records.find((r) => r.id === selectedId) || records[0];
  }, [records, selectedId]);

  const isAngleUsingFallback = (
    record: WeeklyPhotoRecord | null | undefined,
    angle: PhotoAngle
  ): boolean => {
    if (!record?.photos?.[angle]) return false;
    const saved = record.aiMeasurements?.overlays?.[angle];
    return !saved || saved.length === 0;
  };

  const getTracesForAngle = (
    record: WeeklyPhotoRecord | null | undefined,
    angle: PhotoAngle
  ): CircumferenceTraceLine[] => {
    if (!record?.photos?.[angle]) return [];
    const saved = record.aiMeasurements?.overlays?.[angle];
    if (saved && saved.length > 0) return saved;
    if (record.aiMeasurements && record.aiMeasurements.bodyDetected !== false) {
      return buildFallbackTracesForAngle(angle, record.aiMeasurements);
    }
    const exactDateManual = measurements.find((m) => m.date === record.date);
    return buildAutoSeedTracesForAngle(
      angle,
      record.weightKg ?? currentWeightKg,
      profile.heightCm,
      profile.sex,
      exactDateManual
    );
  };

  const buildIdealConfig = (
    angle: PhotoAngle,
    recordWeightKg?: number
  ): IdealBodyOverlayConfig => ({
    angle,
    currentWeightKg: recordWeightKg ?? activeRecord?.weightKg ?? currentWeightKg,
    targetWeightKg: profile.targetWeightKg,
    heightCm: profile.heightCm,
    sex: profile.sex,
    primaryGoal: goals?.primary || "Perder peso e definir o corpo",
    showIdealShadow,
  });

  const activePhotoCount = countPhotos(activeRecord);
  const activeOverlayCount = activeRecord
    ? getTracesForAngle(activeRecord, "front").length +
      getTracesForAngle(activeRecord, "side").length +
      getTracesForAngle(activeRecord, "back").length
    : 0;

  const idealProfile = useMemo(
    () =>
      computeIdealBodyTarget({
        currentWeightKg: activeRecord?.weightKg ?? currentWeightKg,
        targetWeightKg: profile.targetWeightKg,
        heightCm: profile.heightCm,
        sex: profile.sex,
        primaryGoal: goals?.primary || "Perder peso e definir o corpo",
        aiMeasurements: activeRecord?.aiMeasurements,
      }),
    [
      activeRecord?.weightKg,
      activeRecord?.aiMeasurements,
      currentWeightKg,
      profile.targetWeightKg,
      profile.heightCm,
      profile.sex,
      goals?.primary,
    ]
  );

  // Find the best previous baseline measurement (earlier photo record with AI measurements or earlier body measurement)
  const previousBaseline = useMemo(() => {
    if (!activeRecord) return null;

    const earlierPhotoRecord = records
      .filter(
        (r) =>
          r.id !== activeRecord.id &&
          r.aiMeasurements &&
          r.date <= activeRecord.date
      )
      .sort((a, b) => b.date.localeCompare(a.date))[0];

    if (earlierPhotoRecord?.aiMeasurements) {
      return {
        sourceLabel: `${earlierPhotoRecord.weekLabel} (${formatDateBr(
          earlierPhotoRecord.date
        )})`,
        date: earlierPhotoRecord.date,
        weightKg: earlierPhotoRecord.weightKg,
        neckCm: earlierPhotoRecord.aiMeasurements.neckCm,
        chestCm: earlierPhotoRecord.aiMeasurements.chestCm,
        waistCm: earlierPhotoRecord.aiMeasurements.waistCm,
        abdomenCm: earlierPhotoRecord.aiMeasurements.abdomenCm,
        hipCm: earlierPhotoRecord.aiMeasurements.hipCm,
        armRightCm: earlierPhotoRecord.aiMeasurements.armRightCm,
        armLeftCm: earlierPhotoRecord.aiMeasurements.armLeftCm,
        thighRightCm: earlierPhotoRecord.aiMeasurements.thighRightCm,
        thighLeftCm: earlierPhotoRecord.aiMeasurements.thighLeftCm,
        calfCm: earlierPhotoRecord.aiMeasurements.calfCm,
      };
    }

    const earlierManual = [...measurements]
      .filter((m) => m.date < activeRecord.date)
      .sort((a, b) => b.date.localeCompare(a.date))[0];

    if (earlierManual) {
      return {
        sourceLabel: `Avaliação de ${formatDateBr(earlierManual.date)}`,
        date: earlierManual.date,
        weightKg: earlierManual.weightKg,
        neckCm: earlierManual.neckCm,
        chestCm: earlierManual.chestCm,
        waistCm: earlierManual.waistCm,
        abdomenCm: earlierManual.abdomenCm,
        hipCm: earlierManual.hipCm,
        armRightCm: earlierManual.armRightCm ?? earlierManual.armCm,
        armLeftCm: earlierManual.armLeftCm,
        thighRightCm: earlierManual.thighRightCm ?? earlierManual.thighCm,
        thighLeftCm: earlierManual.thighLeftCm,
        calfCm: earlierManual.calfCm,
      };
    }

    return null;
  }, [activeRecord, records, measurements]);

  // Keep compare dropdown IDs synchronized when records change
  useEffect(() => {
    if (records.length === 0) return;
    const oldest = records[records.length - 1];
    const newest = records[0];
    setCompareBeforeId((prev) =>
      records.some((r) => r.id === prev) ? prev : oldest.id
    );
    setCompareAfterId((prev) =>
      records.some((r) => r.id === prev) ? prev : newest.id
    );
  }, [records]);

  // Close lightbox on Escape key
  useEffect(() => {
    if (!lightboxAngle) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLightboxAngle(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightboxAngle]);

  const syncRecordToCloud = async (record: WeeklyPhotoRecord) => {
    if (!authUid) return;
    setCloudSyncState("syncing");
    try {
      await upsertCloudProgressPhotoRecord(authUid, record);
      setCloudSyncState("synced");
    } catch {
      setCloudSyncState("local");
    }
  };

  const persistUpdatedRecord = async (
    updated: WeeklyPhotoRecord,
    options?: { debounceCloud?: boolean }
  ) => {
    setRecords((prev) => {
      const exists = prev.some((r) => r.id === updated.id);
      const next = exists
        ? prev.map((r) => (r.id === updated.id ? updated : r))
        : [updated, ...prev];
      const sorted = sortRecordsByDateDesc(next);
      localRecordsRef.current = sorted;
      return sorted;
    });

    try {
      await saveWeeklyPhotoRecord(updated);
    } catch {
      onToast(
        "Não foi possível salvar no cache local do navegador.",
        "warning"
      );
    }

    if (authUid) {
      if (options?.debounceCloud) {
        if (metaSyncTimerRef.current) {
          window.clearTimeout(metaSyncTimerRef.current);
        }
        metaSyncTimerRef.current = window.setTimeout(() => {
          void syncRecordToCloud(updated);
        }, 550);
      } else {
        if (metaSyncTimerRef.current) {
          window.clearTimeout(metaSyncTimerRef.current);
          metaSyncTimerRef.current = null;
        }
        await syncRecordToCloud(updated);
      }
    }
  };

  const handleUploadFile = async (angle: PhotoAngle, file?: File | null) => {
    if (!file || !activeRecord) return;
    setUploadingAngle(angle);
    setAiError(null);
    try {
      const compressedDataUrl = await compressProgressPhoto(file);
      const stampDate = activeRecord.date || getTodayIso();

      // Clear stale overlay traces only for the replaced angle so old lines don't sit on a new photo
      const nextAi = activeRecord.aiMeasurements?.overlays
        ? {
            ...activeRecord.aiMeasurements,
            overlays: {
              ...activeRecord.aiMeasurements.overlays,
              [angle]: undefined,
            },
          }
        : activeRecord.aiMeasurements;

      const updated: WeeklyPhotoRecord = {
        ...activeRecord,
        date: stampDate,
        photos: {
          ...activeRecord.photos,
          [angle]: compressedDataUrl,
        },
        photoDates: {
          ...(activeRecord.photoDates || {}),
          [angle]: stampDate,
        },
        aiMeasurements: nextAi,
        updatedAt: new Date().toISOString(),
      };
      await persistUpdatedRecord(updated);

      const angleMeta = PHOTO_ANGLES.find((a) => a.key === angle);
      const totalNow = countPhotos(updated);
      const syncHint = authUid ? " e sincronizada na nuvem (Celular e PC)" : "";
      onToast(
        totalNow === 3
          ? `Foto (${angleMeta?.label}) salva em ${formatDateBr(
              stampDate
            )}${syncHint}! Clique em "Medir e Traçar com IA" para ver as circunferências na foto.`
          : `Foto (${angleMeta?.label}) salva em ${formatDateBr(
              stampDate
            )}${syncHint}!`,
        "success"
      );
    } catch (err) {
      onToast(
        err instanceof Error
          ? err.message
          : "Não foi possível carregar esta foto.",
        "warning"
      );
    } finally {
      setUploadingAngle(null);
      const inputEl = fileInputRefs.current[angle];
      if (inputEl) inputEl.value = "";
    }
  };

  const handleRemoveAnglePhoto = async (angle: PhotoAngle) => {
    if (!activeRecord) return;
    const nextPhotos = { ...activeRecord.photos };
    delete nextPhotos[angle];
    const nextDates = { ...(activeRecord.photoDates || {}) };
    delete nextDates[angle];
    const nextAi = activeRecord.aiMeasurements?.overlays
      ? {
          ...activeRecord.aiMeasurements,
          overlays: {
            ...activeRecord.aiMeasurements.overlays,
            [angle]: undefined,
          },
        }
      : activeRecord.aiMeasurements;

    const updated: WeeklyPhotoRecord = {
      ...activeRecord,
      photos: nextPhotos,
      photoDates: nextDates,
      aiMeasurements: nextAi,
      updatedAt: new Date().toISOString(),
    };
    await persistUpdatedRecord(updated);
    if (lightboxAngle === angle) setLightboxAngle(null);
    const angleMeta = PHOTO_ANGLES.find((a) => a.key === angle);
    onToast(`Foto (${angleMeta?.label}) removida.`, "info");
  };

  const handleCreateNewWeek = async () => {
    const nextNum = records.length + 1;
    const fresh = createWeekRecord(nextNum, currentWeightKg);
    setSelectedId(fresh.id);
    setCompareMode(false);
    setShowAllWeeksMode(false);
    setHighlightedKey(null);
    setAiError(null);
    await persistUpdatedRecord(fresh);
    onToast(
      `Cartão "${fresh.weekLabel}" (${formatDateBr(
        fresh.date
      )}) criado! Adicione Frente, Lado e Costas.`,
      "success"
    );
  };

  const handleDeleteCurrentWeek = async () => {
    if (!activeRecord) return;
    const targetId = activeRecord.id;
    const label = activeRecord.weekLabel;
    const remaining = records.filter((r) => r.id !== targetId);

    try {
      await deleteWeeklyPhotoRecord(targetId);
    } catch {
      // Continue updating UI state cleanly
    }

    if (authUid) {
      try {
        await deleteCloudProgressPhotoRecord(authUid, targetId);
      } catch {
        // Record might not have existed in cloud yet
      }
    }

    if (remaining.length === 0) {
      const resetRecord = createWeekRecord(1, currentWeightKg);
      setRecords([resetRecord]);
      setSelectedId(resetRecord.id);
    } else {
      setRecords(remaining);
      setSelectedId(remaining[0].id);
    }
    setHighlightedKey(null);
    setAiError(null);
    onToast(`Registro "${label}" removido.`, "info");
  };

  const handleUpdateMeta = (
    patch: Partial<
      Pick<WeeklyPhotoRecord, "weekLabel" | "date" | "weightKg" | "note">
    >
  ) => {
    if (!activeRecord) return;
    const updatedPhotoDates =
      patch.date && activeRecord.photos
        ? {
            ...(activeRecord.photos.front ? { front: patch.date } : {}),
            ...(activeRecord.photos.side ? { side: patch.date } : {}),
            ...(activeRecord.photos.back ? { back: patch.date } : {}),
          }
        : activeRecord.photoDates;

    const updated: WeeklyPhotoRecord = {
      ...activeRecord,
      ...patch,
      photoDates: updatedPhotoDates,
      updatedAt: new Date().toISOString(),
    };
    void persistUpdatedRecord(updated, { debounceCloud: true });
  };

  const handleConfirmSaveDateAndMeta = async () => {
    if (!activeRecord) return;
    const stamp = activeRecord.date || getTodayIso();
    const updated: WeeklyPhotoRecord = {
      ...activeRecord,
      date: stamp,
      photoDates: {
        ...(activeRecord.photos.front ? { front: stamp } : {}),
        ...(activeRecord.photos.side ? { side: stamp } : {}),
        ...(activeRecord.photos.back ? { back: stamp } : {}),
      },
      updatedAt: new Date().toISOString(),
    };
    await persistUpdatedRecord(updated);
    setJustSavedDate(true);
    onToast(
      `Data (${formatDateBr(stamp)}) e dados de "${updated.weekLabel}" salvos${
        authUid ? " na nuvem (Celular e PC)" : ""
      }!`,
      "success"
    );
    window.setTimeout(() => setJustSavedDate(false), 2200);
  };

  const handleMeasureWithAi = async () => {
    if (!activeRecord || isAnalyzingAi) return;
    if (activePhotoCount === 0) {
      onToast(
        "Adicione pelo menos 1 foto (ideal: Frente, Lado e Costas) para a IA medir e traçar suas circunferências.",
        "warning"
      );
      return;
    }

    setIsAnalyzingAi(true);
    setAiError(null);
    setHighlightedKey(null);

    try {
      const response = await fetch("/api/ai/body-measurements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          photos: activeRecord.photos,
          photoDate: activeRecord.date,
          profile: {
            name: profile.name,
            sex: profile.sex,
            age: profile.age,
            heightCm: profile.heightCm,
            weightKg: activeRecord.weightKg ?? currentWeightKg,
          },
          previousMeasurements: previousBaseline,
        }),
      });

      const data = (await response.json()) as Partial<AiBodyMeasurementsEstimate> & {
        error?: string;
      };

      if (!response.ok || data.error) {
        throw new Error(
          data.error ||
            "Não foi possível calcular as medidas pelas fotos agora. Tente novamente."
        );
      }

      const estimate: AiBodyMeasurementsEstimate = {
        analyzedAt: new Date().toISOString(),
        anglesAnalyzed: Array.isArray(data.anglesAnalyzed)
          ? data.anglesAnalyzed
          : (Object.keys(activeRecord.photos) as PhotoAngle[]),
        bodyDetected:
          typeof data.bodyDetected === "boolean" ? data.bodyDetected : true,
        neckCm: Number(data.neckCm) || 37,
        chestCm: Number(data.chestCm) || 98,
        waistCm: Number(data.waistCm) || 82,
        abdomenCm: Number(data.abdomenCm) || 86,
        hipCm: Number(data.hipCm) || 98,
        armRightCm: Number(data.armRightCm) || 34,
        armLeftCm: Number(data.armLeftCm) || 33.8,
        thighRightCm: Number(data.thighRightCm) || 56,
        thighLeftCm: Number(data.thighLeftCm) || 55.8,
        calfCm: Number(data.calfCm) || 37,
        estimatedBodyFatPct:
          typeof data.estimatedBodyFatPct === "number"
            ? data.estimatedBodyFatPct
            : undefined,
        leanMassKg:
          typeof data.leanMassKg === "number" ? data.leanMassKg : undefined,
        fatMassKg:
          typeof data.fatMassKg === "number" ? data.fatMassKg : undefined,
        waistToHipRatio:
          typeof data.waistToHipRatio === "number"
            ? data.waistToHipRatio
            : undefined,
        waistToHeightRatio:
          typeof data.waistToHeightRatio === "number"
            ? data.waistToHeightRatio
            : undefined,
        waistToHeightStatus: data.waistToHeightStatus,
        armSymmetryDiffCm:
          typeof data.armSymmetryDiffCm === "number"
            ? data.armSymmetryDiffCm
            : undefined,
        thighSymmetryDiffCm:
          typeof data.thighSymmetryDiffCm === "number"
            ? data.thighSymmetryDiffCm
            : undefined,
        confidence: data.confidence || "media",
        visualSummary:
          data.visualSummary ||
          "Análise corporal estimada com base nas suas fotos e proporções.",
        postureAnalysis: data.postureAnalysis,
        strengths: Array.isArray(data.strengths) ? data.strengths : undefined,
        priorityFocus: Array.isArray(data.priorityFocus)
          ? data.priorityFocus
          : undefined,
        evolutionNote: data.evolutionNote,
        photoTip: data.photoTip,
        overlays: data.overlays,
      };

      const updated: WeeklyPhotoRecord = {
        ...activeRecord,
        aiMeasurements: estimate,
        updatedAt: new Date().toISOString(),
      };
      await persistUpdatedRecord(updated);
      setShowTraces(true);

      const traceTotal = countOverlays(estimate);
      onToast(
        estimate.bodyDetected === false
          ? "Análise concluída, mas não identificamos um corpo inteiro visível para desenhar os traços."
          : traceTotal > 0
          ? `IA traçou ${traceTotal} linhas de circunferência na foto e completou sua análise de ${formatDateBr(
              activeRecord.date
            )}!`
          : `IA estimou todas as 10 circunferências e composição corporal para ${formatDateBr(
              activeRecord.date
            )}!`,
        estimate.bodyDetected === false ? "info" : "success"
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Erro ao analisar as fotos com a IA.";
      setAiError(msg);
      onToast(msg, "warning");
    } finally {
      setIsAnalyzingAi(false);
    }
  };

  const handleSaveAiMeasurementsToEvolution = async () => {
    if (!activeRecord?.aiMeasurements) return;
    const est = activeRecord.aiMeasurements;
    const targetWeight = activeRecord.weightKg ?? currentWeightKg;

    onAddMeasurement({
      date: activeRecord.date || getTodayIso(),
      weightKg: Number(targetWeight.toFixed(1)),
      neckCm: est.neckCm,
      chestCm: est.chestCm,
      waistCm: est.waistCm,
      abdomenCm: est.abdomenCm,
      hipCm: est.hipCm,
      armRightCm: est.armRightCm,
      armLeftCm: est.armLeftCm,
      armCm: est.armRightCm,
      thighRightCm: est.thighRightCm,
      thighLeftCm: est.thighLeftCm,
      thighCm: est.thighRightCm,
      calfCm: est.calfCm,
    });

    const updated: WeeklyPhotoRecord = {
      ...activeRecord,
      aiMeasurements: {
        ...est,
        savedToEvolutionDate: activeRecord.date,
      },
      updatedAt: new Date().toISOString(),
    };
    await persistUpdatedRecord(updated);
    onToast(
      `Todas as 10 medidas de ${formatDateBr(
        activeRecord.date
      )} foram salvas no Histórico de Evolução!`,
      "success"
    );
  };

  const handleStartEditAiMeasures = () => {
    if (!activeRecord?.aiMeasurements) return;
    const current = activeRecord.aiMeasurements;
    setAiMeasureDraft({
      neckCm: String(current.neckCm),
      chestCm: String(current.chestCm),
      waistCm: String(current.waistCm),
      abdomenCm: String(current.abdomenCm),
      hipCm: String(current.hipCm),
      armRightCm: String(current.armRightCm),
      armLeftCm: String(current.armLeftCm),
      thighRightCm: String(current.thighRightCm),
      thighLeftCm: String(current.thighLeftCm),
      calfCm: String(current.calfCm),
    });
    setAiMeasureError(null);
    setIsEditingAiMeasures(true);
  };

  const handleCancelEditAiMeasures = () => {
    setIsEditingAiMeasures(false);
    setAiMeasureError(null);
  };

  const handleSaveEditedAiMeasures = async () => {
    if (!activeRecord?.aiMeasurements) return;
    const current = activeRecord.aiMeasurements;
    const parsed = {} as Record<CircumferenceKey, number>;

    for (const field of CIRCUMFERENCE_FIELDS) {
      const raw = aiMeasureDraft[field.key].replace(",", ".").trim();
      const val = parseFloat(raw);
      const { min, max } = CIRCUMFERENCE_LIMITS[field.key];
      if (!Number.isFinite(val) || val < min || val > max) {
        setAiMeasureError(
          `Valor inválido para ${field.label}: informe entre ${min} e ${max} cm.`
        );
        return;
      }
      parsed[field.key] = Number(val.toFixed(1));
    }

    const waistToHipRatio =
      parsed.hipCm > 0
        ? Number((parsed.waistCm / parsed.hipCm).toFixed(2))
        : current.waistToHipRatio;
    const waistToHeightRatio =
      profile.heightCm > 0
        ? Number((parsed.waistCm / profile.heightCm).toFixed(2))
        : current.waistToHeightRatio;
    const waistToHeightStatus:
      | "Excelente"
      | "Saudável"
      | "Atenção"
      | undefined =
      typeof waistToHeightRatio === "number"
        ? waistToHeightRatio < 0.48
          ? "Excelente"
          : waistToHeightRatio <= 0.53
          ? "Saudável"
          : "Atenção"
        : current.waistToHeightStatus;

    const armSymmetryDiffCm = Number(
      Math.abs(parsed.armRightCm - parsed.armLeftCm).toFixed(1)
    );
    const thighSymmetryDiffCm = Number(
      Math.abs(parsed.thighRightCm - parsed.thighLeftCm).toFixed(1)
    );

    const syncTraceList = (traces?: CircumferenceTraceLine[]) =>
      traces?.map((trace) => ({
        ...trace,
        cm: parsed[trace.key] ?? trace.cm,
      }));

    const updatedOverlays = current.overlays
      ? {
          ...(current.overlays.front
            ? { front: syncTraceList(current.overlays.front) }
            : {}),
          ...(current.overlays.side
            ? { side: syncTraceList(current.overlays.side) }
            : {}),
          ...(current.overlays.back
            ? { back: syncTraceList(current.overlays.back) }
            : {}),
        }
      : undefined;

    const updatedEstimate: AiBodyMeasurementsEstimate = {
      ...current,
      ...parsed,
      waistToHipRatio,
      waistToHeightRatio,
      waistToHeightStatus,
      armSymmetryDiffCm,
      thighSymmetryDiffCm,
      overlays: updatedOverlays,
      savedToEvolutionDate: undefined,
    };

    const updatedRecord: WeeklyPhotoRecord = {
      ...activeRecord,
      aiMeasurements: updatedEstimate,
      updatedAt: new Date().toISOString(),
    };

    await persistUpdatedRecord(updatedRecord);
    setIsEditingAiMeasures(false);
    setAiMeasureError(null);
    onToast(
      `Medidas de ${formatDateBr(
        activeRecord.date
      )} atualizadas nos traços das fotos! Clique em "Salvar medidas na Evolução" se desejar enviar para os gráficos.`,
      "success"
    );
  };

  const handleUpdateAngleTraces = (
    angle: PhotoAngle,
    updatedTraces: CircumferenceTraceLine[]
  ) => {
    if (!activeRecord) return;

    const findTraceVal = (key: CircumferenceKey, fallback: number): number => {
      const manualMatch = updatedTraces.find((t) => t.key === key && t.manual);
      if (manualMatch && manualMatch.cm > 0) return manualMatch.cm;
      const anyMatch = updatedTraces.find((t) => t.key === key && t.cm > 0);
      if (anyMatch) return anyMatch.cm;
      return fallback;
    };

    const seedEst: AiBodyMeasurementsEstimate = activeRecord.aiMeasurements ?? {
      bodyDetected: true,
      neckCm: findTraceVal("neckCm", 39),
      chestCm: findTraceVal("chestCm", 102),
      waistCm: findTraceVal("waistCm", 88),
      abdomenCm: findTraceVal("abdomenCm", 94),
      hipCm: findTraceVal("hipCm", 100),
      armRightCm: findTraceVal("armRightCm", 35),
      armLeftCm: findTraceVal("armLeftCm", 35),
      thighRightCm: findTraceVal("thighRightCm", 58),
      thighLeftCm: findTraceVal("thighLeftCm", 58),
      calfCm: findTraceVal("calfCm", 38),
      confidence: "media",
      anglesAnalyzed: [angle],
      visualSummary:
        "Medidas calibradas diretamente nos traços sobre a foto com base na sua altura.",
      analyzedAt: new Date().toISOString(),
    };
    const current = seedEst;

    // Collect recalculated cm values from the dragged traces
    const updatedByKey = new Map<CircumferenceKey, number>();
    const calfManualValues: number[] = [];
    const calfAllValues: number[] = [];

    for (const tr of updatedTraces) {
      if (tr.key === "calfCm") {
        calfAllValues.push(tr.cm);
        if (tr.manual) calfManualValues.push(tr.cm);
      } else if (tr.manual) {
        updatedByKey.set(tr.key, tr.cm);
      }
    }
    if (calfManualValues.length > 0) {
      const avg =
        calfManualValues.reduce((a, b) => a + b, 0) / calfManualValues.length;
      updatedByKey.set("calfCm", Number(avg.toFixed(1)));
    } else if (calfAllValues.length > 0 && !current.calfCm) {
      const avg =
        calfAllValues.reduce((a, b) => a + b, 0) / calfAllValues.length;
      updatedByKey.set("calfCm", Number(avg.toFixed(1)));
    }

    const nextMeasures: AiBodyMeasurementsEstimate = {
      ...current,
    };
    updatedByKey.forEach((val, key) => {
      nextMeasures[key] = val;
    });

    // Keep derived ratios & symmetries in sync in real time
    if (nextMeasures.hipCm > 0) {
      nextMeasures.waistToHipRatio = Number(
        (nextMeasures.waistCm / nextMeasures.hipCm).toFixed(2)
      );
    }
    if (profile.heightCm > 0) {
      const wth = Number((nextMeasures.waistCm / profile.heightCm).toFixed(2));
      nextMeasures.waistToHeightRatio = wth;
      nextMeasures.waistToHeightStatus =
        wth < 0.48 ? "Excelente" : wth <= 0.53 ? "Saudável" : "Atenção";
    }
    nextMeasures.armSymmetryDiffCm = Number(
      Math.abs(nextMeasures.armRightCm - nextMeasures.armLeftCm).toFixed(1)
    );
    nextMeasures.thighSymmetryDiffCm = Number(
      Math.abs(nextMeasures.thighRightCm - nextMeasures.thighLeftCm).toFixed(1)
    );

    const syncOtherAngle = (list?: CircumferenceTraceLine[]) =>
      list?.map((t) =>
        !t.manual && updatedByKey.has(t.key)
          ? { ...t, cm: updatedByKey.get(t.key)! }
          : t
      );

    const prevOverlays = current.overlays || {};
    nextMeasures.overlays = {
      front:
        angle === "front" ? updatedTraces : syncOtherAngle(prevOverlays.front),
      side:
        angle === "side" ? updatedTraces : syncOtherAngle(prevOverlays.side),
      back:
        angle === "back" ? updatedTraces : syncOtherAngle(prevOverlays.back),
    };
    nextMeasures.savedToEvolutionDate = undefined;

    const updatedRecord: WeeklyPhotoRecord = {
      ...activeRecord,
      aiMeasurements: nextMeasures,
      updatedAt: new Date().toISOString(),
    };
    void persistUpdatedRecord(updatedRecord, { debounceCloud: true });
  };

  const handleResetAngleCalibration = (angle: PhotoAngle) => {
    if (!activeRecord?.aiMeasurements) return;
    const current = activeRecord.aiMeasurements;
    const prevList = current.overlays?.[angle];
    const clearedList = prevList?.map((t) => {
      const copy = { ...t };
      delete copy.manual;
      return copy;
    });
    const updatedRecord: WeeklyPhotoRecord = {
      ...activeRecord,
      aiMeasurements: {
        ...current,
        overlays: {
          ...(current.overlays || {}),
          [angle]: clearedList && clearedList.length > 0 ? clearedList : undefined,
        },
      },
      updatedAt: new Date().toISOString(),
    };
    void persistUpdatedRecord(updatedRecord, { debounceCloud: true });
    onToast(
      "Alinhamento automático MediaPipe restaurado para este ângulo.",
      "info"
    );
  };

  const handleDownloadLightboxPng = async () => {
    if (!lightboxAngle || !activeRecord?.photos[lightboxAngle] || isDownloadingPng) {
      return;
    }
    setIsDownloadingPng(true);
    try {
      const angleLabel =
        PHOTO_ANGLES.find((a) => a.key === lightboxAngle)?.label || "Foto";
      const traces = showTraces
        ? getTracesForAngle(activeRecord, lightboxAngle)
        : [];
      await downloadAnnotatedPhotoPng({
        src: activeRecord.photos[lightboxAngle]!,
        traces,
        usingFallbackTraces: isAngleUsingFallback(activeRecord, lightboxAngle),
        idealConfig: buildIdealConfig(lightboxAngle, activeRecord.weightKg),
        aiMeasurements: activeRecord.aiMeasurements,
        edgeConfig: { ...edgeConfig, showEdgeMap: false },
        angleLabel,
        weekLabel: activeRecord.weekLabel,
        dateLabel: formatDateBr(
          activeRecord.photoDates?.[lightboxAngle] || activeRecord.date
        ),
        weightLabel: activeRecord.weightKg
          ? `${activeRecord.weightKg.toFixed(1)} kg`
          : undefined,
      });
      onToast(
        "Foto com contorno segmentado verde e traços de circunferência baixada em PNG!",
        "success"
      );
    } catch {
      onToast("Não foi possível exportar a imagem agora.", "warning");
    } finally {
      setIsDownloadingPng(false);
    }
  };

  const compareBefore = records.find((r) => r.id === compareBeforeId) || null;
  const compareAfter = records.find((r) => r.id === compareAfterId) || null;
  const compareWeightDelta =
    compareBefore?.weightKg && compareAfter?.weightKg
      ? Number((compareAfter.weightKg - compareBefore.weightKg).toFixed(1))
      : null;

  const highlightedFieldMeta = highlightedKey
    ? CIRCUMFERENCE_FIELDS.find((f) => f.key === highlightedKey)
    : null;

  const est = activeRecord?.aiMeasurements;

  return (
    <section
      aria-label="Fotos da evolução semanal: Frente, Lado e Costas com traços de circunferência e análise corporal por IA"
      className="rounded-2xl bg-white dark:bg-[#151518] border border-[#E2E8F0] dark:border-[#26262B] shadow-sm dark:shadow-none overflow-hidden"
    >
      {/* Card Header */}
      <div className="p-5 sm:p-6 border-b border-[#E2E8F0] dark:border-[#26262B] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#475569] dark:text-[#A1A1AA]">
            <span className="font-semibold text-[#FF6B00]">
              Evolução Visual + Traços IA
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {activePhotoCount}/3 fotos
            </span>
            {activeRecord?.date && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums font-semibold text-[#0F172A] dark:text-white">
                  Data: {formatDateBr(activeRecord.date)}
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {records.length} {records.length === 1 ? "semana" : "semanas"}
            </span>
            {authUid && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                  <Cloud className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {cloudSyncState === "syncing"
                      ? "Sincronizando..."
                      : "Nuvem (Celular e PC)"}
                  </span>
                </span>
              </>
            )}
          </div>

          <h2 className="mt-1 text-lg sm:text-xl font-extrabold text-[#0F172A] dark:text-white tracking-tight">
            Fotos da Evolução (Frente · Lado · Costas)
          </h2>
          <p className="mt-0.5 text-xs sm:text-sm text-[#475569] dark:text-[#A1A1AA]">
            Suas fotos sincronizam entre celular e computador. Use a IA para desenhar os traços de circunferência na imagem e gerar a análise corporal completa.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Global Toggle: Horizontal Measurement Reference Lines across ALL weeks */}
          <button
            type="button"
            aria-pressed={showTraces}
            onClick={toggleShowTracesAllWeeks}
            title="Alternar visibilidade das linhas de referência horizontais globalmente nas fotos de todas as semanas"
            className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-bold border flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showTraces
                ? "bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] border-[#0F172A] dark:border-white"
                : "bg-[#F8FAFC] dark:bg-[#0B0B0D] text-[#475569] dark:text-[#A1A1AA] border-[#E2E8F0] dark:border-[#26262B] hover:border-[#FF6B00]/60"
            }`}
          >
            {showTraces ? (
              <Eye className="w-3.5 h-3.5 text-[#FF6B00]" />
            ) : (
              <EyeOff className="w-3.5 h-3.5" />
            )}
            <span>
              Linhas de referência: {showTraces ? "ON" : "OFF"}
            </span>
          </button>

          {records.length >= 2 && (
            <button
              type="button"
              onClick={() => {
                setShowAllWeeksMode((prev) => !prev);
                setCompareMode(false);
                setHighlightedKey(null);
              }}
              className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-bold border flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                showAllWeeksMode && !compareMode
                  ? "bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] border-[#0F172A] dark:border-white"
                  : "bg-[#F8FAFC] dark:bg-[#0B0B0D] text-[#0F172A] dark:text-white border-[#E2E8F0] dark:border-[#26262B] hover:border-[#FF6B00]/60"
              }`}
            >
              <Columns2 className="w-3.5 h-3.5 text-[#FF6B00]" />
              <span>
                {showAllWeeksMode && !compareMode
                  ? "Ver semana única"
                  : `Todas as semanas (${records.length})`}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setCompareMode((prev) => !prev);
              setShowAllWeeksMode(false);
              setHighlightedKey(null);
            }}
            className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-bold border flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              compareMode
                ? "bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] border-[#0F172A] dark:border-white"
                : "bg-[#F8FAFC] dark:bg-[#0B0B0D] text-[#0F172A] dark:text-white border-[#E2E8F0] dark:border-[#26262B] hover:border-[#FF6B00]/60"
            }`}
          >
            <SplitSquareHorizontal className="w-3.5 h-3.5 text-[#FF6B00]" />
            <span>
              {compareMode ? "Voltar às 3 fotos" : "Comparativo de Datas"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => void handleCreateNewWeek()}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-[#FF6B00] hover:bg-[#F97316] text-xs font-bold text-white flex items-center gap-1.5 shadow-sm shadow-[#FF6B00]/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Nova data / semana</span>
          </button>
        </div>
      </div>

      {/* Week Tabs Strip (sorted by date) */}
      {records.length > 0 && !compareMode && !showAllWeeksMode && (
        <div className="px-5 sm:px-6 py-3 border-b border-[#E2E8F0] dark:border-[#26262B] bg-[#F8FAFC] dark:bg-[#111114] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {records.map((rec) => {
              const isSelected = activeRecord?.id === rec.id;
              const filled = countPhotos(rec);
              const hasAi = Boolean(rec.aiMeasurements);
              return (
                <button
                  key={rec.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(rec.id);
                    setHighlightedKey(null);
                    setAiError(null);
                  }}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 border transition-colors whitespace-nowrap cursor-pointer ${
                    isSelected
                      ? "bg-[#FF6B00] border-[#FF6B00] text-white"
                      : "bg-white dark:bg-[#151518] border-[#E2E8F0] dark:border-[#26262B] text-[#334155] dark:text-[#D4D4D8] hover:border-[#FF6B00]/60"
                  }`}
                >
                  <Calendar className="w-3 h-3 shrink-0" />
                  <span>{rec.weekLabel}</span>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      isSelected
                        ? "text-white/90"
                        : "text-[#64748B] dark:text-[#A1A1AA]"
                    }`}
                  >
                    {formatShortDateBr(rec.date)} · {filled}/3
                    {hasAi ? " · IA" : ""}
                  </span>
                </button>
              );
            })}
          </div>

          {activeRecord && (
            <button
              type="button"
              onClick={() => void handleDeleteCurrentWeek()}
              className="min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium text-[#64748B] dark:text-[#A1A1AA] hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Limpar registro</span>
            </button>
          )}
        </div>
      )}

      {/* Main Body */}
      {!isLoaded ? (
        <div className="p-6 grid grid-cols-1 md:grid-cols-3 gap-4">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="aspect-[3/4] rounded-xl bg-[#F1F5F9] dark:bg-[#1C1C21] animate-pulse"
            />
          ))}
        </div>
      ) : showAllWeeksMode && !compareMode ? (
        <div className="p-5 sm:p-6 space-y-6">
          {/* Global Reference Controls Banner for All Weeks Gallery */}
          <div className="px-3.5 py-2.5 rounded-xl bg-[#F8FAFC] dark:bg-[#111114] border border-[#E2E8F0] dark:border-[#26262B] flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-[#475569] dark:text-[#A1A1AA]">
              <span className="font-bold text-[#0F172A] dark:text-white">
                Linha do Tempo ({records.length} semanas)
              </span>
              {TRACE_LEGEND.map((item) => (
                <span
                  key={item.label}
                  className="inline-flex items-center gap-1.5 font-medium"
                >
                  <span
                    aria-hidden="true"
                    className="w-3 h-1 rounded-full shrink-0"
                    style={{ backgroundColor: item.color }}
                  />
                  <span>{item.label}</span>
                </span>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowIdealShadow((prev) => !prev)}
                className={`min-h-[32px] px-3 py-1 rounded-lg text-xs font-bold border inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  showIdealShadow
                    ? "bg-emerald-600 text-white border-emerald-600"
                    : "bg-white dark:bg-[#151518] text-[#475569] dark:text-[#A1A1AA] border-[#E2E8F0] dark:border-[#26262B]"
                }`}
              >
                <Target className="w-3.5 h-3.5" />
                <span>Sombra Verde: {showIdealShadow ? "ON" : "OFF"}</span>
              </button>

              <button
                type="button"
                aria-pressed={showTraces}
                onClick={toggleShowTracesAllWeeks}
                className={`min-h-[32px] px-3 py-1 rounded-lg text-xs font-bold border inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  showTraces
                    ? "bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] border-[#0F172A] dark:border-white"
                    : "bg-white dark:bg-[#151518] text-[#475569] dark:text-[#A1A1AA] border-[#E2E8F0] dark:border-[#26262B]"
                }`}
              >
                {showTraces ? (
                  <Eye className="w-3.5 h-3.5" />
                ) : (
                  <EyeOff className="w-3.5 h-3.5" />
                )}
                <span>
                  Traços horizontais (todas semanas): {showTraces ? "ON" : "OFF"}
                </span>
              </button>
            </div>
          </div>

          <div className="space-y-6">
            {records.map((rec) => {
              const filledCount = countPhotos(rec);
              return (
                <div
                  key={`gallery_${rec.id}`}
                  className="rounded-xl border border-[#E2E8F0] dark:border-[#26262B] bg-[#F8FAFC]/60 dark:bg-[#111114] overflow-hidden"
                >
                  <div className="px-4 py-3 border-b border-[#E2E8F0] dark:border-[#26262B] bg-white dark:bg-[#151518] flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                      <span className="font-extrabold text-[#0F172A] dark:text-white">
                        {rec.weekLabel}
                      </span>
                      <span aria-hidden="true" className="text-[#94A3B8]">
                        ·
                      </span>
                      <span className="font-mono tabular-nums text-[#475569] dark:text-[#A1A1AA]">
                        {formatDateBr(rec.date)}
                      </span>
                      {typeof rec.weightKg === "number" && (
                        <>
                          <span aria-hidden="true" className="text-[#94A3B8]">
                            ·
                          </span>
                          <span className="font-mono font-bold tabular-nums text-[#FF6B00]">
                            {rec.weightKg.toFixed(1)} kg
                          </span>
                        </>
                      )}
                      <span aria-hidden="true" className="text-[#94A3B8]">
                        ·
                      </span>
                      <span className="font-mono tabular-nums text-[#64748B] dark:text-[#A1A1AA]">
                        {filledCount}/3 fotos
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(rec.id);
                        setShowAllWeeksMode(false);
                        setCompareMode(false);
                      }}
                      className="min-h-[30px] px-3 py-1 rounded-lg bg-[#F8FAFC] dark:bg-[#0B0B0D] hover:border-[#FF6B00] border border-[#E2E8F0] dark:border-[#26262B] text-xs font-bold text-[#0F172A] dark:text-white transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Abrir semana
                    </button>
                  </div>

                  <div className="p-4 grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                    {PHOTO_ANGLES.map((slot, idx) => {
                      const imgSrc = rec.photos[slot.key];
                      const slotTraces = getTracesForAngle(rec, slot.key);
                      const useAutoFallback = isAngleUsingFallback(rec, slot.key);
                      return (
                        <div
                          key={`gallery_${rec.id}_${slot.key}`}
                          className="rounded-xl overflow-hidden border border-[#E2E8F0] dark:border-[#26262B] bg-[#0B0B0D] flex flex-col"
                        >
                          <div className="px-3 py-2 bg-white dark:bg-[#151518] border-b border-[#E2E8F0] dark:border-[#26262B] flex items-center justify-between text-xs">
                            <span className="font-bold text-[#0F172A] dark:text-white">
                              <span className="font-mono text-[#FF6B00] mr-1.5">
                                0{idx + 1}
                              </span>
                              {slot.label}
                            </span>
                            {imgSrc && showTraces && slotTraces.length > 0 && (
                              <span className="font-mono text-[10px] font-semibold tabular-nums text-[#FF6B00]">
                                {slotTraces.length} traços
                              </span>
                            )}
                          </div>

                          <div className="aspect-[3/4] w-full flex items-center justify-center bg-[#0B0B0D]">
                            {imgSrc ? (
                              <AnnotatedProgressPhoto
                                key={`gallery_photo_${rec.id}_${slot.key}`}
                                src={imgSrc}
                                alt={`${rec.weekLabel} - ${slot.label} (${formatDateBr(
                                  rec.photoDates?.[slot.key] || rec.date
                                )})`}
                                traces={slotTraces}
                                usingFallbackTraces={useAutoFallback}
                                showTraces={showTraces}
                                idealConfig={buildIdealConfig(
                                  slot.key,
                                  rec.weightKg
                                )}
                                aiMeasurements={rec.aiMeasurements}
                                edgeConfig={edgeConfig}
                                highlightedKey={highlightedKey}
                                onSelectTrace={(key) =>
                                  setHighlightedKey((prev) =>
                                    prev === key ? null : key
                                  )
                                }
                                onImageClick={() => {
                                  setSelectedId(rec.id);
                                  setLightboxAngle(slot.key);
                                }}
                                compact
                              />
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedId(rec.id);
                                  setShowAllWeeksMode(false);
                                }}
                                className="px-4 py-6 text-center text-xs text-[#A1A1AA] hover:text-white transition-colors cursor-pointer"
                              >
                                Sem foto de <strong>{slot.label}</strong>
                                <span className="block mt-1 text-[11px] text-[#FF6B00] font-semibold">
                                  Clique para adicionar
                                </span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : compareMode ? (
        records.length < 2 || !compareBefore || !compareAfter ? (
          <div className="p-8 sm:p-10 flex flex-col items-center justify-center text-center gap-3">
            <div className="w-12 h-12 rounded-xl bg-[#FF6B00]/12 border border-[#FF6B00]/30 text-[#FF6B00] flex items-center justify-center">
              <SplitSquareHorizontal className="w-6 h-6" />
            </div>
            <div className="space-y-1 max-w-md">
              <h3 className="text-base font-extrabold text-[#0F172A] dark:text-white">
                Comparativo de Datas (Sobreposição com Régua)
              </h3>
              <p className="text-xs sm:text-sm text-[#475569] dark:text-[#A1A1AA] leading-relaxed">
                Você precisa de pelo menos duas datas cadastradas para sobrepor fotos no modo split-view e medir a evolução corporal na régua central.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => void handleCreateNewWeek()}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-[#FF6B00] hover:bg-[#F97316] text-xs font-bold text-white inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>Criar segunda data / semana</span>
              </button>
              <button
                type="button"
                onClick={() => setCompareMode(false)}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-[#E2E8F0] dark:border-[#26262B] bg-[#F8FAFC] dark:bg-[#0B0B0D] text-xs font-bold text-[#0F172A] dark:text-white transition-colors cursor-pointer whitespace-nowrap"
              >
                Voltar às 3 fotos
              </button>
            </div>
          </div>
        ) : (
        <div className="p-5 sm:p-6 space-y-5">
          {/* Comparison Controls: Two Dates + Angle Selector */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-4">
              <label
                htmlFor="compare-before"
                className="block text-xs font-semibold text-[#475569] dark:text-[#A1A1AA] mb-1"
              >
                Data Anterior (Antes)
              </label>
              <select
                id="compare-before"
                value={compareBeforeId}
                onChange={(e) => setCompareBeforeId(e.target.value)}
                className="w-full min-h-[42px] rounded-xl bg-[#F8FAFC] dark:bg-[#0B0B0D] border border-[#E2E8F0] dark:border-[#26262B] px-3 text-xs font-semibold text-[#0F172A] dark:text-white"
              >
                {records.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.weekLabel} · {formatDateBr(r.date)}
                    {r.weightKg ? ` (${r.weightKg.toFixed(1)} kg)` : ""}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-4">
              <label
                htmlFor="compare-after"
                className="block text-xs font-semibold text-[#475569] dark:text-[#A1A1AA] mb-1"
              >
                Data Atual (Depois)
              </label>
              <select
                id="compare-after"
                value={compareAfterId}
                onChange={(e) => setCompareAfterId(e.target.value)}
                className="w-full min-h-[42px] rounded-xl bg-[#F8FAFC] dark:bg-[#0B0B0D] border border-[#E2E8F0] dark:border-[#26262B] px-3 text-xs font-semibold text-[#0F172A] dark:text-white"
              >
                {records.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.weekLabel} · {formatDateBr(r.date)}
                    {r.weightKg ? ` (${r.weightKg.toFixed(1)} kg)` : ""}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-4">
              <span className="block text-xs font-semibold text-[#475569] dark:text-[#A1A1AA] mb-1">
                Ângulo comparado
              </span>
              <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#F8FAFC] dark:bg-[#0B0B0D] border border-[#E2E8F0] dark:border-[#26262B]">
                {PHOTO_ANGLES.map((a) => (
                  <button
                    key={a.key}
                    type="button"
                    onClick={() => setCompareAngle(a.key)}
                    className={`min-h-[34px] rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      compareAngle === a.key
                        ? "bg-[#FF6B00] text-white"
                        : "text-[#475569] dark:text-[#A1A1AA] hover:text-[#0F172A] dark:hover:text-white"
                    }`}
                  >
                    {a.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Layout Mode Switcher (Split-View Overlay vs Side-by-Side) + Overlay Toggles */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F8FAFC] dark:bg-[#0B0B0D] border border-[#E2E8F0] dark:border-[#26262B]">
              <button
                type="button"
                onClick={() => setCompareLayout("split")}
                className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  compareLayout === "split"
                    ? "bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A]"
                    : "text-[#475569] dark:text-[#A1A1AA] hover:text-[#0F172A] dark:hover:text-white"
                }`}
              >
                <SplitSquareHorizontal className="w-3.5 h-3.5" />
                <span>Sobreposição (Split-View)</span>
              </button>
              <button
                type="button"
                onClick={() => setCompareLayout("side-by-side")}
                className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  compareLayout === "side-by-side"
                    ? "bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A]"
                    : "text-[#475569] dark:text-[#A1A1AA] hover:text-[#0F172A] dark:hover:text-white"
                }`}
              >
                <Columns2 className="w-3.5 h-3.5" />
                <span>Lado a Lado</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {compareWeightDelta !== null && (
                <span className="text-xs text-[#475569] dark:text-[#A1A1AA] font-mono tabular-nums mr-1">
                  Peso:{" "}
                  <strong
                    className={
                      compareWeightDelta <= 0
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-[#FF6B00]"
                    }
                  >
                    {compareWeightDelta > 0 ? "+" : ""}
                    {compareWeightDelta.toFixed(1)} kg
                  </strong>
                </span>
              )}

              <button
                type="button"
                onClick={() => setShowIdealShadow((prev) => !prev)}
                className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-bold border flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  showIdealShadow
                    ? "bg-emerald-600/15 border-emerald-500/60 text-emerald-700 dark:text-emerald-400"
                    : "bg-[#F8FAFC] dark:bg-[#0B0B0D] border-[#E2E8F0] dark:border-[#26262B] text-[#475569] dark:text-[#A1A1AA]"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`w-2.5 h-2.5 rounded-sm border ${
                    showIdealShadow
                      ? "bg-emerald-500/40 border-emerald-500"
                      : "bg-transparent border-current"
                  }`}
                />
                <span>Sombra Verde: {showIdealShadow ? "ON" : "OFF"}</span>
              </button>

              <button
                type="button"
                onClick={toggleShowTracesAllWeeks}
                className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-bold border flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  showTraces
                    ? "bg-[#FF6B00]/12 border-[#FF6B00]/50 text-[#FF6B00]"
                    : "bg-[#F8FAFC] dark:bg-[#0B0B0D] border-[#E2E8F0] dark:border-[#26262B] text-[#475569] dark:text-[#A1A1AA]"
                }`}
              >
                {showTraces ? (
                  <Eye className="w-3.5 h-3.5" />
                ) : (
                  <EyeOff className="w-3.5 h-3.5" />
                )}
                <span>
                  Traços horizontais (todas semanas): {showTraces ? "ON" : "OFF"}
                </span>
              </button>
            </div>
          </div>

          {compareLayout === "split" ? (
            <DateComparisonSplitView
              beforeRecord={compareBefore}
              afterRecord={compareAfter}
              angle={compareAngle}
              angleLabel={
                PHOTO_ANGLES.find((a) => a.key === compareAngle)?.label || ""
              }
              heightCm={profile.heightCm}
              beforeTraces={getTracesForAngle(compareBefore, compareAngle)}
              afterTraces={getTracesForAngle(compareAfter, compareAngle)}
              beforeUsingFallback={isAngleUsingFallback(
                compareBefore,
                compareAngle
              )}
              afterUsingFallback={isAngleUsingFallback(
                compareAfter,
                compareAngle
              )}
              showTraces={showTraces}
              beforeIdealConfig={buildIdealConfig(
                compareAngle,
                compareBefore.weightKg
              )}
              afterIdealConfig={buildIdealConfig(
                compareAngle,
                compareAfter.weightKg
              )}
              edgeConfig={edgeConfig}
              highlightedKey={highlightedKey}
              onHighlightKey={setHighlightedKey}
              circumferenceFields={CIRCUMFERENCE_FIELDS}
              formatDateBr={formatDateBr}
              formatShortDateBr={formatShortDateBr}
              onSwapDates={() => {
                setCompareBeforeId(compareAfter.id);
                setCompareAfterId(compareBefore.id);
              }}
            />
          ) : (
            <>
              {/* Side-by-side comparison frames with synchronized green ideal shadow & circumference traces */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {[
                  { tag: "Antes", rec: compareBefore },
                  { tag: "Depois", rec: compareAfter },
                ].map(({ tag, rec }) => {
                  const imgSrc = rec.photos[compareAngle];
                  const angleLabel =
                    PHOTO_ANGLES.find((a) => a.key === compareAngle)?.label || "";
                  const traces = getTracesForAngle(rec, compareAngle);
                  return (
                    <div
                      key={`${tag}_${rec.id}`}
                      className="rounded-xl overflow-hidden border border-[#E2E8F0] dark:border-[#26262B] bg-[#0B0B0D]"
                    >
                      <div className="px-4 py-2.5 border-b border-[#E2E8F0] dark:border-[#26262B] bg-white dark:bg-[#151518] flex items-center justify-between text-xs">
                        <span className="font-bold text-[#0F172A] dark:text-white">
                          {tag} · {rec.weekLabel}
                        </span>
                        <span className="font-mono tabular-nums text-[#475569] dark:text-[#A1A1AA]">
                          {formatDateBr(rec.date)}
                          {rec.weightKg ? ` · ${rec.weightKg.toFixed(1)} kg` : ""}
                        </span>
                      </div>
                      <div className="aspect-[3/4] max-h-[460px] w-full flex items-center justify-center bg-[#0B0B0D]">
                        {imgSrc ? (
                          <AnnotatedProgressPhoto
                            key={`compare_${tag}_${rec.id}_${compareAngle}`}
                            src={imgSrc}
                            alt={`${tag} - ${angleLabel} (${rec.weekLabel} - ${formatDateBr(
                              rec.date
                            )})`}
                            traces={traces}
                            usingFallbackTraces={isAngleUsingFallback(
                              rec,
                              compareAngle
                            )}
                            showTraces={showTraces}
                            idealConfig={buildIdealConfig(
                              compareAngle,
                              rec.weightKg
                            )}
                            aiMeasurements={rec.aiMeasurements}
                            edgeConfig={edgeConfig}
                            highlightedKey={highlightedKey}
                            onSelectTrace={(key) =>
                              setHighlightedKey((prev) =>
                                prev === key ? null : key
                              )
                            }
                            compact
                          />
                        ) : (
                          <p className="text-xs text-[#A1A1AA] px-4 text-center">
                            Sem foto de <strong>{angleLabel}</strong> cadastrada em{" "}
                            {formatDateBr(rec.date)}.
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Side-by-side AI Circumference Evolution Table when both records have AI measurements */}
              {compareBefore.aiMeasurements && compareAfter.aiMeasurements && (
                <div className="rounded-xl border border-[#E2E8F0] dark:border-[#26262B] overflow-hidden">
                  <div className="px-4 py-3 bg-[#F8FAFC] dark:bg-[#111114] border-b border-[#E2E8F0] dark:border-[#26262B] flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#0F172A] dark:text-white flex items-center gap-1.5">
                      <Ruler className="w-3.5 h-3.5 text-[#FF6B00]" />
                      <span>
                        Evolução das Circunferências por IA (clique para destacar o traço)
                      </span>
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-[#64748B] dark:text-[#A1A1AA]">
                      {formatDateBr(compareBefore.date)} →{" "}
                      {formatDateBr(compareAfter.date)}
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[#E2E8F0] dark:border-[#26262B] text-[#64748B] dark:text-[#A1A1AA]">
                          <th className="py-2.5 px-4 font-semibold">Região</th>
                          <th className="py-2.5 px-4 text-right font-semibold">
                            Antes ({formatShortDateBr(compareBefore.date)})
                          </th>
                          <th className="py-2.5 px-4 text-right font-semibold">
                            Depois ({formatShortDateBr(compareAfter.date)})
                          </th>
                          <th className="py-2.5 px-4 text-right font-semibold">
                            Evolução
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#26262B]">
                        {CIRCUMFERENCE_FIELDS.map((field) => {
                          const beforeVal = compareBefore.aiMeasurements![field.key];
                          const afterVal = compareAfter.aiMeasurements![field.key];
                          const delta = Number((afterVal - beforeVal).toFixed(1));
                          const isPositiveChange = field.preferLower
                            ? delta < 0
                            : delta > 0;
                          const isSelected = highlightedKey === field.key;
                          const color = getCircumferenceColor(field.key);
                          return (
                            <tr
                              key={field.key}
                              onMouseEnter={() => setHighlightedKey(field.key)}
                              onMouseLeave={() => setHighlightedKey(null)}
                              onClick={() =>
                                setHighlightedKey((prev) =>
                                  prev === field.key ? null : field.key
                                )
                              }
                              className={`cursor-pointer transition-colors ${
                                isSelected
                                  ? "bg-[#FF6B00]/10 dark:bg-[#FF6B00]/15"
                                  : "hover:bg-[#F8FAFC] dark:hover:bg-[#1C1C21]"
                              }`}
                            >
                              <td className="py-2 px-4 font-medium text-[#0F172A] dark:text-white">
                                <span className="inline-flex items-center gap-2">
                                  <span
                                    aria-hidden="true"
                                    className="w-2 h-2 rounded-full shrink-0"
                                    style={{ backgroundColor: color }}
                                  />
                                  <span>{field.label}</span>
                                </span>
                              </td>
                              <td className="py-2 px-4 text-right font-mono tabular-nums text-[#475569] dark:text-[#A1A1AA]">
                                {beforeVal.toFixed(1)} cm
                              </td>
                              <td className="py-2 px-4 text-right font-mono font-semibold tabular-nums text-[#0F172A] dark:text-white">
                                {afterVal.toFixed(1)} cm
                              </td>
                              <td
                                className={`py-2 px-4 text-right font-mono font-bold tabular-nums ${
                                  delta === 0
                                    ? "text-[#64748B] dark:text-[#A1A1AA]"
                                    : isPositiveChange
                                    ? "text-emerald-600 dark:text-emerald-400"
                                    : "text-[#FF6B00]"
                                }`}
                              >
                                {delta > 0
                                  ? `+${delta.toFixed(1)}`
                                  : delta.toFixed(1)}{" "}
                                cm
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
        )
      ) : activeRecord ? (
        <div className="p-5 sm:p-6 space-y-5">
          {/* Date, Weight & Label Form with Explicit Save Date Action */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-3">
              <label
                htmlFor="week-photo-date"
                className="block text-[11px] font-semibold text-[#475569] dark:text-[#A1A1AA] mb-1"
              >
                Data das fotos (evolução) *
              </label>
              <input
                id="week-photo-date"
                type="date"
                value={activeRecord.date}
                onChange={(e) => handleUpdateMeta({ date: e.target.value })}
                className="w-full min-h-[40px] rounded-xl bg-[#F8FAFC] dark:bg-[#0B0B0D] border border-[#E2E8F0] dark:border-[#26262B] focus:border-[#FF6B00] focus:outline-none px-3 font-mono text-xs font-semibold tabular-nums text-[#0F172A] dark:text-white"
              />
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="week-photo-label"
                className="block text-[11px] font-semibold text-[#475569] dark:text-[#A1A1AA] mb-1"
              >
                Semana / Marco
              </label>
              <input
                id="week-photo-label"
                type="text"
                maxLength={32}
                value={activeRecord.weekLabel}
                onChange={(e) => handleUpdateMeta({ weekLabel: e.target.value })}
                placeholder="Ex.: Semana 1"
                className="w-full min-h-[40px] rounded-xl bg-[#F8FAFC] dark:bg-[#0B0B0D] border border-[#E2E8F0] dark:border-[#26262B] focus:border-[#FF6B00] focus:outline-none px-3 text-xs font-semibold text-[#0F172A] dark:text-white"
              />
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="week-photo-weight"
                className="block text-[11px] font-semibold text-[#475569] dark:text-[#A1A1AA] mb-1"
              >
                Peso (kg)
              </label>
              <input
                id="week-photo-weight"
                type="number"
                step="0.1"
                min={30}
                max={300}
                value={activeRecord.weightKg ?? ""}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  handleUpdateMeta({
                    weightKg:
                      Number.isFinite(val) && val >= 30 && val <= 300
                        ? Number(val.toFixed(1))
                        : undefined,
                  });
                }}
                placeholder="75.0"
                className="w-full min-h-[40px] rounded-xl bg-[#F8FAFC] dark:bg-[#0B0B0D] border border-[#E2E8F0] dark:border-[#26262B] focus:border-[#FF6B00] focus:outline-none px-3 font-mono text-xs font-semibold tabular-nums text-[#0F172A] dark:text-white"
              />
            </div>

            <div className="sm:col-span-3">
              <label
                htmlFor="week-photo-note"
                className="block text-[11px] font-semibold text-[#475569] dark:text-[#A1A1AA] mb-1"
              >
                Observação (opcional)
              </label>
              <input
                id="week-photo-note"
                type="text"
                maxLength={80}
                value={activeRecord.note || ""}
                onChange={(e) => handleUpdateMeta({ note: e.target.value })}
                placeholder="Ex.: Em jejum pela manhã"
                className="w-full min-h-[40px] rounded-xl bg-[#F8FAFC] dark:bg-[#0B0B0D] border border-[#E2E8F0] dark:border-[#26262B] focus:border-[#FF6B00] focus:outline-none px-3 text-xs text-[#0F172A] dark:text-white placeholder:text-[#94A3B8] dark:placeholder:text-[#52525B]"
              />
            </div>

            <div className="sm:col-span-2">
              <button
                type="button"
                onClick={() => void handleConfirmSaveDateAndMeta()}
                className={`w-full min-h-[40px] px-3 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                  justSavedDate
                    ? "bg-emerald-600 border-emerald-600 text-white"
                    : "bg-[#F8FAFC] dark:bg-[#0B0B0D] hover:border-[#FF6B00] border-[#E2E8F0] dark:border-[#26262B] text-[#0F172A] dark:text-white"
                }`}
              >
                {justSavedDate ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Data salva</span>
                  </>
                ) : (
                  <>
                    <Save className="w-3.5 h-3.5 text-[#FF6B00]" />
                    <span>Salvar data</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Permanent Photo Overlay Controls Bar: ALWAYS visible across ALL weeks (Semana 1, Semana 2, ...) */}
          <div className="px-3.5 py-2.5 rounded-xl bg-[#F8FAFC] dark:bg-[#111114] border border-[#E2E8F0] dark:border-[#26262B] flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-[#475569] dark:text-[#A1A1AA]">
              <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400">
                <span
                  aria-hidden="true"
                  className="w-3 h-2 rounded-xs bg-emerald-500/35 border border-emerald-500 shrink-0"
                />
                <span>Sombra Verde (Peso & Postura Ideal)</span>
              </span>
              {TRACE_LEGEND.map((item) => (
                <span
                  key={item.label}
                  className="inline-flex items-center gap-1.5 font-medium"
                >
                  <span
                    aria-hidden="true"
                    className="w-3 h-1 rounded-full shrink-0"
                    style={{ backgroundColor: item.color }}
                  />
                  <span>{item.label}</span>
                </span>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {highlightedFieldMeta && (
                <button
                  type="button"
                  onClick={() => setHighlightedKey(null)}
                  className="min-h-[30px] px-2.5 py-1 rounded-lg bg-[#FF6B00]/12 border border-[#FF6B00]/40 text-[#FF6B00] text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <span>
                    {highlightedFieldMeta.shortLabel}
                    {est
                      ? `: ${est[highlightedFieldMeta.key].toFixed(1)} cm`
                      : " (destacado)"}
                  </span>
                  <X className="w-3 h-3" />
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowIdealShadow((prev) => !prev)}
                className={`min-h-[32px] px-3 py-1 rounded-lg text-xs font-bold border inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  showIdealShadow
                    ? "bg-emerald-600 text-white border-emerald-600"
                    : "bg-white dark:bg-[#151518] text-[#475569] dark:text-[#A1A1AA] border-[#E2E8F0] dark:border-[#26262B]"
                }`}
              >
                <Target className="w-3.5 h-3.5" />
                <span>Sombra Verde: {showIdealShadow ? "ON" : "OFF"}</span>
              </button>

              <button
                type="button"
                onClick={toggleShowTracesAllWeeks}
                title="Exibe ou oculta os traços horizontais de circunferência em todas as semanas"
                className={`min-h-[32px] px-3 py-1 rounded-lg text-xs font-bold border inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  showTraces
                    ? "bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] border-[#0F172A] dark:border-white"
                    : "bg-white dark:bg-[#151518] text-[#475569] dark:text-[#A1A1AA] border-[#E2E8F0] dark:border-[#26262B]"
                }`}
              >
                {showTraces ? (
                  <Eye className="w-3.5 h-3.5" />
                ) : (
                  <EyeOff className="w-3.5 h-3.5" />
                )}
                <span>
                  Traços horizontais (todas semanas): {showTraces ? "ON" : "OFF"}
                </span>
              </button>

              <button
                type="button"
                disabled={activePhotoCount === 0}
                onClick={() => {
                  setIsCalibratingHandles((prev) => !prev);
                  if (!showTraces) enableShowTracesAllWeeks();
                }}
                className={`min-h-[32px] px-3 py-1 rounded-lg text-xs font-bold border inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed ${
                  isCalibratingHandles
                    ? "bg-amber-500 text-white border-amber-500"
                    : "bg-white dark:bg-[#151518] text-[#0F172A] dark:text-white border-[#E2E8F0] dark:border-[#26262B] hover:border-amber-500"
                }`}
              >
                <Crosshair className="w-3.5 h-3.5" />
                <span>
                  {isCalibratingHandles
                    ? "Calibração: ON"
                    : "Calibrar Pontos"}
                </span>
              </button>

              <button
                type="button"
                aria-expanded={showEdgeControls}
                onClick={() => setShowEdgeControls((prev) => !prev)}
                className={`min-h-[32px] px-3 py-1 rounded-lg text-xs font-bold border inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  showEdgeControls || edgeConfig.showEdgeMap
                    ? "bg-[#FF6B00] text-white border-[#FF6B00]"
                    : "bg-white dark:bg-[#151518] text-[#0F172A] dark:text-white border-[#E2E8F0] dark:border-[#26262B] hover:border-[#FF6B00]"
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Ajustar Bordas</span>
              </button>
            </div>
          </div>

          {/* MediaPipe Pose + Segmentation Threshold Calibration Panel */}
          {activePhotoCount > 0 && showEdgeControls && (
            <div className="rounded-xl bg-[#F8FAFC] dark:bg-[#111114] border border-[#E2E8F0] dark:border-[#26262B] p-4 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#E2E8F0] dark:border-[#26262B]">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <h3 className="text-xs sm:text-sm font-bold text-[#0F172A] dark:text-white flex items-center gap-1.5">
                      <SlidersHorizontal className="w-4 h-4 text-[#FF6B00] shrink-0" />
                      <span>Segmentação Corporal & Sensibilidade de Borda</span>
                    </h3>
                    {edgeAlignmentSummary && (
                      <span className="font-mono text-[11px] font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                        · Precisão {edgeAlignmentSummary.avgConfidence}% (
                        {edgeAlignmentSummary.snapped}/{edgeAlignmentSummary.total}{" "}
                        traços)
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-[#64748B] dark:text-[#A1A1AA]">
                    Isolamento da silhueta por Pose Landmarker + Image Segmenter. Ajuste o limiar em fotos com contraluz ou clique em &ldquo;Calibrar Pontos&rdquo; para arrastar as extremidades direto na pele.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      updateEdgeConfig({ showEdgeMap: !edgeConfig.showEdgeMap })
                    }
                    className={`min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-bold border inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                      edgeConfig.showEdgeMap
                        ? "bg-sky-600 text-white border-sky-600"
                        : "bg-white dark:bg-[#151518] text-[#0F172A] dark:text-white border-[#E2E8F0] dark:border-[#26262B] hover:border-sky-500"
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5" />
                    <span>
                      Mapa de bordas: {edgeConfig.showEdgeMap ? "ON" : "OFF"}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={handleResetEdgeConfig}
                    className="min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-semibold border border-[#E2E8F0] dark:border-[#26262B] bg-white dark:bg-[#151518] hover:border-[#FF6B00] text-[#475569] dark:text-[#D4D4D8] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Restaurar padrão</span>
                  </button>
                </div>
              </div>

              {/* Quick Calibration Presets */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-semibold text-[#64748B] dark:text-[#A1A1AA] mr-1">
                  Perfis rápidos:
                </span>
                {EDGE_DETECTION_PRESETS.map((preset) => {
                  const active = activePresetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      title={preset.description}
                      onClick={() => updateEdgeConfig(preset.config)}
                      className={`min-h-[32px] px-3 py-1 rounded-lg text-xs font-bold border transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? "bg-[#0F172A] dark:bg-white text-white dark:text-[#0F172A] border-[#0F172A] dark:border-white"
                          : "bg-white dark:bg-[#151518] text-[#475569] dark:text-[#D4D4D8] border-[#E2E8F0] dark:border-[#26262B] hover:border-[#FF6B00]"
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              {/* 3 Real-Time Edge-Detection Sliders */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="rounded-lg bg-white dark:bg-[#151518] border border-[#E2E8F0] dark:border-[#26262B] p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="edge-sensitivity-slider"
                      className="text-xs font-bold text-[#0F172A] dark:text-white"
                    >
                      Sensibilidade de bordas
                    </label>
                    <span className="font-mono text-xs font-bold tabular-nums text-[#FF6B00]">
                      {edgeConfig.sensitivity}%
                    </span>
                  </div>
                  <input
                    id="edge-sensitivity-slider"
                    type="range"
                    min={15}
                    max={95}
                    step={1}
                    value={edgeConfig.sensitivity}
                    onChange={(e) =>
                      updateEdgeConfig({ sensitivity: Number(e.target.value) })
                    }
                    className="w-full accent-[#FF6B00] cursor-pointer"
                  />
                  <p className="text-[11px] text-[#64748B] dark:text-[#A1A1AA] leading-snug">
                    Menor ignora sombras e azulejos; maior detecta contornos suaves.
                  </p>
                </div>

                <div className="rounded-lg bg-white dark:bg-[#151518] border border-[#E2E8F0] dark:border-[#26262B] p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="edge-smoothing-slider"
                      className="text-xs font-bold text-[#0F172A] dark:text-white"
                    >
                      Suavização anti-ruído
                    </label>
                    <span className="font-mono text-xs font-bold tabular-nums text-[#FF6B00]">
                      Nível {edgeConfig.smoothing}
                    </span>
                  </div>
                  <input
                    id="edge-smoothing-slider"
                    type="range"
                    min={0}
                    max={4}
                    step={1}
                    value={edgeConfig.smoothing}
                    onChange={(e) =>
                      updateEdgeConfig({ smoothing: Number(e.target.value) })
                    }
                    className="w-full accent-[#FF6B00] cursor-pointer"
                  />
                  <p className="text-[11px] text-[#64748B] dark:text-[#A1A1AA] leading-snug">
                    Filtro Gaussiano que remove linhas de rejunte e granulação da câmera.
                  </p>
                </div>

                <div className="rounded-lg bg-white dark:bg-[#151518] border border-[#E2E8F0] dark:border-[#26262B] p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="edge-margin-slider"
                      className="text-xs font-bold text-[#0F172A] dark:text-white"
                    >
                      Ajuste fino do contorno
                    </label>
                    <span className="font-mono text-xs font-bold tabular-nums text-[#FF6B00]">
                      {edgeConfig.marginBias > 0
                        ? `+${edgeConfig.marginBias}`
                        : edgeConfig.marginBias}
                    </span>
                  </div>
                  <input
                    id="edge-margin-slider"
                    type="range"
                    min={-12}
                    max={12}
                    step={1}
                    value={edgeConfig.marginBias}
                    onChange={(e) =>
                      updateEdgeConfig({ marginBias: Number(e.target.value) })
                    }
                    className="w-full accent-[#FF6B00] cursor-pointer"
                  />
                  <p className="text-[11px] text-[#64748B] dark:text-[#A1A1AA] leading-snug">
                    Negativo recua para dentro da silhueta; positivo expande as pontas.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* 3-Slot Grid: Frente | Lado | Costas */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {PHOTO_ANGLES.map((slot, index) => {
              const photoSrc = activeRecord.photos[slot.key];
              const photoDate =
                activeRecord.photoDates?.[slot.key] || activeRecord.date;
              const isUploading = uploadingAngle === slot.key;
              const isDragOver = dragOverAngle === slot.key;
              const slotTraces = getTracesForAngle(activeRecord, slot.key);
              const useAutoFallback = isAngleUsingFallback(
                activeRecord,
                slot.key
              );

              return (
                <div
                  key={slot.key}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOverAngle(slot.key);
                  }}
                  onDragLeave={() => setDragOverAngle(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOverAngle(null);
                    const file = e.dataTransfer.files?.[0];
                    if (file) void handleUploadFile(slot.key, file);
                  }}
                  className={`flex flex-col rounded-xl overflow-hidden border transition-colors ${
                    isDragOver
                      ? "border-[#FF6B00] bg-[#FFF7ED] dark:bg-[#1E140D]"
                      : "border-[#E2E8F0] dark:border-[#26262B] bg-[#F8FAFC] dark:bg-[#0B0B0D]"
                  }`}
                >
                  <input
                    ref={(el) => {
                      fileInputRefs.current[slot.key] = el;
                    }}
                    type="file"
                    accept="image/*"
                    aria-label={`Enviar foto de ${slot.label}`}
                    onChange={(e) =>
                      void handleUploadFile(slot.key, e.target.files?.[0])
                    }
                    className="sr-only"
                  />

                  {/* Slot Header with Date & Trace Count */}
                  <div className="px-3.5 py-2.5 border-b border-[#E2E8F0] dark:border-[#26262B] flex items-center justify-between gap-2 bg-white dark:bg-[#151518]">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono text-[11px] font-bold tabular-nums text-[#FF6B00]">
                        0{index + 1}
                      </span>
                      <span className="text-sm font-bold text-[#0F172A] dark:text-white truncate">
                        {slot.label}
                      </span>
                      {slotTraces.length > 0 && showTraces && (
                        <span className="font-mono text-[10px] font-semibold tabular-nums text-[#FF6B00]">
                          · {slotTraces.length} traços
                        </span>
                      )}
                    </div>

                    {photoSrc ? (
                      <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold tabular-nums text-emerald-600 dark:text-emerald-400 shrink-0">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{formatDateBr(photoDate)}</span>
                      </span>
                    ) : (
                      <span className="font-mono text-[11px] tabular-nums text-[#64748B] dark:text-[#A1A1AA] shrink-0">
                        {formatShortDateBr(activeRecord.date)}
                      </span>
                    )}
                  </div>

                  {/* Portrait Photo Frame (3:4) with Horizontal AI Traces & Fixed Target-Weight Green Shadow */}
                  <div className="relative aspect-[3/4] w-full overflow-hidden">
                    {photoSrc ? (
                      <AnnotatedProgressPhoto
                        key={`${activeRecord.id}_${slot.key}`}
                        src={photoSrc}
                        alt={`Foto ${slot.label} - ${activeRecord.weekLabel} (${formatDateBr(
                          photoDate
                        )})`}
                        traces={slotTraces}
                        usingFallbackTraces={useAutoFallback}
                        showTraces={showTraces}
                        idealConfig={buildIdealConfig(
                          slot.key,
                          activeRecord.weightKg
                        )}
                        aiMeasurements={activeRecord.aiMeasurements}
                        edgeConfig={edgeConfig}
                        editable={isCalibratingHandles && showTraces}
                        onTracesChange={(updated) =>
                          handleUpdateAngleTraces(slot.key, updated)
                        }
                        onDetectionMeta={(meta) => {
                          setAngleEdgeMeta((prev) => {
                            const cur = prev[slot.key];
                            if (
                              cur &&
                              cur.confidencePct === meta.confidencePct &&
                              cur.snappedCount === meta.snappedCount &&
                              cur.totalTraces === meta.totalTraces &&
                              cur.engine === meta.engine
                            ) {
                              return prev;
                            }
                            return { ...prev, [slot.key]: meta };
                          });
                        }}
                        highlightedKey={highlightedKey}
                        onSelectTrace={(key) =>
                          setHighlightedKey((prev) =>
                            prev === key ? null : key
                          )
                        }
                        onImageClick={() => setLightboxAngle(slot.key)}
                        compact
                      />
                    ) : (
                      <button
                        type="button"
                        disabled={isUploading}
                        onClick={() => fileInputRefs.current[slot.key]?.click()}
                        className="w-full h-full p-5 flex flex-col items-center justify-center text-center gap-3 hover:bg-[#F1F5F9]/80 dark:hover:bg-[#151518] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#FF6B00]"
                      >
                        <div className="w-12 h-12 rounded-2xl bg-[#FF6B00]/12 border border-[#FF6B00]/30 text-[#FF6B00] flex items-center justify-center">
                          {isUploading ? (
                            <RefreshCw className="w-5 h-5 animate-spin" />
                          ) : (
                            <Camera className="w-5 h-5" />
                          )}
                        </div>

                        <div className="space-y-1 max-w-[205px]">
                          <p className="text-sm font-bold text-[#0F172A] dark:text-white">
                            {isUploading
                              ? "Salvando foto..."
                              : `Foto de ${slot.label}`}
                          </p>
                          <p className="text-xs text-[#64748B] dark:text-[#A1A1AA] leading-relaxed">
                            {slot.poseHint}
                          </p>
                        </div>

                        <span className="mt-1 min-h-[38px] px-4 py-2 rounded-xl bg-white dark:bg-[#151518] border border-[#E2E8F0] dark:border-[#26262B] text-xs font-bold text-[#0F172A] dark:text-white inline-flex items-center gap-1.5 shadow-2xs">
                          <ImagePlus className="w-3.5 h-3.5 text-[#FF6B00]" />
                          <span>Adicionar foto</span>
                        </span>
                      </button>
                    )}
                  </div>

                  {/* Clean Action Footer Bar BELOW Photo (never covers calf/leg traces!) */}
                  {photoSrc && (
                    <div className="px-3 py-2 border-t border-[#E2E8F0] dark:border-[#26262B] bg-white dark:bg-[#151518] flex items-center justify-between gap-1.5">
                      <button
                        type="button"
                        onClick={() => setLightboxAngle(slot.key)}
                        className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#F8FAFC] dark:bg-[#0B0B0D] hover:border-[#FF6B00]/60 border border-[#E2E8F0] dark:border-[#26262B] text-[#0F172A] dark:text-white text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Expand className="w-3.5 h-3.5 text-[#FF6B00]" />
                        <span>Ampliar</span>
                      </button>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => fileInputRefs.current[slot.key]?.click()}
                          title={`Trocar foto de ${slot.label}`}
                          aria-label={`Trocar foto de ${slot.label}`}
                          className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#FF6B00] hover:bg-[#F97316] text-white text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Trocar</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleRemoveAnglePhoto(slot.key)}
                          title={`Remover foto de ${slot.label}`}
                          aria-label={`Remover foto de ${slot.label}`}
                          className="min-h-[34px] min-w-[34px] rounded-lg bg-[#F8FAFC] dark:bg-[#0B0B0D] hover:bg-red-600 border border-[#E2E8F0] dark:border-[#26262B] hover:border-red-600 text-[#64748B] dark:text-[#A1A1AA] hover:text-white inline-flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* GREEN IDEAL WEIGHT & POSTURE GOAL GUIDE: WHAT TO LOSE OR GAIN */}
          {activePhotoCount > 0 && (
            <div className="rounded-xl bg-[#F0FDF4]/70 dark:bg-emerald-950/20 border border-emerald-200/80 dark:border-emerald-800/50 p-4 sm:p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-emerald-800 dark:text-emerald-300">
                    <span className="font-bold text-emerald-700 dark:text-emerald-400">
                      Sombra Verde Ideal · {idealProfile.modeLabel}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono font-semibold tabular-nums">
                      {idealProfile.badgeText}
                    </span>
                  </div>
                  <p className="text-sm font-bold text-[#0F172A] dark:text-white leading-snug">
                    {idealProfile.actionHeadline}
                  </p>
                  <p className="text-xs text-[#334155] dark:text-[#D4D4D8] leading-relaxed">
                    <strong className="font-semibold text-emerald-700 dark:text-emerald-400">
                      Postura ideal (linha verde):{" "}
                    </strong>
                    {idealProfile.postureCue}
                  </p>
                </div>

                <span className="font-mono text-xs font-semibold tabular-nums text-emerald-800 dark:text-emerald-300 shrink-0">
                  {idealProfile.currentWeightKg.toFixed(1)} kg →{" "}
                  {idealProfile.targetWeightKg.toFixed(1)} kg
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {idealProfile.zoneTargets.map((zone) => {
                  const actionLabel =
                    zone.action === "perder"
                      ? "Perder / Reduzir"
                      : zone.action === "ganhar"
                      ? "Ganhar volume"
                      : "Manter / Definir";
                  const actionColor =
                    zone.action === "perder"
                      ? "text-[#EA580C] dark:text-[#FF6B00]"
                      : zone.action === "ganhar"
                      ? "text-emerald-700 dark:text-emerald-400"
                      : "text-sky-700 dark:text-sky-400";
                  const isZoneActive = highlightedKey === zone.key;

                  return (
                    <button
                      key={zone.key}
                      type="button"
                      onClick={() => {
                        if (activeOverlayCount > 0) {
                          enableShowTracesAllWeeks();
                          setHighlightedKey((prev) =>
                            prev === zone.key ? null : zone.key
                          );
                        }
                      }}
                      className={`text-left rounded-xl p-3 border transition-colors cursor-pointer ${
                        isZoneActive
                          ? "bg-white dark:bg-[#151518] border-[#FF6B00]"
                          : "bg-white/90 dark:bg-[#111114]/90 border-emerald-200/70 dark:border-emerald-900/50 hover:border-emerald-400 dark:hover:border-emerald-700"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#0F172A] dark:text-white">
                          {zone.label}
                        </span>
                        <span className={`text-[11px] font-bold ${actionColor}`}>
                          {actionLabel}
                        </span>
                      </div>

                      {typeof zone.currentCm === "number" &&
                        typeof zone.idealCm === "number" &&
                        typeof zone.deltaCm === "number" && (
                          <p className="mt-1 font-mono text-xs font-semibold tabular-nums text-[#0F172A] dark:text-white">
                            {zone.currentCm.toFixed(1)} cm →{" "}
                            <span className="text-emerald-700 dark:text-emerald-400">
                              {zone.idealCm.toFixed(1)} cm
                            </span>{" "}
                            <span className="text-[#64748B] dark:text-[#A1A1AA]">
                              ({zone.deltaCm > 0 ? `+${zone.deltaCm.toFixed(1)}` : zone.deltaCm.toFixed(1)} cm)
                            </span>
                          </p>
                        )}

                      <p className="mt-1 text-[11px] text-[#475569] dark:text-[#A1A1AA] leading-relaxed">
                        {zone.guidance}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* AI Body Circumference Measurement & Trace Trigger Bar */}
          <div className="pt-4 border-t border-[#E2E8F0] dark:border-[#26262B] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-[#0F172A] dark:text-white">
                <ScanLine className="w-4 h-4 text-[#FF6B00] shrink-0" />
                <span>
                  Medição + Traços na Imagem + Análise Corporal Completa por IA
                </span>
              </div>
              <p className="text-xs text-[#475569] dark:text-[#A1A1AA]">
                Calibrada com sua altura (
                <span className="font-mono font-semibold tabular-nums text-[#0F172A] dark:text-white">
                  {profile.heightCm} cm
                </span>
                ) e peso (
                <span className="font-mono font-semibold tabular-nums text-[#0F172A] dark:text-white">
                  {(activeRecord.weightKg ?? currentWeightKg).toFixed(1)} kg
                </span>
                )
                {activePhotoCount < 3
                  ? " · Dica: envie Frente, Lado e Costas para traços e análise postural completos."
                  : " · Todas as 3 fotos prontas para leitura completa!"}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={isAnalyzingAi || activePhotoCount === 0}
                onClick={() => void handleMeasureWithAi()}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0F172A] dark:bg-[#FF6B00] hover:bg-[#1E293B] dark:hover:bg-[#F97316] disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isAnalyzingAi ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>Traçando e analisando corpo...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4 text-[#FF6B00] dark:text-white" />
                    <span>
                      {est
                        ? "Recalcular Traços e Análise IA"
                        : "Medir e Traçar Circunferências com IA"}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* AI Error Notice */}
          {aiError && !isAnalyzingAi && (
            <div className="rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/60 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-800 dark:text-amber-200">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <span>{aiError}</span>
              </div>
              <button
                type="button"
                onClick={() => void handleMeasureWithAi()}
                className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold whitespace-nowrap self-start sm:self-auto cursor-pointer"
              >
                Tentar novamente
              </button>
            </div>
          )}

          {/* Upgraded AI Body Circumference & Complete Analysis Results Panel */}
          {est && (
            <div className="pt-5 border-t border-[#E2E8F0] dark:border-[#26262B] space-y-5">
              {/* Friendly notice if uploaded photo didn't clearly show a human body */}
              {est.bodyDetected === false && (
                <div className="rounded-xl bg-amber-50/80 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-800/60 px-4 py-3 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <p>
                    <strong>Aviso de enquadramento da IA:</strong>{" "}
                    os traços horizontais continuam ativos automaticamente via MediaPipe — use{" "}
                    <strong>Calibrar Pontos</strong> para ajustar qualquer linha diretamente na pele ou clique em{" "}
                    <strong>Recalcular Traços e Análise IA</strong> com uma foto de corpo inteiro bem iluminada.
                  </p>
                </div>
              )}

              {/* Results Header + Save to Evolution CTA */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#475569] dark:text-[#A1A1AA]">
                    <span className="font-semibold text-[#FF6B00]">
                      Relatório Antropométrico & Postural IA
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      Data: {formatDateBr(activeRecord.date)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Precisão visual:{" "}
                      <strong className="capitalize text-[#0F172A] dark:text-white">
                        {est.confidence}
                      </strong>
                    </span>
                  </div>
                  <h3 className="mt-1 text-base font-extrabold text-[#0F172A] dark:text-white">
                    Circunferências Corporais (10 Pontos)
                  </h3>
                  {activeOverlayCount > 0 && (
                    <p className="text-[11px] text-[#64748B] dark:text-[#A1A1AA]">
                      Passe o mouse ou toque em qualquer medida abaixo para destacar o traço correspondente nas fotos acima.
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {isEditingAiMeasures ? (
                    <>
                      <button
                        type="button"
                        onClick={handleCancelEditAiMeasures}
                        className="min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-bold border border-[#E2E8F0] dark:border-[#26262B] bg-[#F8FAFC] dark:bg-[#0B0B0D] hover:border-[#94A3B8] text-[#475569] dark:text-[#D4D4D8] flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Cancelar</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSaveEditedAiMeasures()}
                        className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shadow-sm shadow-emerald-600/20 cursor-pointer"
                      >
                        <Check className="w-4 h-4" />
                        <span>Salvar alterações</span>
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={handleStartEditAiMeasures}
                        className="min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-bold border border-[#E2E8F0] dark:border-[#26262B] bg-[#F8FAFC] dark:bg-[#0B0B0D] hover:border-[#FF6B00] hover:text-[#FF6B00] text-[#0F172A] dark:text-white flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Editar medidas</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSaveAiMeasurementsToEvolution()}
                        className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          est.savedToEvolutionDate === activeRecord.date
                            ? "bg-emerald-600 hover:bg-emerald-500 text-white"
                            : "bg-[#FF6B00] hover:bg-[#F97316] text-white shadow-sm shadow-[#FF6B00]/20"
                        }`}
                      >
                        {est.savedToEvolutionDate === activeRecord.date ? (
                          <>
                            <CheckCircle2 className="w-4 h-4" />
                            <span>
                              Salvo no Histórico ({formatShortDateBr(activeRecord.date)})
                            </span>
                          </>
                        ) : (
                          <>
                            <Save className="w-4 h-4" />
                            <span>
                              Salvar medidas na Evolução (
                              {formatShortDateBr(activeRecord.date)})
                            </span>
                          </>
                        )}
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Body Composition, Health Ratios & Bilateral Symmetry Strip */}
              {(typeof est.estimatedBodyFatPct === "number" ||
                typeof est.leanMassKg === "number" ||
                typeof est.waistToHeightRatio === "number") && (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-px rounded-xl overflow-hidden bg-[#E2E8F0] dark:bg-[#26262B] border border-[#E2E8F0] dark:border-[#26262B]">
                  {typeof est.estimatedBodyFatPct === "number" && (
                    <div className="bg-white dark:bg-[#111114] px-3.5 py-3">
                      <span className="text-[11px] text-[#64748B] dark:text-[#A1A1AA] block">
                        Gordura Corporal
                      </span>
                      <span className="mt-0.5 font-mono text-base font-bold tabular-nums text-[#FF6B00] block">
                        {est.estimatedBodyFatPct.toFixed(1)}%
                      </span>
                    </div>
                  )}

                  {typeof est.leanMassKg === "number" && (
                    <div className="bg-white dark:bg-[#111114] px-3.5 py-3">
                      <span className="text-[11px] text-[#64748B] dark:text-[#A1A1AA] block">
                        Massa Magra est.
                      </span>
                      <span className="mt-0.5 font-mono text-base font-bold tabular-nums text-[#0F172A] dark:text-white block">
                        {est.leanMassKg.toFixed(1)}{" "}
                        <span className="text-[11px] font-normal text-[#64748B] dark:text-[#A1A1AA]">
                          kg
                        </span>
                      </span>
                    </div>
                  )}

                  {typeof est.fatMassKg === "number" && (
                    <div className="bg-white dark:bg-[#111114] px-3.5 py-3">
                      <span className="text-[11px] text-[#64748B] dark:text-[#A1A1AA] block">
                        Massa Gorda est.
                      </span>
                      <span className="mt-0.5 font-mono text-base font-bold tabular-nums text-[#0F172A] dark:text-white block">
                        {est.fatMassKg.toFixed(1)}{" "}
                        <span className="text-[11px] font-normal text-[#64748B] dark:text-[#A1A1AA]">
                          kg
                        </span>
                      </span>
                    </div>
                  )}

                  {typeof est.waistToHipRatio === "number" && (
                    <div className="bg-white dark:bg-[#111114] px-3.5 py-3">
                      <span className="text-[11px] text-[#64748B] dark:text-[#A1A1AA] block">
                        Cintura / Quadril
                      </span>
                      <span className="mt-0.5 font-mono text-base font-bold tabular-nums text-[#0F172A] dark:text-white block">
                        {est.waistToHipRatio.toFixed(2)}
                      </span>
                    </div>
                  )}

                  {typeof est.waistToHeightRatio === "number" && (
                    <div className="bg-white dark:bg-[#111114] px-3.5 py-3">
                      <span className="text-[11px] text-[#64748B] dark:text-[#A1A1AA] block">
                        Cintura / Altura
                      </span>
                      <div className="mt-0.5 flex items-baseline gap-1.5">
                        <span className="font-mono text-base font-bold tabular-nums text-[#0F172A] dark:text-white">
                          {est.waistToHeightRatio.toFixed(2)}
                        </span>
                        {est.waistToHeightStatus && (
                          <span
                            className={`text-[11px] font-bold ${
                              est.waistToHeightStatus === "Excelente"
                                ? "text-emerald-600 dark:text-emerald-400"
                                : est.waistToHeightStatus === "Saudável"
                                ? "text-sky-600 dark:text-sky-400"
                                : "text-[#FF6B00]"
                            }`}
                          >
                            {est.waistToHeightStatus}
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  {typeof est.armSymmetryDiffCm === "number" &&
                    typeof est.thighSymmetryDiffCm === "number" && (
                      <div className="bg-white dark:bg-[#111114] px-3.5 py-3">
                        <span className="text-[11px] text-[#64748B] dark:text-[#A1A1AA] block">
                          Simetria (Dir/Esq)
                        </span>
                        <span className="mt-0.5 font-mono text-xs font-bold tabular-nums text-[#0F172A] dark:text-white block leading-snug">
                          Braços Δ{est.armSymmetryDiffCm.toFixed(1)} · Coxas Δ
                          {est.thighSymmetryDiffCm.toFixed(1)}
                        </span>
                      </div>
                    )}
                </div>
              )}

              {aiMeasureError && (
                <div
                  role="alert"
                  className="rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300 flex items-center gap-2"
                >
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{aiMeasureError}</span>
                </div>
              )}

              {/* Interactive 10-Point Circumferences Grid linked to photo traces */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-px rounded-xl overflow-hidden bg-[#E2E8F0] dark:bg-[#26262B] border border-[#E2E8F0] dark:border-[#26262B]">
                {CIRCUMFERENCE_FIELDS.map((field) => {
                  const val = est[field.key];
                  const prevVal = previousBaseline
                    ? previousBaseline[field.key]
                    : undefined;
                  const delta =
                    typeof prevVal === "number" && prevVal > 0
                      ? Number((val - prevVal).toFixed(1))
                      : null;
                  const isGoodDelta =
                    delta !== null && delta !== 0
                      ? field.preferLower
                        ? delta < 0
                        : delta > 0
                      : false;
                  const color = getCircumferenceColor(field.key);
                  const isHighlighted = highlightedKey === field.key;
                  const limits = CIRCUMFERENCE_LIMITS[field.key];

                  if (isEditingAiMeasures) {
                    return (
                      <div
                        key={field.key}
                        className="px-3.5 py-3 flex flex-col justify-between gap-1.5 bg-white dark:bg-[#111114] relative"
                      >
                        <span
                          aria-hidden="true"
                          className="absolute left-0 top-0 bottom-0 w-[3px]"
                          style={{ backgroundColor: color }}
                        />
                        <label
                          htmlFor={`ai-edit-${field.key}`}
                          className="text-[11px] font-semibold text-[#475569] dark:text-[#A1A1AA]"
                        >
                          {field.label}
                        </label>
                        <div className="flex items-center gap-1.5">
                          <input
                            id={`ai-edit-${field.key}`}
                            type="number"
                            step="0.5"
                            min={limits.min}
                            max={limits.max}
                            value={aiMeasureDraft[field.key]}
                            onChange={(e) => {
                              setAiMeasureError(null);
                              setAiMeasureDraft((prev) => ({
                                ...prev,
                                [field.key]: e.target.value,
                              }));
                            }}
                            className="w-full min-h-[38px] rounded-lg bg-[#F8FAFC] dark:bg-[#0B0B0D] border border-[#CBD5E1] dark:border-[#2E2E35] focus:border-[#FF6B00] focus:outline-none px-2.5 font-mono text-sm font-bold tabular-nums text-[#0F172A] dark:text-white"
                          />
                          <span className="text-[11px] font-medium text-[#64748B] dark:text-[#A1A1AA] shrink-0">
                            cm
                          </span>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <button
                      key={field.key}
                      type="button"
                      onMouseEnter={() => {
                        if (activeOverlayCount > 0) setHighlightedKey(field.key);
                      }}
                      onMouseLeave={() => {
                        if (activeOverlayCount > 0) setHighlightedKey(null);
                      }}
                      onClick={() => {
                        if (activeOverlayCount > 0) {
                          setShowTraces(true);
                          setHighlightedKey((prev) =>
                            prev === field.key ? null : field.key
                          );
                        }
                      }}
                      className={`text-left px-3.5 py-3 flex flex-col justify-between gap-1 transition-colors cursor-pointer relative ${
                        isHighlighted
                          ? "bg-[#FFF7ED] dark:bg-[#1E140D]"
                          : "bg-[#F8FAFC] dark:bg-[#0B0B0D] hover:bg-white dark:hover:bg-[#151518]"
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="absolute left-0 top-0 bottom-0 w-[3px]"
                        style={{
                          backgroundColor: color,
                          opacity: isHighlighted ? 1 : 0.6,
                        }}
                      />
                      <span className="text-[11px] font-medium text-[#475569] dark:text-[#A1A1AA]">
                        {field.label}
                      </span>
                      <div className="flex items-baseline justify-between gap-1">
                        <span className="font-mono text-base font-bold tabular-nums text-[#0F172A] dark:text-white">
                          {val.toFixed(1)}
                          <span className="text-[11px] font-normal text-[#64748B] dark:text-[#A1A1AA] ml-0.5">
                            cm
                          </span>
                        </span>
                        {delta !== null && (
                          <span
                            className={`font-mono text-[11px] font-semibold tabular-nums ${
                              delta === 0
                                ? "text-[#64748B] dark:text-[#A1A1AA]"
                                : isGoodDelta
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-[#FF6B00]"
                            }`}
                          >
                            {delta > 0
                              ? `+${delta.toFixed(1)}`
                              : delta.toFixed(1)}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Upgraded 2x2 Editorial Analysis Grid: Visual, Posture, Strengths, Priority Focus */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-6 gap-y-5 pt-2 border-t border-[#E2E8F0] dark:border-[#26262B] text-xs text-[#334155] dark:text-[#D4D4D8] leading-relaxed">
                <div className="space-y-1">
                  <p className="font-bold text-[#0F172A] dark:text-white">
                    Leitura visual e proporções
                  </p>
                  <p>{est.visualSummary}</p>
                </div>

                {est.postureAnalysis && (
                  <div className="space-y-1">
                    <p className="font-bold text-[#0F172A] dark:text-white">
                      Análise postural (ombros, coluna e quadril)
                    </p>
                    <p>{est.postureAnalysis}</p>
                  </div>
                )}

                {est.strengths && est.strengths.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="font-bold text-[#0F172A] dark:text-white">
                      Pontos fortes identificados
                    </p>
                    <ul className="space-y-1">
                      {est.strengths.map((item, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {est.priorityFocus && est.priorityFocus.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="font-bold text-[#0F172A] dark:text-white">
                      Prioridades de foco para a próxima semana
                    </p>
                    <ul className="space-y-1">
                      {est.priorityFocus.map((item, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <Target className="w-3.5 h-3.5 text-[#FF6B00] shrink-0 mt-0.5" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {/* Evolution Comparison + Photo Framing Tip */}
              {(est.evolutionNote || est.photoTip) && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-3 border-t border-[#E2E8F0] dark:border-[#26262B] text-xs text-[#475569] dark:text-[#A1A1AA] leading-relaxed">
                  {est.evolutionNote && (
                    <div>
                      <span className="font-bold text-[#0F172A] dark:text-white">
                        {previousBaseline
                          ? `Evolução vs. ${previousBaseline.sourceLabel}: `
                          : "Evolução: "}
                      </span>
                      <span>{est.evolutionNote}</span>
                    </div>
                  )}
                  {est.photoTip && (
                    <div>
                      <span className="font-bold text-[#0F172A] dark:text-white">
                        Dica para próxima foto:{" "}
                      </span>
                      <span>{est.photoTip}</span>
                    </div>
                  )}
                </div>
              )}

              <p className="text-[11px] text-[#64748B] dark:text-[#A1A1AA]">
                Nota: as medidas e traços sobre a foto são estimativas antropométricas visuais calibradas pela sua altura, peso e fórmula US Navy para acompanhar tendências semanais. Você pode ajustá-las com fita métrica na tabela de medidas abaixo sempre que desejar.
              </p>
            </div>
          )}
        </div>
      ) : null}

      {/* Fullscreen Lightbox Modal with Full Trace Labels & PNG Export */}
      {lightboxAngle && activeRecord?.photos[lightboxAngle] && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Visualizar foto da evolução semanal com traços de circunferência"
          onClick={() => setLightboxAngle(null)}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm p-4 sm:p-6 flex items-center justify-center"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl rounded-2xl bg-[#151518] border border-[#26262B] overflow-hidden shadow-2xl flex flex-col max-h-[92vh]"
          >
            <div className="px-4 py-3 border-b border-[#26262B] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs text-[#D4D4D8]">
                <strong className="text-white font-bold">
                  {activeRecord.weekLabel}
                </strong>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {formatDateBr(
                    activeRecord.photoDates?.[lightboxAngle] || activeRecord.date
                  )}
                </span>
                {activeRecord.weightKg && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums text-[#FF6B00] font-semibold">
                      {activeRecord.weightKg.toFixed(1)} kg
                    </span>
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowIdealShadow((prev) => !prev)}
                  className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                    showIdealShadow
                      ? "bg-emerald-600 text-white"
                      : "bg-white/10 text-[#D4D4D8] hover:bg-white/20"
                  }`}
                >
                  <Target className="w-3.5 h-3.5" />
                  <span>Sombra {showIdealShadow ? "ON" : "OFF"}</span>
                </button>

                <button
                  type="button"
                  onClick={toggleShowTracesAllWeeks}
                  className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                    showTraces
                      ? "bg-[#FF6B00] text-white"
                      : "bg-white/10 text-[#D4D4D8] hover:bg-white/20"
                  }`}
                >
                  {showTraces ? (
                    <Eye className="w-3.5 h-3.5" />
                  ) : (
                    <EyeOff className="w-3.5 h-3.5" />
                  )}
                  <span>Traços {showTraces ? "ON" : "OFF"}</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    updateEdgeConfig({ showEdgeMap: !edgeConfig.showEdgeMap })
                  }
                  className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                    edgeConfig.showEdgeMap
                      ? "bg-sky-600 text-white"
                      : "bg-white/10 text-[#D4D4D8] hover:bg-white/20"
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>Bordas {edgeConfig.showEdgeMap ? "ON" : "OFF"}</span>
                </button>

                <button
                  type="button"
                  disabled={isDownloadingPng}
                  onClick={() => void handleDownloadLightboxPng()}
                  className="min-h-[34px] px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5 text-[#FF6B00]" />
                  <span>{isDownloadingPng ? "Gerando..." : "Baixar PNG"}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setLightboxAngle(null)}
                  aria-label="Fechar visualização"
                  className="min-h-[34px] min-w-[34px] rounded-lg bg-white/10 hover:bg-white/20 text-white inline-flex items-center justify-center transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="bg-black flex-1 min-h-[320px] h-[62vh] max-h-[62vh] w-full overflow-hidden">
              <AnnotatedProgressPhoto
                key={`lightbox_${activeRecord.id}_${lightboxAngle}`}
                src={activeRecord.photos[lightboxAngle]!}
                alt={`Foto ampliada ${lightboxAngle}`}
                traces={getTracesForAngle(activeRecord, lightboxAngle)}
                usingFallbackTraces={isAngleUsingFallback(
                  activeRecord,
                  lightboxAngle
                )}
                showTraces={showTraces}
                idealConfig={buildIdealConfig(
                  lightboxAngle,
                  activeRecord.weightKg
                )}
                aiMeasurements={activeRecord.aiMeasurements}
                edgeConfig={edgeConfig}
                editable={
                  showTraces &&
                  getTracesForAngle(activeRecord, lightboxAngle).length > 0
                }
                onTracesChange={(updated) =>
                  handleUpdateAngleTraces(lightboxAngle, updated)
                }
                highlightedKey={highlightedKey}
                onSelectTrace={(key) =>
                  setHighlightedKey((prev) => (prev === key ? null : key))
                }
                compact={false}
              />
            </div>

            {/* Discrete Edge Sensitivity / Threshold Slider + Manual Calibration Helper inside Lightbox */}
            <div className="px-4 py-2.5 border-t border-[#26262B] bg-[#111114] space-y-2 text-[11px] text-[#D4D4D8]">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="flex items-center gap-2.5 flex-1 min-w-[220px]">
                  <span className="whitespace-nowrap font-semibold text-white">
                    Sensibilidade de Borda / Limiar
                  </span>
                  <input
                    type="range"
                    min={15}
                    max={95}
                    step={1}
                    aria-label="Sensibilidade de Borda e Limiar da máscara verde"
                    value={edgeConfig.sensitivity}
                    onChange={(e) =>
                      updateEdgeConfig({ sensitivity: Number(e.target.value) })
                    }
                    className="w-full accent-[#22C55E] cursor-pointer"
                  />
                  <span className="font-mono font-bold tabular-nums text-emerald-400 w-9 text-right">
                    {edgeConfig.sensitivity}%
                  </span>
                </label>

                <label className="flex items-center gap-2 w-36 shrink-0">
                  <span className="whitespace-nowrap text-[#A1A1AA]">
                    Suaviz.
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={4}
                    step={1}
                    aria-label="Suavização do contorno da máscara"
                    value={edgeConfig.smoothing}
                    onChange={(e) =>
                      updateEdgeConfig({ smoothing: Number(e.target.value) })
                    }
                    className="w-full accent-[#FF6B00] cursor-pointer"
                  />
                  <span className="font-mono font-bold tabular-nums text-[#FF6B00] w-4 text-right">
                    {edgeConfig.smoothing}
                  </span>
                </label>

                {getTracesForAngle(activeRecord, lightboxAngle).some(
                  (t) => t.manual
                ) && (
                  <button
                    type="button"
                    onClick={() => handleResetAngleCalibration(lightboxAngle)}
                    className="min-h-[28px] px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="w-3 h-3 text-[#FF6B00]" />
                    <span>Resetar pontos</span>
                  </button>
                )}
              </div>

              {showTraces &&
                getTracesForAngle(activeRecord, lightboxAngle).length > 0 && (
                  <p className="text-[11px] text-[#A1A1AA]">
                    Arraste as alças circulares nas pontas ou no centro de qualquer linha para encostar exatamente na pele — o valor em cm recalcula em tempo real pela sua altura ({profile.heightCm} cm).
                  </p>
                )}
            </div>

            <div className="px-4 py-3 border-t border-[#26262B] flex items-center justify-center gap-2">
              {PHOTO_ANGLES.map((a) => {
                const hasPhoto = Boolean(activeRecord.photos[a.key]);
                const active = lightboxAngle === a.key;
                return (
                  <button
                    key={a.key}
                    type="button"
                    disabled={!hasPhoto}
                    onClick={() => setLightboxAngle(a.key)}
                    className={`min-h-[36px] px-4 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                      active
                        ? "bg-[#FF6B00] text-white"
                        : "bg-[#1C1C21] text-[#D4D4D8] hover:text-white"
                    }`}
                  >
                    {a.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
