import { Type } from "@google/genai";
import { generateWithFallback } from "./gemini.ts";

export type CircumferenceKey =
  | "neckCm"
  | "chestCm"
  | "waistCm"
  | "abdomenCm"
  | "hipCm"
  | "armRightCm"
  | "armLeftCm"
  | "thighRightCm"
  | "thighLeftCm"
  | "calfCm";

export interface CircumferenceTraceLine {
  key: CircumferenceKey;
  label: string;
  cm: number;
  x1: number; // 0..1000 normalized X start on image
  x2: number; // 0..1000 normalized X end on image
  y: number; // 0..1000 normalized Y position on image
}

export interface PhotoTraceOverlays {
  front?: CircumferenceTraceLine[];
  side?: CircumferenceTraceLine[];
  back?: CircumferenceTraceLine[];
}

export interface BodyMeasurementPhotoInput {
  front?: string;
  side?: string;
  back?: string;
}

export interface BodyMeasurementProfileInput {
  name?: string;
  sex?: string;
  age?: number;
  heightCm?: number;
  weightKg?: number;
}

export interface PreviousBodyMeasurementInput {
  date?: string;
  weightKg?: number;
  neckCm?: number;
  chestCm?: number;
  waistCm?: number;
  abdomenCm?: number;
  hipCm?: number;
  armRightCm?: number;
  armLeftCm?: number;
  thighRightCm?: number;
  thighLeftCm?: number;
  calfCm?: number;
}

export interface BodyMeasurementsAiResponse {
  bodyDetected: boolean;
  neckCm: number;
  chestCm: number;
  waistCm: number;
  abdomenCm: number;
  hipCm: number;
  armRightCm: number;
  armLeftCm: number;
  thighRightCm: number;
  thighLeftCm: number;
  calfCm: number;
  estimatedBodyFatPct: number;
  leanMassKg: number;
  fatMassKg: number;
  waistToHipRatio: number;
  waistToHeightRatio: number;
  waistToHeightStatus: "Excelente" | "Saudável" | "Atenção";
  armSymmetryDiffCm: number;
  thighSymmetryDiffCm: number;
  confidence: "alta" | "media" | "baixa";
  visualSummary: string;
  postureAnalysis: string;
  strengths: string[];
  priorityFocus: string[];
  evolutionNote: string;
  photoTip: string;
  overlays: PhotoTraceOverlays;
  anglesAnalyzed: ("front" | "side" | "back")[];
  model?: string;
}

const KEY_LABELS: Record<CircumferenceKey, string> = {
  neckCm: "Pescoço",
  chestCm: "Peito",
  waistCm: "Cintura",
  abdomenCm: "Barriga",
  hipCm: "Quadril",
  armRightCm: "Braço D",
  armLeftCm: "Braço E",
  thighRightCm: "Coxa D",
  thighLeftCm: "Coxa E",
  calfCm: "Panturrilha",
};

const VALID_KEYS = new Set<string>(Object.keys(KEY_LABELS));

function parseDataUrl(
  dataUrl?: string
): { mimeType: string; data: string } | null {
  if (!dataUrl || typeof dataUrl !== "string") return null;
  const match = dataUrl
    .trim()
    .match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) return null;
  const mimeType = match[1].toLowerCase();
  const data = match[2].replace(/\s+/g, "");
  if (!data || data.length < 100) return null;
  return { mimeType, data };
}

function clampMetric(
  value: unknown,
  min: number,
  max: number,
  fallback: number
): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  const clamped = Math.min(max, Math.max(min, n));
  return Number(clamped.toFixed(1));
}

function normalizeConfidence(val: unknown): "alta" | "media" | "baixa" {
  const s = String(val || "")
    .toLowerCase()
    .trim();
  if (s === "alta" || s === "high") return "alta";
  if (s === "baixa" || s === "low") return "baixa";
  return "media";
}

function sanitizeStringArray(val: unknown, fallback: string[]): string[] {
  if (!Array.isArray(val)) return fallback;
  const cleaned = val
    .map((v) => (typeof v === "string" ? v.trim() : ""))
    .filter((v) => v.length > 0)
    .slice(0, 4);
  return cleaned.length > 0 ? cleaned : fallback;
}

/**
 * Computes US Navy circumference body fat % to cross-calibrate visual AI estimate
 * and avoid unrealistic jumps.
 */
function computeUsNavyBodyFatPct(params: {
  sex: string;
  heightCm: number;
  neckCm: number;
  abdomenCm: number;
  waistCm: number;
  hipCm: number;
}): number | null {
  const { sex, heightCm, neckCm, abdomenCm, waistCm, hipCm } = params;
  if (heightCm < 120 || heightCm > 230 || neckCm < 24) return null;

  try {
    if (sex === "F") {
      const sum = waistCm + hipCm - neckCm;
      if (sum <= 10) return null;
      const bf =
        163.205 * Math.log10(sum) - 97.684 * Math.log10(heightCm) - 78.387;
      if (!Number.isFinite(bf)) return null;
      return Math.min(52, Math.max(10, Number(bf.toFixed(1))));
    } else {
      const diff = abdomenCm - neckCm;
      if (diff <= 8) return null;
      const bf =
        86.01 * Math.log10(diff) - 70.041 * Math.log10(heightCm) + 36.76;
      if (!Number.isFinite(bf)) return null;
      return Math.min(48, Math.max(5, Number(bf.toFixed(1))));
    }
  } catch {
    return null;
  }
}

function sanitizeTraceList(
  rawList: unknown,
  metrics: Record<CircumferenceKey, number>,
  bodyDetected: boolean
): CircumferenceTraceLine[] {
  if (!bodyDetected || !Array.isArray(rawList)) return [];
  const seen = new Set<string>();
  const cleaned: CircumferenceTraceLine[] = [];

  for (const item of rawList) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const key = String(rec.key || "").trim();
    if (!VALID_KEYS.has(key) || seen.has(key)) continue;

    const rawX1 = Number(rec.x1);
    const rawX2 = Number(rec.x2);
    const rawY = Number(rec.y);
    if (
      !Number.isFinite(rawX1) ||
      !Number.isFinite(rawX2) ||
      !Number.isFinite(rawY)
    ) {
      continue;
    }

    const left = Math.max(20, Math.min(960, Math.min(rawX1, rawX2)));
    const right = Math.max(40, Math.min(980, Math.max(rawX1, rawX2)));
    const y = Math.max(40, Math.min(960, rawY));

    // Must have meaningful horizontal width (>= 25 / 1000 = 2.5% of image width)
    if (right - left < 25) continue;

    seen.add(key);
    const typedKey = key as CircumferenceKey;
    cleaned.push({
      key: typedKey,
      label: KEY_LABELS[typedKey],
      cm: metrics[typedKey],
      x1: Math.round(left),
      x2: Math.round(right),
      y: Math.round(y),
    });
  }

  return cleaned.sort((a, b) => a.y - b.y);
}

const TRACE_ARRAY_SCHEMA = {
  type: Type.ARRAY,
  description:
    "Lista de traços horizontais de circunferência localizados diretamente sobre o corpo nesta foto (escala normalizada 0 a 1000 para X e Y).",
  items: {
    type: Type.OBJECT,
    properties: {
      key: {
        type: Type.STRING,
        description:
          "Chave exata da circunferência: neckCm, chestCm, waistCm, abdomenCm, hipCm, armRightCm, armLeftCm, thighRightCm, thighLeftCm ou calfCm",
      },
      x1: {
        type: Type.NUMBER,
        description:
          "Borda esquerda exata do contorno corporal nessa região (0 = borda esquerda da foto, 1000 = borda direita)",
      },
      x2: {
        type: Type.NUMBER,
        description:
          "Borda direita exata do contorno corporal nessa região (0 a 1000, sempre maior que x1)",
      },
      y: {
        type: Type.NUMBER,
        description:
          "Altura vertical exata da circunferência no corpo (0 = topo da foto, 1000 = base da foto)",
      },
    },
    required: ["key", "x1", "x2", "y"],
  },
};

export async function analyzeBodyMeasurementsFromPhotos(params: {
  photos: BodyMeasurementPhotoInput;
  profile?: BodyMeasurementProfileInput;
  photoDate?: string;
  previousMeasurements?: PreviousBodyMeasurementInput | null;
}): Promise<BodyMeasurementsAiResponse> {
  const angleList: {
    key: "front" | "side" | "back";
    label: string;
    raw?: string;
  }[] = [
    {
      key: "front",
      label: "Foto FRENTE (chave overlay: front)",
      raw: params.photos?.front,
    },
    {
      key: "side",
      label: "Foto LADO (chave overlay: side)",
      raw: params.photos?.side,
    },
    {
      key: "back",
      label: "Foto COSTAS (chave overlay: back)",
      raw: params.photos?.back,
    },
  ];

  const parts: Array<
    | { text: string }
    | { inlineData: { mimeType: string; data: string } }
  > = [];
  const anglesAnalyzed: ("front" | "side" | "back")[] = [];

  for (const item of angleList) {
    const parsed = parseDataUrl(item.raw);
    if (parsed) {
      anglesAnalyzed.push(item.key);
      parts.push({ text: item.label });
      parts.push({
        inlineData: {
          mimeType: parsed.mimeType,
          data: parsed.data,
        },
      });
    }
  }

  if (anglesAnalyzed.length === 0) {
    throw new Error("NO_VALID_PHOTOS");
  }

  const sex = params.profile?.sex === "F" ? "F" : "M";
  const sexLabel = sex === "F" ? "Feminino" : "Masculino";
  const heightCm = Number(params.profile?.heightCm) || 172;
  const weightKg = Number(params.profile?.weightKg) || 75;
  const age = Number(params.profile?.age) || 29;
  const firstName =
    (params.profile?.name || "Atleta").trim().split(/\s+/)[0] || "Atleta";

  const prev = params.previousMeasurements;
  const prevSummary = prev
    ? [
        prev.date ? `Data anterior: ${prev.date}` : "",
        prev.weightKg ? `Peso: ${prev.weightKg}kg` : "",
        prev.chestCm ? `Peito: ${prev.chestCm}cm` : "",
        prev.waistCm ? `Cintura: ${prev.waistCm}cm` : "",
        prev.abdomenCm ? `Barriga/Abdômen: ${prev.abdomenCm}cm` : "",
        prev.hipCm ? `Quadril: ${prev.hipCm}cm` : "",
        prev.armRightCm ? `Braço D: ${prev.armRightCm}cm` : "",
        prev.thighRightCm ? `Coxa D: ${prev.thighRightCm}cm` : "",
        prev.calfCm ? `Panturrilha: ${prev.calfCm}cm` : "",
      ]
        .filter(Boolean)
        .join(" | ")
    : "Nenhuma medição anterior registrada.";

  const promptText = [
    `Você é um avaliador físico especialista em antropometria visual, composição corporal e avaliação postural da plataforma Personal Nutri Fit.`,
    `Analise cuidadosamente as ${anglesAnalyzed.length} foto(s) corporais enviadas (${anglesAnalyzed.join(", ")}) junto com a escala real de altura (${heightCm} cm) e peso (${weightKg} kg) de ${firstName}.`,
    "",
    "DADOS BIOMÉTRICOS DE CALIBRAÇÃO:",
    `- Aluno: ${firstName} | Sexo: ${sexLabel} | Idade: ${age} anos`,
    `- Altura real (escala vertical): ${heightCm} cm | Peso na data: ${weightKg} kg`,
    `- Data das fotos: ${params.photoDate || "Hoje"}`,
    `- Histórico anterior para comparação: ${prevSummary}`,
    "",
    "TAREFA 1 — MEDIÇÃO HORIZONTAL DIRETA NA FOTO (TRAÇOS HORIZONTAIS 100% EM CIMA DO CORPO — CRÍTICO):",
    "- Primeiro, verifique se existe uma pessoa real visível na(s) imagem(ns) e preencha bodyDetected (true/false).",
    "- Se bodyDetected = true, para CADA foto enviada (overlayFront para FRENTE, overlaySide para LADO, overlayBack para COSTAS), você DEVE medir a largura HORIZONTAL REAL da pessoa em pixels normalizados de 0 a 1000 (x=0 borda esquerda da foto, x=1000 borda direita, y=0 topo, y=1000 base):",
    "  * REGRA ABSOLUTA DE PRECISÃO: Cada traço é uma LINHA HORIZONTAL RETA medindo a largura real do corpo naquela foto. A pessoa frequentemente está deslocada para esquerda ou direita (NÃO centralizada em 500). NUNCA chute coordenadas genéricas ao redor de 500 — meça exatamente onde começa a borda esquerda da pele/roupa (x1) e onde termina a borda direita da pele/roupa (x2) na altura y.",
    "  * Em overlayFront (linhas horizontais de borda a borda do corpo): neckCm (pescoço), chestCm (tórax abaixo das axilas, sem incluir os braços), waistCm (cintura), abdomenCm (barriga na linha do umbigo, de borda esquerda a borda direita reais), hipCm (maior largura horizontal do quadril/bermuda), armRightCm (largura horizontal do braço à esquerda na foto), armLeftCm (largura horizontal do braço à direita na foto), thighRightCm (coxa esquerda na foto: x1 borda externa até x2 borda interna), thighLeftCm (coxa direita na foto: x1 borda interna até x2 borda externa) e calfCm (panturrilha mais visível).",
    "  * Em overlaySide (perfil lateral — linhas horizontais da frente até as costas): neckCm, chestCm (do peito frontal até a linha das costas), waistCm (frente até lombar), abdomenCm (da ponta mais projetada da barriga até a borda traseira da lombar), hipCm (frente do quadril até a ponta do glúteo), thighRightCm (largura horizontal lateral da coxa) e calfCm (largura horizontal lateral da panturrilha).",
    "  * Em overlayBack (costas — linhas horizontais de borda a borda): neckCm, chestCm (largura dorsal sem braços), waistCm, hipCm (largura dos glúteos), thighRightCm (coxa esquerda na foto), thighLeftCm (coxa direita na foto) e calfCm.",
    "- Para ângulos que NÃO foram enviados, retorne array vazio []. Se bodyDetected = false, retorne arrays vazios para overlayFront, overlaySide e overlayBack.",
    "",
    "TAREFA 2 — ANÁLISE ANTROPOMÉTRICA E POSTURAL COMPLETA:",
    "1. Estime TODAS as 10 circunferências em cm (1 casa decimal) coerentes entre si, com a altura/peso e com as proporções reais vistas nas fotos (ex.: largura frontal + profundidade lateral da barriga/tórax/quadril).",
    "2. Estime estimatedBodyFatPct coerente com definição abdominal, cintura, ombros e braços visíveis.",
    "3. Escreva em português do Brasil, de forma técnica, clara e motivadora (sem citar medicamentos):",
    "   - visualSummary: diagnóstico objetivo da composição corporal e proporções atuais (2–3 frases).",
    "   - postureAnalysis: análise postural prática (alinhamento de ombros, cabeça, curvatura lombar/pelve e simetria de tronco/pernas).",
    "   - strengths: lista de 2 a 3 pontos fortes reais identificados.",
    "   - priorityFocus: lista de 2 a 3 prioridades práticas de treino/nutrição baseadas nas medidas e proporções vistas.",
    "   - evolutionNote: comparação objetiva com o registro anterior (ou ponto de partida).",
    "   - photoTip: dica rápida para melhorar ainda mais a precisão das próximas fotos.",
  ].join("\n");

  parts.push({ text: promptText });

  const { response, model } = await generateWithFallback({
    timeoutMs: 35000,
    contents: { parts },
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          bodyDetected: {
            type: Type.BOOLEAN,
            description:
              "true se um corpo humano real aparece nas fotos, false se a foto não contém pessoa",
          },
          neckCm: { type: Type.NUMBER },
          chestCm: { type: Type.NUMBER },
          waistCm: { type: Type.NUMBER },
          abdomenCm: { type: Type.NUMBER },
          hipCm: { type: Type.NUMBER },
          armRightCm: { type: Type.NUMBER },
          armLeftCm: { type: Type.NUMBER },
          thighRightCm: { type: Type.NUMBER },
          thighLeftCm: { type: Type.NUMBER },
          calfCm: { type: Type.NUMBER },
          estimatedBodyFatPct: { type: Type.NUMBER },
          confidence: { type: Type.STRING },
          visualSummary: { type: Type.STRING },
          postureAnalysis: { type: Type.STRING },
          strengths: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          priorityFocus: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          evolutionNote: { type: Type.STRING },
          photoTip: { type: Type.STRING },
          overlayFront: TRACE_ARRAY_SCHEMA,
          overlaySide: TRACE_ARRAY_SCHEMA,
          overlayBack: TRACE_ARRAY_SCHEMA,
        },
        required: [
          "bodyDetected",
          "neckCm",
          "chestCm",
          "waistCm",
          "abdomenCm",
          "hipCm",
          "armRightCm",
          "armLeftCm",
          "thighRightCm",
          "thighLeftCm",
          "calfCm",
          "estimatedBodyFatPct",
          "confidence",
          "visualSummary",
          "postureAnalysis",
          "strengths",
          "priorityFocus",
          "evolutionNote",
          "photoTip",
          "overlayFront",
          "overlaySide",
          "overlayBack",
        ],
      },
    },
  });

  const rawText = (response.text || "").trim();
  if (!rawText) {
    throw new Error("EMPTY_MODEL_RESPONSE");
  }

  let parsedJson: Record<string, unknown>;
  try {
    const cleaned = rawText
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/```$/i, "")
      .trim();
    parsedJson = JSON.parse(cleaned) as Record<string, unknown>;
  } catch {
    throw new Error("INVALID_JSON_MODEL_RESPONSE");
  }

  const bodyDetected = Boolean(parsedJson.bodyDetected);

  const metrics: Record<CircumferenceKey, number> = {
    neckCm: clampMetric(parsedJson.neckCm, 25, 65, 37),
    chestCm: clampMetric(parsedJson.chestCm, 60, 180, 98),
    waistCm: clampMetric(parsedJson.waistCm, 45, 180, 82),
    abdomenCm: clampMetric(parsedJson.abdomenCm, 45, 190, 86),
    hipCm: clampMetric(parsedJson.hipCm, 65, 180, 98),
    armRightCm: clampMetric(parsedJson.armRightCm, 18, 70, 34),
    armLeftCm: clampMetric(parsedJson.armLeftCm, 18, 70, 33.8),
    thighRightCm: clampMetric(parsedJson.thighRightCm, 32, 110, 56),
    thighLeftCm: clampMetric(parsedJson.thighLeftCm, 32, 110, 55.8),
    calfCm: clampMetric(parsedJson.calfCm, 22, 65, 37),
  };

  // Blend AI visual body fat with US Navy circumference equation for reliable calibration
  const aiBf = clampMetric(parsedJson.estimatedBodyFatPct, 5, 55, 18);
  const navyBf = computeUsNavyBodyFatPct({
    sex,
    heightCm,
    neckCm: metrics.neckCm,
    abdomenCm: metrics.abdomenCm,
    waistCm: metrics.waistCm,
    hipCm: metrics.hipCm,
  });
  const calibratedBf =
    navyBf !== null
      ? Number((aiBf * 0.6 + navyBf * 0.4).toFixed(1))
      : aiBf;

  const fatMassKg = Number(((weightKg * calibratedBf) / 100).toFixed(1));
  const leanMassKg = Number(Math.max(20, weightKg - fatMassKg).toFixed(1));

  const waistToHipRatio = Number(
    (metrics.waistCm / Math.max(1, metrics.hipCm)).toFixed(2)
  );
  const waistToHeightRatio = Number(
    (metrics.waistCm / Math.max(1, heightCm)).toFixed(2)
  );
  const waistToHeightStatus: "Excelente" | "Saudável" | "Atenção" =
    waistToHeightRatio < 0.46
      ? "Excelente"
      : waistToHeightRatio <= 0.52
      ? "Saudável"
      : "Atenção";

  const armSymmetryDiffCm = Number(
    Math.abs(metrics.armRightCm - metrics.armLeftCm).toFixed(1)
  );
  const thighSymmetryDiffCm = Number(
    Math.abs(metrics.thighRightCm - metrics.thighLeftCm).toFixed(1)
  );

  const overlays: PhotoTraceOverlays = {};
  if (anglesAnalyzed.includes("front")) {
    overlays.front = sanitizeTraceList(
      parsedJson.overlayFront,
      metrics,
      bodyDetected
    );
  }
  if (anglesAnalyzed.includes("side")) {
    overlays.side = sanitizeTraceList(
      parsedJson.overlaySide,
      metrics,
      bodyDetected
    );
  }
  if (anglesAnalyzed.includes("back")) {
    overlays.back = sanitizeTraceList(
      parsedJson.overlayBack,
      metrics,
      bodyDetected
    );
  }

  return {
    bodyDetected,
    ...metrics,
    estimatedBodyFatPct: calibratedBf,
    leanMassKg,
    fatMassKg,
    waistToHipRatio,
    waistToHeightRatio,
    waistToHeightStatus,
    armSymmetryDiffCm,
    thighSymmetryDiffCm,
    confidence: bodyDetected ? normalizeConfidence(parsedJson.confidence) : "baixa",
    visualSummary:
      typeof parsedJson.visualSummary === "string" &&
      parsedJson.visualSummary.trim()
        ? parsedJson.visualSummary.trim()
        : "Análise visual concluída com base nas fotos e nos seus dados de altura e peso.",
    postureAnalysis:
      typeof parsedJson.postureAnalysis === "string" &&
      parsedJson.postureAnalysis.trim()
        ? parsedJson.postureAnalysis.trim()
        : "Mantenha postura neutra de frente, lado e costas para acompanhar o alinhamento de ombros, coluna e quadril.",
    strengths: sanitizeStringArray(parsedJson.strengths, [
      "Registro fotográfico padronizado iniciado para acompanhar a evolução real.",
    ]),
    priorityFocus: sanitizeStringArray(parsedJson.priorityFocus, [
      "Manter constância nos treinos semanais e acompanhar a redução gradual de abdômen/cintura.",
    ]),
    evolutionNote:
      typeof parsedJson.evolutionNote === "string" &&
      parsedJson.evolutionNote.trim()
        ? parsedJson.evolutionNote.trim()
        : "Salve estas medidas com a data de hoje para comparar a evolução semana a semana.",
    photoTip:
      typeof parsedJson.photoTip === "string" && parsedJson.photoTip.trim()
        ? parsedJson.photoTip.trim()
        : "Mantenha a mesma distância do espelho, corpo inteiro no quadro e boa iluminação frontal.",
    overlays,
    anglesAnalyzed,
    model,
  };
}
