import type { IncomingMessage, ServerResponse } from "node:http";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";

const GEMINI_MODELS = [
  "gemini-3.1-flash-lite",
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
  "gemini-4-hydrogen",
] as const;

const REQUEST_TIMEOUT_MS = 35000;

type CircumferenceKey =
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

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const preParsed = (req as IncomingMessage & { body?: unknown }).body;
  if (preParsed && typeof preParsed === "object") {
    return preParsed as Record<string, unknown>;
  }
  if (typeof preParsed === "string") {
    return JSON.parse(preParsed) as Record<string, unknown>;
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
}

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

function clampMetric(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Number(Math.min(max, Math.max(min, n)).toFixed(1));
}

function normalizeConfidence(val: unknown): "alta" | "media" | "baixa" {
  const s = String(val || "").toLowerCase().trim();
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
      return Number.isFinite(bf) ? Math.min(52, Math.max(10, Number(bf.toFixed(1)))) : null;
    }
    const diff = abdomenCm - neckCm;
    if (diff <= 8) return null;
    const bf = 86.01 * Math.log10(diff) - 70.041 * Math.log10(heightCm) + 36.76;
    return Number.isFinite(bf) ? Math.min(48, Math.max(5, Number(bf.toFixed(1)))) : null;
  } catch {
    return null;
  }
}

function sanitizeTraceList(
  rawList: unknown,
  metrics: Record<CircumferenceKey, number>,
  bodyDetected: boolean
) {
  if (!bodyDetected || !Array.isArray(rawList)) return [];
  const seen = new Set<string>();
  const cleaned: Array<{
    key: CircumferenceKey;
    label: string;
    cm: number;
    x1: number;
    x2: number;
    y: number;
  }> = [];

  for (const item of rawList) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const key = String(rec.key || "").trim();
    if (!VALID_KEYS.has(key) || seen.has(key)) continue;
    const rawX1 = Number(rec.x1);
    const rawX2 = Number(rec.x2);
    const rawY = Number(rec.y);
    if (!Number.isFinite(rawX1) || !Number.isFinite(rawX2) || !Number.isFinite(rawY)) continue;
    const left = Math.max(20, Math.min(960, Math.min(rawX1, rawX2)));
    const right = Math.max(40, Math.min(980, Math.max(rawX1, rawX2)));
    const y = Math.max(40, Math.min(960, rawY));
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

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`MODEL_TIMEOUT: ${label}`)), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

const TRACE_ARRAY_SCHEMA = {
  type: Type.ARRAY,
  items: {
    type: Type.OBJECT,
    properties: {
      key: { type: Type.STRING },
      x1: { type: Type.NUMBER },
      x2: { type: Type.NUMBER },
      y: { type: Type.NUMBER },
    },
    required: ["key", "x1", "x2", "y"],
  },
};

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }

  res.setHeader("Content-Type", "application/json; charset=utf-8");

  if (req.method !== "POST") {
    res.statusCode = 405;
    res.end(JSON.stringify({ error: "Method not allowed" }));
    return;
  }

  let body: {
    photos?: { front?: string; side?: string; back?: string };
    profile?: {
      name?: string;
      sex?: string;
      age?: number;
      heightCm?: number;
      weightKg?: number;
    };
    photoDate?: string;
    previousMeasurements?: Record<string, unknown> | null;
  };

  try {
    body = (await readJsonBody(req)) as typeof body;
  } catch {
    res.statusCode = 400;
    res.end(JSON.stringify({ error: "Corpo da requisição inválido." }));
    return;
  }

  const apiKey = (
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    process.env.API_KEY ||
    ""
  ).trim();
  if (!apiKey) {
    res.statusCode = 503;
    res.end(
      JSON.stringify({
        error: "A IA ainda não está ativada neste ambiente. Configure GEMINI_API_KEY.",
        code: "MISSING_API_KEY",
      })
    );
    return;
  }

  const angleList: { key: "front" | "side" | "back"; label: string; raw?: string }[] = [
    { key: "front", label: "Foto FRENTE (overlayFront)", raw: body.photos?.front },
    { key: "side", label: "Foto LADO (overlaySide)", raw: body.photos?.side },
    { key: "back", label: "Foto COSTAS (overlayBack)", raw: body.photos?.back },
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
      parts.push({ inlineData: { mimeType: parsed.mimeType, data: parsed.data } });
    }
  }

  if (anglesAnalyzed.length === 0) {
    res.statusCode = 400;
    res.end(
      JSON.stringify({
        error: "Envie pelo menos uma foto corporal (Frente, Lado ou Costas) para medir com IA.",
      })
    );
    return;
  }

  const sex = body.profile?.sex === "F" ? "F" : "M";
  const sexLabel = sex === "F" ? "Feminino" : "Masculino";
  const heightCm = Number(body.profile?.heightCm) || 172;
  const weightKg = Number(body.profile?.weightKg) || 75;
  const age = Number(body.profile?.age) || 29;
  const firstName = (body.profile?.name || "Atleta").trim().split(/\s+/)[0] || "Atleta";

  parts.push({
    text: [
      `Você é um avaliador físico especialista em antropometria visual e postura da Personal Nutri Fit.`,
      `Analise as ${anglesAnalyzed.length} foto(s) (${anglesAnalyzed.join(", ")}) usando altura (${heightCm} cm), peso (${weightKg} kg), sexo (${sexLabel}) e idade (${age} anos) de ${firstName} na data ${body.photoDate || "hoje"}.`,
      `1. Defina bodyDetected (true se houver pessoa real na foto). Se true, localize em overlayFront, overlaySide e overlayBack as coordenadas normalizadas (0..1000) x1, x2, y exatas dos traços horizontais de circunferência sobre o contorno do corpo visível (chaves: neckCm, chestCm, waistCm, abdomenCm, hipCm, armRightCm, armLeftCm, thighRightCm, thighLeftCm, calfCm).`,
      `2. Estime as 10 circunferências em cm, % de gordura visual, visualSummary, postureAnalysis, strengths (2-3 itens), priorityFocus (2-3 itens), evolutionNote e photoTip em português do Brasil.`,
      body.previousMeasurements
        ? `Medição anterior: ${JSON.stringify(body.previousMeasurements)}`
        : "Sem medição anterior.",
    ].join("\n"),
  });

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });

  const schema = {
    type: Type.OBJECT,
    properties: {
      bodyDetected: { type: Type.BOOLEAN },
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
      strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
      priorityFocus: { type: Type.ARRAY, items: { type: Type.STRING } },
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
    ],
  };

  let lastErr: unknown = null;
  for (let i = 0; i < GEMINI_MODELS.length; i++) {
    const candidate = GEMINI_MODELS[i];
    try {
      const isGemini3Or4 =
        candidate.startsWith("gemini-4-") || candidate.startsWith("gemini-3");
      const response = await withTimeout(
        ai.models.generateContent({
          model: candidate,
          contents: { parts },
          config: isGemini3Or4
            ? {
                responseMimeType: "application/json",
                responseSchema: schema,
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              }
            : {
                responseMimeType: "application/json",
                responseSchema: schema,
              },
        }),
        REQUEST_TIMEOUT_MS,
        candidate
      );

      const rawText = (response.text || "").trim();
      if (!rawText) throw new Error("EMPTY_MODEL_RESPONSE");

      const cleaned = rawText
        .replace(/^```json\s*/i, "")
        .replace(/^```\s*/i, "")
        .replace(/```$/i, "")
        .trim();
      const parsedJson = JSON.parse(cleaned) as Record<string, unknown>;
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
        navyBf !== null ? Number((aiBf * 0.6 + navyBf * 0.4).toFixed(1)) : aiBf;
      const fatMassKg = Number(((weightKg * calibratedBf) / 100).toFixed(1));
      const leanMassKg = Number(Math.max(20, weightKg - fatMassKg).toFixed(1));
      const waistToHipRatio = Number((metrics.waistCm / Math.max(1, metrics.hipCm)).toFixed(2));
      const waistToHeightRatio = Number((metrics.waistCm / Math.max(1, heightCm)).toFixed(2));
      const waistToHeightStatus =
        waistToHeightRatio < 0.46
          ? "Excelente"
          : waistToHeightRatio <= 0.52
          ? "Saudável"
          : "Atenção";

      const overlays: Record<string, unknown> = {};
      if (anglesAnalyzed.includes("front")) {
        overlays.front = sanitizeTraceList(parsedJson.overlayFront, metrics, bodyDetected);
      }
      if (anglesAnalyzed.includes("side")) {
        overlays.side = sanitizeTraceList(parsedJson.overlaySide, metrics, bodyDetected);
      }
      if (anglesAnalyzed.includes("back")) {
        overlays.back = sanitizeTraceList(parsedJson.overlayBack, metrics, bodyDetected);
      }

      res.statusCode = 200;
      res.end(
        JSON.stringify({
          bodyDetected,
          ...metrics,
          estimatedBodyFatPct: calibratedBf,
          leanMassKg,
          fatMassKg,
          waistToHipRatio,
          waistToHeightRatio,
          waistToHeightStatus,
          armSymmetryDiffCm: Number(Math.abs(metrics.armRightCm - metrics.armLeftCm).toFixed(1)),
          thighSymmetryDiffCm: Number(
            Math.abs(metrics.thighRightCm - metrics.thighLeftCm).toFixed(1)
          ),
          confidence: bodyDetected ? normalizeConfidence(parsedJson.confidence) : "baixa",
          visualSummary:
            typeof parsedJson.visualSummary === "string" && parsedJson.visualSummary.trim()
              ? parsedJson.visualSummary.trim()
              : "Análise visual concluída com base nas fotos e dados corporais.",
          postureAnalysis:
            typeof parsedJson.postureAnalysis === "string" && parsedJson.postureAnalysis.trim()
              ? parsedJson.postureAnalysis.trim()
              : "Mantenha postura neutra nas próximas fotos para acompanhar alinhamento postural.",
          strengths: sanitizeStringArray(parsedJson.strengths, [
            "Acompanhamento visual estruturado iniciado com sucesso.",
          ]),
          priorityFocus: sanitizeStringArray(parsedJson.priorityFocus, [
            "Manter regularidade nos treinos e monitorar evolução semanal das circunferências.",
          ]),
          evolutionNote:
            typeof parsedJson.evolutionNote === "string" && parsedJson.evolutionNote.trim()
              ? parsedJson.evolutionNote.trim()
              : "Salve estas medidas com a data de hoje para acompanhar sua evolução.",
          photoTip:
            typeof parsedJson.photoTip === "string" && parsedJson.photoTip.trim()
              ? parsedJson.photoTip.trim()
              : "Mantenha a mesma iluminação e distância do espelho nas próximas semanas.",
          overlays,
          anglesAnalyzed,
          model: candidate,
        })
      );
      return;
    } catch (err) {
      lastErr = err;
      if (i < GEMINI_MODELS.length - 1) {
        console.warn("[Bianco Fit Body Measurements Fallback Retry]", {
          model: candidate,
          nextModel: GEMINI_MODELS[i + 1],
          rawMessage: err instanceof Error ? err.message : String(err),
        });
        continue;
      }
    }
  }

  console.error("[Bianco Fit Body Measurements API Error]", lastErr);
  res.statusCode = 500;
  res.end(
    JSON.stringify({
      error:
        "Não foi possível estimar as medidas pelas fotos agora. Tente novamente em instantes.",
    })
  );
}
