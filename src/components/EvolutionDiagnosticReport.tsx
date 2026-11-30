import React, { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Dumbbell,
  Ruler,
  Scale,
  Target,
  TrendingUp,
} from "lucide-react";
import { EXERCISES, MUSCLE_GROUPS } from "../data/exercises";
import {
  BiancoAppState,
  MetabolicResult,
  TabId,
} from "../types";
import {
  loadWeeklyPhotoRecords,
  WeeklyPhotoRecord,
} from "../utils/weeklyPhotoStorage";

interface EvolutionDiagnosticReportProps {
  state: BiancoAppState;
  metabolism: MetabolicResult;
  streakDays: number;
  onNavigateTab: (tab: TabId) => void;
}

interface DiagnosticItem {
  id: string;
  title: string;
  detail: string;
  metric?: string;
}

interface ImprovementAction {
  id: string;
  priority: "Alta" | "Média" | "Contínua";
  title: string;
  detail: string;
  ctaTab?: TabId;
  ctaLabel?: string;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function normalizeText(raw: string): string {
  return (raw || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function getIsoDaysAgo(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function daysBetweenIso(isoA: string, isoB: string): number {
  const a = new Date(`${isoA}T12:00:00`);
  const b = new Date(`${isoB}T12:00:00`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return 0;
  return Math.max(0, Math.round((b.getTime() - a.getTime()) / 86400000));
}

function formatDateBr(iso?: string): string {
  if (!iso) return "—";
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function resolveGoalDirection(
  primaryGoal: string,
  currentKg: number,
  targetKg: number
): "lose" | "gain" | "recomp" {
  const delta = targetKg - currentKg;
  const g = normalizeText(primaryGoal);
  if (
    delta <= -0.8 ||
    (Math.abs(delta) < 0.8 &&
      (g.includes("perder") ||
        g.includes("emagrec") ||
        g.includes("secar") ||
        g.includes("gordura") ||
        g.includes("barriga")))
  ) {
    return "lose";
  }
  if (
    delta >= 0.8 ||
    (Math.abs(delta) < 0.8 &&
      (g.includes("ganhar") ||
        g.includes("massa") ||
        g.includes("hipertrofia") ||
        g.includes("volume")))
  ) {
    return "gain";
  }
  return "recomp";
}

interface UnifiedMeasureSnapshot {
  date: string;
  weightKg?: number;
  waistCm?: number;
  abdomenCm?: number;
  chestCm?: number;
  hipCm?: number;
  armRightCm?: number;
  armLeftCm?: number;
  thighRightCm?: number;
  thighLeftCm?: number;
  calfCm?: number;
}

export const EvolutionDiagnosticReport: React.FC<
  EvolutionDiagnosticReportProps
> = ({ state, metabolism, streakDays, onNavigateTab }) => {
  const [photoRecords, setPhotoRecords] = useState<WeeklyPhotoRecord[]>([]);
  const [expanded, setExpanded] = useState(true);

  useEffect(() => {
    let active = true;
    void loadWeeklyPhotoRecords()
      .then((loaded) => {
        if (active) setPhotoRecords(loaded);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [state.measurements.length, state.workoutHistory.length]);

  const report = useMemo(() => {
    const todayIso = getIsoDaysAgo(0);
    const cutoff7d = getIsoDaysAgo(6);
    const cutoff14d = getIsoDaysAgo(13);
    const cutoff28d = getIsoDaysAgo(27);

    // 1. Consolidate body measurement records + AI photo measurement snapshots by date
    const snapshotMap = new Map<string, UnifiedMeasureSnapshot>();
    const sortedMeasurements = [...state.measurements].sort((a, b) =>
      a.date.localeCompare(b.date)
    );

    for (const m of sortedMeasurements) {
      snapshotMap.set(m.date, {
        date: m.date,
        weightKg: m.weightKg,
        waistCm: m.waistCm,
        abdomenCm: m.abdomenCm,
        chestCm: m.chestCm,
        hipCm: m.hipCm,
        armRightCm: m.armRightCm ?? m.armCm,
        armLeftCm: m.armLeftCm,
        thighRightCm: m.thighRightCm ?? m.thighCm,
        thighLeftCm: m.thighLeftCm,
        calfCm: m.calfCm,
      });
    }

    for (const rec of photoRecords) {
      const ai = rec.aiMeasurements;
      const existing = snapshotMap.get(rec.date) || { date: rec.date };
      snapshotMap.set(rec.date, {
        ...existing,
        weightKg: existing.weightKg ?? rec.weightKg,
        waistCm: existing.waistCm ?? ai?.waistCm,
        abdomenCm: existing.abdomenCm ?? ai?.abdomenCm,
        chestCm: existing.chestCm ?? ai?.chestCm,
        hipCm: existing.hipCm ?? ai?.hipCm,
        armRightCm: existing.armRightCm ?? ai?.armRightCm,
        armLeftCm: existing.armLeftCm ?? ai?.armLeftCm,
        thighRightCm: existing.thighRightCm ?? ai?.thighRightCm,
        thighLeftCm: existing.thighLeftCm ?? ai?.thighLeftCm,
        calfCm: existing.calfCm ?? ai?.calfCm,
      });
    }

    const snapshots = Array.from(snapshotMap.values()).sort((a, b) =>
      a.date.localeCompare(b.date)
    );

    const weightEntries = snapshots.filter(
      (s): s is UnifiedMeasureSnapshot & { weightKg: number } =>
        typeof s.weightKg === "number" && Number.isFinite(s.weightKg)
    );

    const firstWeight = weightEntries[0]?.weightKg ?? state.profile.weightKg;
    const latestWeight =
      weightEntries[weightEntries.length - 1]?.weightKg ??
      state.profile.weightKg;
    const targetWeight = state.profile.targetWeightKg;
    const goalDir = resolveGoalDirection(
      state.goals.primary,
      latestWeight,
      targetWeight
    );

    const totalWeightDelta =
      weightEntries.length >= 2
        ? Number((latestWeight - firstWeight).toFixed(1))
        : null;
    const weightSpanDays =
      weightEntries.length >= 2
        ? Math.max(
            1,
            daysBetweenIso(
              weightEntries[0].date,
              weightEntries[weightEntries.length - 1].date
            )
          )
        : 0;
    const weeklyWeightRate =
      totalWeightDelta !== null && weightSpanDays >= 4
        ? Number(((totalWeightDelta / weightSpanDays) * 7).toFixed(2))
        : null;
    const remainingToGoal = Number((targetWeight - latestWeight).toFixed(1));

    // Circumference comparisons (earliest vs latest available for each metric)
    const getSeriesDelta = (
      selector: (s: UnifiedMeasureSnapshot) => number | undefined
    ) => {
      const valid = snapshots
        .map((s) => ({ date: s.date, val: selector(s) }))
        .filter(
          (x): x is { date: string; val: number } =>
            typeof x.val === "number" && Number.isFinite(x.val) && x.val > 0
        );
      if (valid.length === 0) return null;
      const first = valid[0];
      const latest = valid[valid.length - 1];
      return {
        first: first.val,
        latest: latest.val,
        count: valid.length,
        delta:
          valid.length >= 2
            ? Number((latest.val - first.val).toFixed(1))
            : null,
        latestDate: latest.date,
      };
    };

    const waistStat = getSeriesDelta((s) => s.waistCm);
    const abdomenStat = getSeriesDelta((s) => s.abdomenCm);
    const chestStat = getSeriesDelta((s) => s.chestCm);
    const hipStat = getSeriesDelta((s) => s.hipCm);
    const armRStat = getSeriesDelta((s) => s.armRightCm);
    const armLStat = getSeriesDelta((s) => s.armLeftCm);
    const thighRStat = getSeriesDelta((s) => s.thighRightCm);
    const thighLStat = getSeriesDelta((s) => s.thighLeftCm);

    const waistToHeight =
      waistStat && state.profile.heightCm > 0
        ? Number((waistStat.latest / state.profile.heightCm).toFixed(2))
        : null;
    const armAsymmetry =
      armRStat && armLStat
        ? Number(Math.abs(armRStat.latest - armLStat.latest).toFixed(1))
        : null;
    const thighAsymmetry =
      thighRStat && thighLStat
        ? Number(Math.abs(thighRStat.latest - thighLStat.latest).toFixed(1))
        : null;

    // 2. Workout frequency, volume trend, load progression & muscle balance
    const workouts7d = state.workoutHistory.filter((w) => w.date >= cutoff7d);
    const workoutsPrev7d = state.workoutHistory.filter(
      (w) => w.date >= cutoff14d && w.date < cutoff7d
    );
    const workouts14d = state.workoutHistory.filter((w) => w.date >= cutoff14d);
    const workouts28d = state.workoutHistory.filter((w) => w.date >= cutoff28d);

    const targetWeeklyFreq = Math.max(1, state.profile.weeklyFrequency || 4);
    const adherence7dPct = Math.min(
      100,
      Math.round((workouts7d.length / targetWeeklyFreq) * 100)
    );
    const adherence28dPct = Math.min(
      100,
      Math.round((workouts28d.length / (targetWeeklyFreq * 4)) * 100)
    );

    const vol7d = workouts7d.reduce(
      (sum, w) => sum + Math.max(0, Math.round(w.totalVolumeKg || 0)),
      0
    );
    const volPrev7d = workoutsPrev7d.reduce(
      (sum, w) => sum + Math.max(0, Math.round(w.totalVolumeKg || 0)),
      0
    );
    const volDeltaPct =
      volPrev7d > 0 ? Math.round(((vol7d - volPrev7d) / volPrev7d) * 100) : null;

    // Progressive overload analysis
    const exerciseMap = new Map(EXERCISES.map((ex) => [ex.id, ex]));
    const progressedExercises: Array<{
      name: string;
      weightKg: number;
      deltaKg: number;
    }> = [];
    let loggedExercisesCount = 0;

    for (const [id, log] of Object.entries(state.exerciseLogs)) {
      if (!log || typeof log.weightKg !== "number" || log.weightKg <= 0) continue;
      loggedExercisesCount++;
      const last =
        typeof log.lastWeightKg === "number" && log.lastWeightKg > 0
          ? log.lastWeightKg
          : log.weightKg;
      const delta = Number((log.weightKg - last).toFixed(1));
      if (delta > 0) {
        progressedExercises.push({
          name: exerciseMap.get(id)?.name || id.replace(/_/g, " "),
          weightKg: log.weightKg,
          deltaKg: delta,
        });
      }
    }
    progressedExercises.sort((a, b) => b.deltaKg - a.deltaKg);

    // Muscle balance over last 14 days
    const trainedText14d = normalizeText(
      workouts14d.map((w) => `${w.muscleGroup} ${w.title}`).join(" ")
    );
    const coreGroups = MUSCLE_GROUPS.filter(
      (g) => g.id !== "lombar_joelho" && g.id !== "abdomen_panturrilha"
    );
    const neglectedGroups =
      workouts14d.length > 0
        ? coreGroups
            .filter((g) => {
              const token = normalizeText(g.shortLabel.split("/")[0]).slice(0, 4);
              return !trainedText14d.includes(token);
            })
            .map((g) => g.shortLabel)
        : [];

    // Cardio check in last 14 days
    const cardioCount14d = workouts14d.filter((w) => {
      const txt = normalizeText(`${w.muscleGroup} ${w.title}`);
      return (
        txt.includes("cardio") ||
        txt.includes("esteira") ||
        txt.includes("bike") ||
        txt.includes("elipt") ||
        txt.includes("corrida") ||
        txt.includes("spinning") ||
        txt.includes("hiit") ||
        typeof w.distanceKm === "number"
      );
    }).length;

    // 3. Hydration & Photo check-in recency
    const waterPct = clamp(
      Math.round(
        (state.water.consumedMl / Math.max(1, metabolism.waterTargetMl)) * 100
      ),
      0,
      100
    );

    const datedPhotos = photoRecords.filter(
      (r) => Boolean(r.photos.front || r.photos.side || r.photos.back)
    );
    const latestPhotoDate = datedPhotos[0]?.date;
    const daysSinceLastPhoto = latestPhotoDate
      ? daysBetweenIso(latestPhotoDate, todayIso)
      : null;

    const latestMeasureDate =
      sortedMeasurements[sortedMeasurements.length - 1]?.date;
    const daysSinceLastMeasure = latestMeasureDate
      ? daysBetweenIso(latestMeasureDate, todayIso)
      : null;

    // --- BUILD RIGOROUS STRENGTHS, WEAKNESSES & ACTIONABLE IMPROVEMENTS ---
    const strengths: DiagnosticItem[] = [];
    const weaknesses: DiagnosticItem[] = [];
    const improvements: ImprovementAction[] = [];

    // Score pillars (0..25 each => 0..100 total)
    let weightScore = 14;
    let measureScore = 14;
    let trainingScore = 10;
    let habitScore = 12;

    // A. Weight Trajectory Analysis
    if (totalWeightDelta !== null) {
      const alignedWithGoal =
        (goalDir === "lose" && totalWeightDelta <= -0.3) ||
        (goalDir === "gain" && totalWeightDelta >= 0.3) ||
        (goalDir === "recomp" && Math.abs(totalWeightDelta) <= 1.2);

      if (alignedWithGoal) {
        weightScore = 22;
        const rateStr =
          weeklyWeightRate !== null
            ? ` (ritmo de ${weeklyWeightRate > 0 ? "+" : ""}${weeklyWeightRate.toFixed(
                1
              )} kg/sem)`
            : "";
        strengths.push({
          id: "weight_aligned",
          title:
            goalDir === "lose"
              ? "Tendência de emagrecimento confirmada"
              : goalDir === "gain"
              ? "Ganho de massa no caminho certo"
              : "Estabilidade corporal para recomposição",
          detail: `Variação acumulada de ${
            totalWeightDelta > 0 ? "+" : ""
          }${totalWeightDelta.toFixed(1)} kg${rateStr} rumo à meta de ${targetWeight.toFixed(
            1
          )} kg.`,
          metric: `${totalWeightDelta > 0 ? "+" : ""}${totalWeightDelta.toFixed(1)} kg`,
        });

        // Guard against overly aggressive deficit (>1.2 kg/week)
        if (goalDir === "lose" && weeklyWeightRate !== null && weeklyWeightRate < -1.25) {
          weightScore = 17;
          weaknesses.push({
            id: "weight_too_fast",
            title: "Perda de peso acima da faixa ideal",
            detail: `Média de ${Math.abs(weeklyWeightRate).toFixed(
              1
            )} kg/sem pode acelerar perda de massa magra. Faixa segura: 0,4 a 1,0 kg/sem.`,
            metric: `${weeklyWeightRate.toFixed(1)} kg/sem`,
          });
          improvements.push({
            priority: "Alta",
            id: "act_protein_protect",
            title: "Proteger massa magra com proteína diária",
            detail: `Garanta ${metabolism.proteinG}g de proteína/dia (~${(
              metabolism.proteinG / Math.max(40, latestWeight)
            ).toFixed(1)} g/kg) e mantenha as cargas altas na musculação.`,
            ctaTab: "nutri",
            ctaLabel: "Ajustar na Nutri IA",
          });
        }
      } else if (
        (goalDir === "lose" && totalWeightDelta > 0.3) ||
        (goalDir === "gain" && totalWeightDelta < -0.3)
      ) {
        weightScore = 9;
        weaknesses.push({
          id: "weight_reverse",
          title:
            goalDir === "lose"
              ? "Peso subiu em relação ao início"
              : "Peso caiu em relação ao início",
          detail: `Registro atual em ${latestWeight.toFixed(1)} kg (${
            totalWeightDelta > 0 ? "+" : ""
          }${totalWeightDelta.toFixed(1)} kg desde o início), afastando da meta de ${targetWeight.toFixed(
            1
          )} kg.`,
          metric: `${totalWeightDelta > 0 ? "+" : ""}${totalWeightDelta.toFixed(1)} kg`,
        });
        improvements.push({
          priority: "Alta",
          id: "act_caloric_realign",
          title:
            goalDir === "lose"
              ? "Revisar déficit calórico e aderência alimentar"
              : "Aumentar superávit limpo e carboidratos pré-treino",
          detail: `Alinhe o consumo diário próximo de ${metabolism.calorieTarget} kcal com ${metabolism.proteinG}g de proteína para retomar a curva na direção da meta.`,
          ctaTab: "nutri",
          ctaLabel: "Revisar dieta",
        });
      } else {
        weightScore = 15;
        const waistDropped =
          (waistStat?.delta !== null && (waistStat?.delta ?? 0) <= -1) ||
          (abdomenStat?.delta !== null && (abdomenStat?.delta ?? 0) <= -1);
        if (waistDropped) {
          weightScore = 21;
          strengths.push({
            id: "recomp_detected",
            title: "Recomposição corporal ativa",
            detail: `Mesmo com peso estável (${latestWeight.toFixed(
              1
            )} kg), houve redução de medidas abdominais — sinal claro de troca de gordura por músculo.`,
            metric: "Recomposição",
          });
        } else {
          weaknesses.push({
            id: "weight_plateau",
            title: "Curva de peso estabilizada (platô)",
            detail: `Peso variou apenas ${
              totalWeightDelta > 0 ? "+" : ""
            }${totalWeightDelta.toFixed(1)} kg em ${weightSpanDays} dias; ainda faltam ${Math.abs(
              remainingToGoal
            ).toFixed(1)} kg para a meta.`,
            metric: "Platô",
          });
          improvements.push({
            priority: "Alta",
            id: "act_break_plateau",
            title: "Quebrar o platô com ajuste de gasto + cardio",
            detail: `Adicione 2 sessões de cardio moderado (25–30 min) na semana e confira se as porções estão dentro de ${metabolism.calorieTarget} kcal.`,
            ctaTab: "treinos",
            ctaLabel: "Registrar cardio",
          });
        }
      }
    } else {
      weightScore = 12;
      weaknesses.push({
        id: "weight_single_point",
        title: "Poucos registros históricos de peso",
        detail: `Apenas ${weightEntries.length || 1} pesagem registrada. Sem 2 ou mais datas, não é possível calcular velocidade semanal de evolução.`,
        metric: `${weightEntries.length || 1} reg.`,
      });
      improvements.push({
        priority: "Média",
        id: "act_weekly_weighin",
        title: "Padronizar pesagem e medidas semanais",
        detail:
          "Registre seu peso e circunferências 1x por semana em jejum para liberar a curva de tendência e taxa semanal exata.",
        ctaTab: "evolucao",
        ctaLabel: "Lançar medidas",
      });
    }

    // B. Circumferences, Waist-to-Height & Bilateral Symmetry
    if (waistStat?.delta !== null && waistStat && waistStat.delta <= -1.0) {
      measureScore += 6;
      strengths.push({
        id: "waist_drop",
        title: "Redução real de cintura",
        detail: `Cintura caiu de ${waistStat.first.toFixed(1)} cm para ${waistStat.latest.toFixed(
          1
        )} cm (${waistStat.delta.toFixed(1)} cm), indicador direto de perda de gordura visceral.`,
        metric: `${waistStat.delta.toFixed(1)} cm`,
      });
    } else if (
      abdomenStat?.delta !== null &&
      abdomenStat &&
      abdomenStat.delta <= -1.0
    ) {
      measureScore += 6;
      strengths.push({
        id: "abdomen_drop",
        title: "Perda de medida na linha abdominal",
        detail: `Abdômen reduziu de ${abdomenStat.first.toFixed(
          1
        )} cm para ${abdomenStat.latest.toFixed(1)} cm (${abdomenStat.delta.toFixed(
          1
        )} cm).`,
        metric: `${abdomenStat.delta.toFixed(1)} cm`,
      });
    }

    if (waistToHeight !== null) {
      const idealWaistCm = Math.round(
        state.profile.heightCm * (state.profile.sex === "F" ? 0.46 : 0.49)
      );
      if (waistToHeight <= 0.5) {
        measureScore += 5;
        strengths.push({
          id: "wth_healthy",
          title: "Proporção cintura/altura saudável",
          detail: `Índice de ${waistToHeight.toFixed(
            2
          )} (abaixo de 0,50), dentro da faixa atlética e de baixo risco metabólico.`,
          metric: waistToHeight.toFixed(2),
        });
      } else if (waistToHeight > 0.53) {
        measureScore = Math.max(8, measureScore - 4);
        weaknesses.push({
          id: "wth_attention",
          title: "Relação cintura/altura em zona de atenção",
          detail: `Cintura atual em ${waistStat!.latest.toFixed(
            1
          )} cm (razão ${waistToHeight.toFixed(
            2
          )}). Meta saudável para ${state.profile.heightCm} cm de altura: abaixo de ${idealWaistCm} cm.`,
          metric: waistToHeight.toFixed(2),
        });
        improvements.push({
          priority: "Alta",
          id: "act_waist_focus",
          title: `Priorizar redução de cintura rumo a ${idealWaistCm} cm`,
          detail:
            "Combine déficit calórico consistente, 7h+ de sono e 120–150 min/sem de cardio zona 2 para atacar gordura abdominal.",
          ctaTab: "evolucao",
          ctaLabel: "Comparar fotos",
        });
      }
    }

    if (chestStat?.delta !== null && chestStat && chestStat.delta >= 0.8 && goalDir !== "lose") {
      measureScore += 3;
      strengths.push({
        id: "chest_gain",
        title: "Evolução de tronco superior",
        detail: `Peito/Tórax evoluiu +${chestStat.delta.toFixed(
          1
        )} cm (atualmente ${chestStat.latest.toFixed(1)} cm).`,
        metric: `+${chestStat.delta.toFixed(1)} cm`,
      });
    }

    if (armAsymmetry !== null && armAsymmetry >= 1.2) {
      weaknesses.push({
        id: "arm_asym",
        title: "Assimetria detectada entre braços",
        detail: `Diferença de ${armAsymmetry.toFixed(1)} cm entre braço direito (${armRStat!.latest.toFixed(
          1
        )} cm) e esquerdo (${armLStat!.latest.toFixed(1)} cm).`,
        metric: `${armAsymmetry.toFixed(1)} cm`,
      });
      improvements.push({
        priority: "Média",
        id: "act_unilateral_arms",
        title: "Corrigir assimetria com exercícios unilaterais",
        detail:
          "Inclua rosca alternada e tríceps unilateral na polia iniciando sempre pelo lado menor e igualando as repetições.",
        ctaTab: "treinos",
        ctaLabel: "Abrir treinos",
      });
    } else if (thighAsymmetry !== null && thighAsymmetry >= 1.8) {
      weaknesses.push({
        id: "thigh_asym",
        title: "Assimetria entre coxas",
        detail: `Diferença de ${thighAsymmetry.toFixed(1)} cm entre coxa direita (${thighRStat!.latest.toFixed(
          1
        )} cm) e esquerda (${thighLStat!.latest.toFixed(1)} cm).`,
        metric: `${thighAsymmetry.toFixed(1)} cm`,
      });
      improvements.push({
        priority: "Média",
        id: "act_unilateral_legs",
        title: "Equilibrar pernas com trabalho unilateral",
        detail:
          "Priorize afundo, búlgaro ou leg press unilateral começando pela perna com menor circunferência.",
        ctaTab: "treinos",
        ctaLabel: "Abrir treinos",
      });
    }

    measureScore = clamp(measureScore, 6, 25);

    // C. Training Consistency, Volume & Progressive Overload
    if (adherence7dPct >= 75) {
      trainingScore += 10;
      strengths.push({
        id: "freq_strong",
        title: "Alta constância semanal nos treinos",
        detail: `${workouts7d.length} de ${targetWeeklyFreq} treinos concluídos nos últimos 7 dias (${adherence7dPct}% da meta${
          streakDays >= 3 ? ` · sequência de ${streakDays} dias` : ""
        }).`,
        metric: `${workouts7d.length}/${targetWeeklyFreq}`,
      });
    } else {
      trainingScore += Math.round((adherence7dPct / 100) * 7);
      weaknesses.push({
        id: "freq_low",
        title: "Frequência semanal abaixo da meta",
        detail: `Foram ${workouts7d.length} de ${targetWeeklyFreq} sessões concluídas nos últimos 7 dias (${adherence7dPct}%). A consistência é o principal motor do resultado.`,
        metric: `${workouts7d.length}/${targetWeeklyFreq}`,
      });
      improvements.push({
        priority: "Alta",
        id: "act_hit_freq",
        title: `Fechar ${targetWeeklyFreq} sessões nos próximos 7 dias`,
        detail:
          workouts7d.length === 0
            ? "Retome hoje com um treino de 30–45 min mesmo em ritmo moderado para reativar a sequência."
            : `Faltam ${Math.max(
                1,
                targetWeeklyFreq - workouts7d.length
              )} treino(s) para bater sua meta semanal — bloqueie um horário fixo na agenda.`,
        ctaTab: "treinos",
        ctaLabel: "Iniciar treino",
      });
    }

    if (progressedExercises.length >= 1) {
      trainingScore += 5;
      const top = progressedExercises[0];
      strengths.push({
        id: "load_progress",
        title: "Sobrecarga progressiva registrada",
        detail: `${progressedExercises.length} ${
          progressedExercises.length === 1
            ? "exercício com aumento"
            : "exercícios com aumento"
        } de carga (destaque: ${top.name} +${top.deltaKg} kg → ${top.weightKg} kg).`,
        metric: `+${progressedExercises.length} cargas`,
      });
    } else if (loggedExercisesCount > 0) {
      weaknesses.push({
        id: "load_stagnant",
        title: "Cargas sem progressão recente",
        detail: `${loggedExercisesCount} exercícios registrados, mas nenhum apresentou aumento de peso em relação à última sessão.`,
        metric: "0 avanços",
      });
      improvements.push({
        priority: "Média",
        id: "act_progressive_load",
        title: "Aplicar progressão mínima (+1 a 2 kg ou +1 rep)",
        detail:
          "Escolha 2 exercícios principais da semana e tente subir a carga em 2–5% mantendo execução limpa.",
        ctaTab: "treinos",
        ctaLabel: "Ajustar cargas",
      });
    } else {
      weaknesses.push({
        id: "no_loads_logged",
        title: "Cargas dos exercícios ainda não registradas",
        detail:
          "Sem anotar peso e séries na aba Treinos, o gráfico de volume e a evolução de força ficam incompletos.",
        metric: "Sem logs",
      });
      improvements.push({
        priority: "Média",
        id: "act_log_loads",
        title: "Registrar cargas durante o treino",
        detail:
          "Marque as séries concluídas e o peso usado na aba Treinos para desbloquear análise de força e tonelagem.",
        ctaTab: "treinos",
        ctaLabel: "Ir para Treinos",
      });
    }

    if (volDeltaPct !== null && volDeltaPct >= 8) {
      strengths.push({
        id: "vol_up",
        title: "Volume semanal em ascensão",
        detail: `Tonelagem subiu +${volDeltaPct}% na semana (${vol7d.toLocaleString(
          "pt-BR"
        )} kg vs. ${volPrev7d.toLocaleString("pt-BR")} kg na anterior).`,
        metric: `+${volDeltaPct}%`,
      });
    } else if (volDeltaPct !== null && volDeltaPct <= -25) {
      weaknesses.push({
        id: "vol_drop",
        title: "Queda expressiva de volume semanal",
        detail: `Volume caiu ${volDeltaPct}% em relação à semana passada (${vol7d.toLocaleString(
          "pt-BR"
        )} kg vs. ${volPrev7d.toLocaleString("pt-BR")} kg).`,
        metric: `${volDeltaPct}%`,
      });
    }

    if (neglectedGroups.length >= 2) {
      weaknesses.push({
        id: "muscle_gap",
        title: "Desequilíbrio entre grupos musculares (14d)",
        detail: `Grupos sem estímulo registrado nas últimas 2 semanas: ${neglectedGroups
          .slice(0, 4)
          .join(", ")}.`,
        metric: `${neglectedGroups.length} grupos`,
      });
      improvements.push({
        priority: "Média",
        id: "act_balance_muscles",
        title: `Incluir ${neglectedGroups.slice(0, 2).join(" e ")} na semana`,
        detail:
          "Equilibrar a divisão evita estagnação estética, protege articulações e acelera o gasto energético.",
        ctaTab: "personal",
        ctaLabel: "Pedir ajuste ao Personal",
      });
    }

    if (goalDir === "lose" && cardioCount14d === 0 && workouts14d.length > 0) {
      improvements.push({
        priority: "Média",
        id: "act_add_cardio",
        title: "Somar cardio aeróbico ao treino de força",
        detail:
          "Nenhum cardio registrado nos últimos 14 dias. 2 a 3 sessões de 25 min pós-treino aceleram a perda de gordura sem perder massa magra.",
        ctaTab: "treinos",
        ctaLabel: "Registrar cardio",
      });
    }

    trainingScore = clamp(trainingScore, 4, 25);

    // D. Hydration & Visual Tracking Cadence
    if (waterPct >= 80) {
      habitScore += 8;
      strengths.push({
        id: "water_good",
        title: "Hidratação diária no alvo",
        detail: `${(state.water.consumedMl / 1000).toFixed(2)} L consumidos hoje (${waterPct}% da meta de ${(
          metabolism.waterTargetMl / 1000
        ).toFixed(2)} L), favorecendo força e metabolismo.`,
        metric: `${waterPct}%`,
      });
    } else if (waterPct < 50) {
      habitScore -= 3;
      weaknesses.push({
        id: "water_low",
        title: "Hidratação de hoje ainda baixa",
        detail: `Apenas ${waterPct}% da meta (${(
          state.water.consumedMl / 1000
        ).toFixed(2)} L de ${(metabolism.waterTargetMl / 1000).toFixed(
          2
        )} L). Desidratação reduz força e aumenta retenção.`,
        metric: `${waterPct}%`,
      });
      improvements.push({
        priority: "Contínua",
        id: "act_water_boost",
        title: "Completar meta hídrica em blocos de 500 ml",
        detail: `Faltam ${Math.max(
          0,
          Math.round((metabolism.waterTargetMl - state.water.consumedMl) / 100) / 10
        ).toFixed(1)} L hoje. Ative o lembrete de água no topo da tela para manter constância.`,
      });
    }

    if (datedPhotos.length >= 2) {
      habitScore += 5;
      strengths.push({
        id: "photos_history",
        title: "Acompanhamento visual multi-datas ativo",
        detail: `${datedPhotos.length} datas com fotos registradas prontas para comparação com traços e régua central.`,
        metric: `${datedPhotos.length} datas`,
      });
    } else {
      improvements.push({
        priority: "Contínua",
        id: "act_photo_compare",
        title: "Registrar nova data de fotos (Frente, Lado e Costas)",
        detail:
          datedPhotos.length === 0
            ? "Adicione seu primeiro conjunto de fotos na aba Evolução para liberar os traços anatômicos automáticos."
            : "Com 2 ou mais datas registradas você libera o Comparativo de Datas (Split-View) com traços nas duas fotos.",
        ctaTab: "evolucao",
        ctaLabel: "Abrir Evolução",
      });
    }

    if (daysSinceLastPhoto !== null && daysSinceLastPhoto >= 14) {
      weaknesses.push({
        id: "photo_stale",
        title: "Fotos sem atualização há mais de 2 semanas",
        detail: `Última foto registrada em ${formatDateBr(
          latestPhotoDate
        )} (há ${daysSinceLastPhoto} dias).`,
        metric: `${daysSinceLastPhoto}d`,
      });
    } else if (daysSinceLastMeasure !== null && daysSinceLastMeasure >= 14) {
      weaknesses.push({
        id: "measure_stale",
        title: "Registros de medidas desatualizados",
        detail: `Última pesagem/medida lançada em ${formatDateBr(
          latestMeasureDate
        )} (há ${daysSinceLastMeasure} dias).`,
        metric: `${daysSinceLastMeasure}d`,
      });
    }

    habitScore = clamp(habitScore, 5, 25);

    // Ensure every column always has meaningful feedback even for brand-new accounts
    if (strengths.length === 0) {
      strengths.push({
        id: "base_configured",
        title: "Plano metabólico e meta calibrados",
        detail: `Meta diária configurada em ${metabolism.calorieTarget} kcal, ${metabolism.proteinG}g de proteína e ${(
          metabolism.waterTargetMl / 1000
        ).toFixed(2)} L de água para o objetivo "${state.goals.primary}".`,
        metric: "Calibrado",
      });
    }

    if (weaknesses.length === 0) {
      weaknesses.push({
        id: "no_critical_gaps",
        title: "Nenhum ponto crítico fora do padrão",
        detail:
          "Frequência, tendência corporal e registros estão equilibrados. Mantenha a vigilância na qualidade do sono e progressão gradual.",
        metric: "Equilibrado",
      });
    }

    if (improvements.length === 0) {
      improvements.push({
        priority: "Contínua",
        id: "act_keep_momentum",
        title: "Sustentar ritmo atual e atualizar medidas semanalmente",
        detail:
          "Continue registrando cargas e fotos na mesma luz para comparar micro-evoluções no Split-View.",
        ctaTab: "evolucao",
        ctaLabel: "Ver Evolução",
      });
    }

    const overallScore = clamp(
      Math.round(weightScore + measureScore + trainingScore + habitScore),
      20,
      100
    );

    const statusMeta =
      overallScore >= 80
        ? {
            label: "Evolução Sólida",
            toneClass:
              "text-emerald-700 dark:text-emerald-400 bg-emerald-500/12 border-emerald-500/35",
          }
        : overallScore >= 62
        ? {
            label: "Em Progresso",
            toneClass:
              "text-[#EA580C] dark:text-[#FF8A33] bg-[#FF6B00]/12 border-[#FF6B00]/35",
          }
        : {
            label: "Ajuste Prioritário",
            toneClass:
              "text-amber-700 dark:text-amber-400 bg-amber-500/12 border-amber-500/35",
          };

    // Concise executive verdict
    const verdictParts: string[] = [];
    if (totalWeightDelta !== null) {
      verdictParts.push(
        `Peso variou ${totalWeightDelta > 0 ? "+" : ""}${totalWeightDelta.toFixed(
          1
        )} kg (${latestWeight.toFixed(1)} kg atual vs. meta ${targetWeight.toFixed(1)} kg).`
      );
    } else {
      verdictParts.push(
        `Peso base em ${latestWeight.toFixed(1)} kg com meta em ${targetWeight.toFixed(1)} kg.`
      );
    }
    if (waistStat) {
      verdictParts.push(
        waistStat.delta !== null
          ? `Cintura em ${waistStat.latest.toFixed(1)} cm (${
              waistStat.delta > 0 ? "+" : ""
            }${waistStat.delta.toFixed(1)} cm).`
          : `Cintura atual em ${waistStat.latest.toFixed(1)} cm.`
      );
    }
    verdictParts.push(
      `Adesão de ${adherence7dPct}% nos treinos dos últimos 7 dias (${workouts7d.length}/${targetWeeklyFreq}) e ${adherence28dPct}% no mês.`
    );

    return {
      overallScore,
      statusMeta,
      verdict: verdictParts.join(" "),
      latestWeight,
      targetWeight,
      totalWeightDelta,
      weeklyWeightRate,
      waistStat,
      waistToHeight,
      workouts7dCount: workouts7d.length,
      targetWeeklyFreq,
      adherence7dPct,
      vol7d,
      volDeltaPct,
      progressedCount: progressedExercises.length,
      waterPct,
      datedPhotosCount: datedPhotos.length,
      recordsAnalyzedCount:
        sortedMeasurements.length +
        state.workoutHistory.length +
        datedPhotos.length,
      strengths: strengths.slice(0, 4),
      weaknesses: weaknesses.slice(0, 4),
      improvements: improvements.slice(0, 4),
    };
  }, [state, metabolism, streakDays, photoRecords]);

  return (
    <section
      aria-label="Relatório criterioso de evolução: pontos fortes, pontos fracos e o que melhorar"
      className="rounded-2xl bg-white dark:bg-[#151518] border border-[#E2E8F0] dark:border-[#26262B] shadow-sm dark:shadow-none overflow-hidden"
    >
      {/* Top Diagnostic Header */}
      <div className="p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#E2E8F0] dark:border-[#26262B]">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#64748B] dark:text-[#A1A1AA]">
            <span className="inline-flex items-center gap-1 font-bold text-[#FF6B00]">
              <ClipboardCheck className="w-3.5 h-3.5" />
              <span>Relatório Criterioso de Evolução</span>
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {report.recordsAnalyzedCount}{" "}
              {report.recordsAnalyzedCount === 1
                ? "registro analisado"
                : "registros analisados"}
            </span>
            <span aria-hidden="true">·</span>
            <span
              className={`px-2 py-0.5 rounded-md border text-[11px] font-bold ${report.statusMeta.toneClass}`}
            >
              {report.statusMeta.label}
            </span>
          </div>

          <h2 className="text-lg sm:text-xl font-extrabold text-[#0F172A] dark:text-white tracking-tight">
            Diagnóstico dos Gráficos, Medidas e Treinos
          </h2>
          <p className="text-xs sm:text-sm text-[#475569] dark:text-[#A1A1AA] max-w-3xl leading-relaxed">
            {report.verdict}
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0 self-start lg:self-center">
          {/* Evolution Score Readout */}
          <div className="rounded-xl bg-[#F8FAFC] dark:bg-[#0B0B0D] border border-[#E2E8F0] dark:border-[#26262B] px-4 py-2.5 text-right">
            <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#A1A1AA]">
              Índice Geral
            </span>
            <div className="flex items-baseline justify-end gap-1">
              <span className="font-mono text-2xl font-extrabold tabular-nums text-[#0F172A] dark:text-white">
                {report.overallScore}
              </span>
              <span className="font-mono text-xs text-[#64748B] dark:text-[#A1A1AA]">
                /100
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
            className="min-h-[42px] px-3 py-2 rounded-xl bg-[#F8FAFC] dark:bg-[#0B0B0D] border border-[#E2E8F0] dark:border-[#26262B] hover:border-[#FF6B00] text-xs font-bold text-[#0F172A] dark:text-white inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <span>{expanded ? "Recolher" : "Ver relatório"}</span>
            {expanded ? (
              <ChevronUp className="w-4 h-4 text-[#FF6B00]" />
            ) : (
              <ChevronDown className="w-4 h-4 text-[#FF6B00]" />
            )}
          </button>
        </div>
      </div>

      {/* 4-Metric Telemetry Baseline Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-[#E2E8F0] dark:bg-[#26262B] border-b border-[#E2E8F0] dark:border-[#26262B]">
        <div className="bg-[#F8FAFC] dark:bg-[#111114] px-4 py-3">
          <span className="flex items-center gap-1.5 text-[11px] font-medium text-[#64748B] dark:text-[#A1A1AA]">
            <Scale className="w-3.5 h-3.5 text-[#FF6B00]" />
            <span>Peso & Curva</span>
          </span>
          <div className="mt-1 flex items-baseline gap-1.5 flex-wrap">
            <span className="font-mono text-base font-bold tabular-nums text-[#0F172A] dark:text-white">
              {report.latestWeight.toFixed(1)} kg
            </span>
            {report.totalWeightDelta !== null && (
              <span
                className={`inline-flex items-center font-mono text-[11px] font-bold tabular-nums ${
                  report.totalWeightDelta <= 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-[#FF6B00]"
                }`}
              >
                {report.totalWeightDelta <= 0 ? (
                  <ArrowDownRight className="w-3 h-3" />
                ) : (
                  <ArrowUpRight className="w-3 h-3" />
                )}
                {report.totalWeightDelta > 0 ? "+" : ""}
                {report.totalWeightDelta.toFixed(1)} kg
              </span>
            )}
          </div>
        </div>

        <div className="bg-[#F8FAFC] dark:bg-[#111114] px-4 py-3">
          <span className="flex items-center gap-1.5 text-[11px] font-medium text-[#64748B] dark:text-[#A1A1AA]">
            <Ruler className="w-3.5 h-3.5 text-[#FF6B00]" />
            <span>Cintura / Altura</span>
          </span>
          <div className="mt-1 flex items-baseline gap-1.5 flex-wrap">
            <span className="font-mono text-base font-bold tabular-nums text-[#0F172A] dark:text-white">
              {report.waistStat ? `${report.waistStat.latest.toFixed(1)} cm` : "—"}
            </span>
            {report.waistToHeight !== null && (
              <span
                className={`font-mono text-[11px] font-bold tabular-nums ${
                  report.waistToHeight <= 0.5
                    ? "text-emerald-600 dark:text-emerald-400"
                    : report.waistToHeight <= 0.53
                    ? "text-amber-600 dark:text-amber-400"
                    : "text-[#FF6B00]"
                }`}
              >
                razão {report.waistToHeight.toFixed(2)}
              </span>
            )}
          </div>
        </div>

        <div className="bg-[#F8FAFC] dark:bg-[#111114] px-4 py-3">
          <span className="flex items-center gap-1.5 text-[11px] font-medium text-[#64748B] dark:text-[#A1A1AA]">
            <Dumbbell className="w-3.5 h-3.5 text-[#FF6B00]" />
            <span>Treinos (7d)</span>
          </span>
          <div className="mt-1 flex items-baseline gap-1.5 flex-wrap">
            <span className="font-mono text-base font-bold tabular-nums text-[#0F172A] dark:text-white">
              {report.workouts7dCount}/{report.targetWeeklyFreq}
            </span>
            <span className="font-mono text-[11px] font-bold tabular-nums text-[#FF6B00]">
              {report.adherence7dPct}%
            </span>
          </div>
        </div>

        <div className="bg-[#F8FAFC] dark:bg-[#111114] px-4 py-3">
          <span className="flex items-center gap-1.5 text-[11px] font-medium text-[#64748B] dark:text-[#A1A1AA]">
            <TrendingUp className="w-3.5 h-3.5 text-[#FF6B00]" />
            <span>Cargas & Fotos</span>
          </span>
          <div className="mt-1 flex items-baseline gap-1.5 flex-wrap">
            <span className="font-mono text-base font-bold tabular-nums text-[#0F172A] dark:text-white">
              +{report.progressedCount} cargas
            </span>
            <span className="font-mono text-[11px] tabular-nums text-[#64748B] dark:text-[#A1A1AA]">
              · {report.datedPhotosCount}{" "}
              {report.datedPhotosCount === 1 ? "data foto" : "datas fotos"}
            </span>
          </div>
        </div>
      </div>

      {/* 3-Column Rigorous Audit: Pontos Fortes | Pontos Fracos | O que Melhorar */}
      {expanded && (
        <div className="p-5 sm:p-6 grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Column 1: Pontos Fortes */}
          <div className="rounded-xl bg-[#F8FAFC] dark:bg-[#111114] border border-[#E2E8F0] dark:border-[#26262B] p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#E2E8F0] dark:border-[#26262B]">
              <h3 className="text-sm font-extrabold text-[#0F172A] dark:text-white flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>Pontos Fortes</span>
              </h3>
              <span className="font-mono text-[11px] font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                {report.strengths.length}
              </span>
            </div>

            <ul className="space-y-3">
              {report.strengths.map((item) => (
                <li
                  key={item.id}
                  className="pl-3 border-l-2 border-emerald-500/80 space-y-0.5"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-xs font-bold text-[#0F172A] dark:text-white">
                      {item.title}
                    </p>
                    {item.metric && (
                      <span className="font-mono text-[11px] font-bold tabular-nums text-emerald-600 dark:text-emerald-400 shrink-0">
                        {item.metric}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#475569] dark:text-[#A1A1AA] leading-relaxed">
                    {item.detail}
                  </p>
                </li>
              ))}
            </ul>
          </div>

          {/* Column 2: Pontos Fracos */}
          <div className="rounded-xl bg-[#F8FAFC] dark:bg-[#111114] border border-[#E2E8F0] dark:border-[#26262B] p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#E2E8F0] dark:border-[#26262B]">
              <h3 className="text-sm font-extrabold text-[#0F172A] dark:text-white flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                <span>Pontos Fracos</span>
              </h3>
              <span className="font-mono text-[11px] font-bold tabular-nums text-amber-600 dark:text-amber-400">
                {report.weaknesses.length}
              </span>
            </div>

            <ul className="space-y-3">
              {report.weaknesses.map((item) => (
                <li
                  key={item.id}
                  className="pl-3 border-l-2 border-amber-500/80 space-y-0.5"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-xs font-bold text-[#0F172A] dark:text-white">
                      {item.title}
                    </p>
                    {item.metric && (
                      <span className="font-mono text-[11px] font-bold tabular-nums text-amber-600 dark:text-amber-400 shrink-0">
                        {item.metric}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#475569] dark:text-[#A1A1AA] leading-relaxed">
                    {item.detail}
                  </p>
                </li>
              ))}
            </ul>
          </div>

          {/* Column 3: O que Melhorar (Plano Prático) */}
          <div className="rounded-xl bg-[#F8FAFC] dark:bg-[#111114] border border-[#E2E8F0] dark:border-[#26262B] p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#E2E8F0] dark:border-[#26262B]">
              <h3 className="text-sm font-extrabold text-[#0F172A] dark:text-white flex items-center gap-2">
                <Target className="w-4 h-4 text-[#FF6B00] shrink-0" />
                <span>O que Melhorar</span>
              </h3>
              <span className="inline-flex items-center gap-1 font-mono text-[11px] font-bold tabular-nums text-[#FF6B00]">
                <Activity className="w-3 h-3" />
                <span>{report.improvements.length} ações</span>
              </span>
            </div>

            <ol className="space-y-3">
              {report.improvements.map((action, idx) => (
                <li
                  key={action.id}
                  className="pl-3 border-l-2 border-[#FF6B00]/80 space-y-1"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-xs font-bold text-[#0F172A] dark:text-white">
                      <span className="font-mono text-[#FF6B00] mr-1">
                        0{idx + 1}.
                      </span>
                      {action.title}
                    </p>
                    <span
                      className={`font-mono text-[10px] font-bold shrink-0 ${
                        action.priority === "Alta"
                          ? "text-[#FF6B00]"
                          : "text-[#64748B] dark:text-[#A1A1AA]"
                      }`}
                    >
                      {action.priority}
                    </span>
                  </div>
                  <p className="text-xs text-[#475569] dark:text-[#A1A1AA] leading-relaxed">
                    {action.detail}
                  </p>
                  {action.ctaTab && action.ctaLabel && (
                    <button
                      type="button"
                      onClick={() => onNavigateTab(action.ctaTab!)}
                      className="pt-0.5 inline-flex items-center gap-1 text-[11px] font-bold text-[#FF6B00] hover:text-[#EA580C] transition-colors cursor-pointer"
                    >
                      <span>{action.ctaLabel}</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}
    </section>
  );
};
