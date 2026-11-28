import React, { useEffect, useMemo, useRef, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Gauge,
  Pause,
  Play,
  ScanLine,
  ShieldCheck,
} from "lucide-react";
import { auth } from "../lib/firebase";
import { subscribeCloudProgressPhotos } from "../lib/firestoreSync";
import { TabId } from "../types";
import {
  AiBodyMeasurementsEstimate,
  loadWeeklyPhotoRecords,
  WeeklyPhotoRecord,
} from "../utils/weeklyPhotoStorage";

export type PostureAnimationType =
  | "remada"
  | "agachamento"
  | "supino"
  | "afundo"
  | "stiff"
  | "desenvolvimento";

interface PostureTipSlide {
  id: string;
  animationType: PostureAnimationType;
  exerciseName: string;
  muscleFocus: string;
  photoFaultTitle: string;
  photoAngleRef: string;
  commonMistake: string;
  correctCue: string;
  breathingCue: string;
  checkpoints: string[];
  keywords: string[];
  symmetryTrigger?: "arm" | "thigh";
  relatedComboId?: string;
}

const POSTURE_TIPS_SLIDES: PostureTipSlide[] = [
  {
    id: "remada_ombros_protraidos",
    animationType: "remada",
    exerciseName: "Remada Baixa / Curvada",
    muscleFocus: "Costas & Retração Escapular",
    photoFaultTitle: "Ombros caídos à frente / Cifose torácica",
    photoAngleRef: "Fotos Lado e Costas",
    commonMistake:
      "Arredondar a parte alta das costas, encolher o trapézio e balançar o tronco para puxar o peso.",
    correctCue:
      "Peito aberto, ombros longe das orelhas e puxe os cotovelos junto às costelas fechando as escápulas atrás.",
    breathingCue: "Solte o ar ao puxar · Inspire ao retornar em 2–3s",
    checkpoints: [
      "Mantenha a linha verde da coluna firme da cabeça ao quadril",
      "Inicie a puxada encaixando as escápulas antes de dobrar os braços",
      "Evite jogar o tronco para trás no final da repetição",
    ],
    keywords: [
      "ombro",
      "protra",
      "cifose",
      "curvad",
      "enrolad",
      "escapul",
      "dorsal",
      "cervical",
      "cabeca anterior",
      "pescoco",
      "peito fechad",
    ],
    relatedComboId: "costas_biceps",
  },
  {
    id: "agachamento_hiperlordose",
    animationType: "agachamento",
    exerciseName: "Agachamento Livre / Smith",
    muscleFocus: "Pernas, Glúteos & Core",
    photoFaultTitle: "Hiperlordose lombar / Pelvis projetada",
    photoAngleRef: "Foto Lado (Perfil)",
    commonMistake:
      "Arquear excessivamente a lombar (empinar demais o quadril) ou descolar os calcanhares ao descer.",
    correctCue:
      "Trave o abdômen (costelas alinhadas ao quadril), calcanhares fixos no solo e desça mantendo a coluna neutra.",
    breathingCue: "Inspire travando o core antes de descer · Solte na subida",
    checkpoints: [
      "Mantenha o tronco paralelo às canelas sem dobrar a lombar",
      "Pés inteiros apoiados no chão (calcanhar não sobe)",
      "Interrompa a descida antes de a pelve girar para baixo",
    ],
    keywords: [
      "lordose",
      "hiperlordose",
      "lombar",
      "pelv",
      "antevers",
      "barriga",
      "abdomen",
      "core",
      "coluna",
      "arquea",
    ],
    relatedComboId: "pernas_completo",
  },
  {
    id: "supino_assimetria_ombros",
    animationType: "supino",
    exerciseName: "Supino Reto / Inclinado",
    muscleFocus: "Peitoral & Estabilidade de Ombros",
    photoFaultTitle: "Desnível de ombros / Assimetria superior",
    photoAngleRef: "Fotos Frente e Costas",
    commonMistake:
      "Subir um lado mais rápido que o outro, abrir os cotovelos a 90° e perder o apoio das escápulas no banco.",
    correctCue:
      "Encaixe as escápulas no banco, mantenha cotovelos a ~45° do tronco e suba os dois lados nivelados.",
    breathingCue: "Inspire descendo em 2–3s · Solte o ar ao empurrar",
    checkpoints: [
      "Linha dos ombros e da barra perfeitamente horizontal",
      "Cotovelos levemente abaixo da linha dos ombros (~45°)",
      "Punhos retos alinhados ao antebraço sem dobrar para trás",
    ],
    keywords: [
      "assimetria",
      "desnivel",
      "altura dos ombros",
      "um lado",
      "unilateral",
      "simetria",
      "peito",
      "peitoral",
      "torax",
    ],
    symmetryTrigger: "arm",
    relatedComboId: "peito_triceps",
  },
  {
    id: "afundo_valgo_quadril",
    animationType: "afundo",
    exerciseName: "Afundo / Passada & Leg Press",
    muscleFocus: "Quadríceps, Glúteo Médio & Joelho",
    photoFaultTitle: "Valgo de joelho / Queda lateral do quadril",
    photoAngleRef: "Foto Frente",
    commonMistake:
      "Deixar o joelho cair para dentro ao empurrar o chão e inclinar o quadril para o lado da perna de apoio.",
    correctCue:
      "Empurre o joelho alinhado à ponta do 2º dedo do pé e mantenha o quadril totalmente nivelado na horizontal.",
    breathingCue: "Inspire na descida vertical · Solte o ar empurrando pelo calcanhar",
    checkpoints: [
      "Linha do quadril nivelada (sem cair para um dos lados)",
      "Joelho acompanha exatamente a direção do pé sem fechar",
      "Desça na vertical controlando o equilíbrio com o abdômen",
    ],
    keywords: [
      "quadril",
      "joelho",
      "valgo",
      "perna",
      "coxa",
      "gluteo",
      "bacia",
      "desalinhamento",
      "alinhamento",
    ],
    symmetryTrigger: "thigh",
    relatedComboId: "gluteos_posterior",
  },
  {
    id: "stiff_arredondamento_lombar",
    animationType: "stiff",
    exerciseName: "Stiff / Terra Romeno",
    muscleFocus: "Posterior de Coxa, Glúteos & Lombar",
    photoFaultTitle: "Arredondamento lombar / Encurtamento posterior",
    photoAngleRef: "Fotos Lado e Costas",
    commonMistake:
      "Curvar a coluna lombar para tentar descer até o chão e afastar os halteres ou barra das pernas.",
    correctCue:
      "Empurre o quadril para trás como se fechasse uma porta, halteres raspando nas coxas e coluna reta.",
    breathingCue: "Inspire alongando atrás em 3s · Solte contraindo glúteos ao subir",
    checkpoints: [
      "Coluna totalmente reta da nuca ao sacro durante toda a descida",
      "Desça só até sentir alongar o posterior (geralmente abaixo do joelho)",
      "Suba contraindo os glúteos sem jogar a lombar para trás no topo",
    ],
    keywords: [
      "posterior",
      "isquiotib",
      "arredond",
      "flexao lombar",
      "cadeia posterior",
      "stiff",
      "terra",
      "encurt",
    ],
    relatedComboId: "gluteos_posterior",
  },
  {
    id: "desenvolvimento_core_trapezio",
    animationType: "desenvolvimento",
    exerciseName: "Desenvolvimento de Ombros",
    muscleFocus: "Deltoides & Estabilização de Tronco",
    photoFaultTitle: "Compensação lombar e tensão no trapézio",
    photoAngleRef: "Foto Lado (Perfil)",
    commonMistake:
      "Projetar as costelas e a barriga para frente arqueando a lombar quando os braços sobem acima da cabeça.",
    correctCue:
      "Contraia glúteos e abdômen fechando as costelas para manter orelha, ombro e quadril na mesma linha vertical.",
    breathingCue: "Solte o ar empurrando acima da cabeça · Controle a descida em 2s",
    checkpoints: [
      "Linha de prumo verde reta da orelha ao tornozelo sem inclinar atrás",
      "Cotovelos levemente à frente do corpo (~30° no plano escapular)",
      "Pescoço neutro sem projetar o queixo para frente",
    ],
    keywords: [
      "trapezio",
      "elevac",
      "tenso",
      "costela",
      "estabiliz",
      "prancha",
      "tronco",
      "inclin",
      "postura",
    ],
    relatedComboId: "ombros_abdomen",
  },
];

function normalizeText(text: string): string {
  return (text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function formatDateBr(isoDate?: string): string {
  if (!isoDate) return "";
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

interface PostureMotionCanvasProps {
  type: PostureAnimationType;
  mode: "correct" | "error";
  phase: number; // 0..1 smooth oscillation cycle
}

/**
 * Real-time 60fps biomechanical joint-kinematic SVG animation canvas.
 * Visually contrasts the green ideal posture mechanics vs common AI-detected postural errors.
 */
const PostureMotionCanvas: React.FC<PostureMotionCanvasProps> = ({
  type,
  mode,
  phase,
}) => {
  const isError = mode === "error";
  // Smooth ease-in-out oscillation 0 -> 1 -> 0
  const wave = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2);

  const guideColor = isError ? "#F97316" : "#22C55E";
  const bodyStroke = isError ? "#FCA5A5" : "#E4E4E7";
  const highlightJoint = isError ? "#EF4444" : "#22C55E";
  const equipColor = "#FF6B00";

  const phaseLabel =
    wave < 0.25
      ? "Posição inicial"
      : wave < 0.65
      ? type === "remada" || type === "desenvolvimento"
        ? "Fase de força"
        : "Descida controlada"
      : "Retorno com controle";

  const renderExerciseScene = () => {
    switch (type) {
      case "remada": {
        // Seated Cable Row (side profile): pulls cable handle from left toward ribs
        const hipX = 212;
        const hipY = 148;
        const leanAngle = isError ? lerp(-16, 18, wave) : lerp(4, -3, wave);
        const rad = (leanAngle * Math.PI) / 180;
        const torsoLen = 62;
        const shoulderX = hipX + Math.sin(rad) * torsoLen;
        const shoulderY = hipY - Math.cos(rad) * torsoLen;
        const midBackX =
          (hipX + shoulderX) / 2 + (isError ? lerp(18, 12, wave) : 0);
        const midBackY = (hipY + shoulderY) / 2 + (isError ? 3 : 0);
        const headX = shoulderX + (isError ? -10 : 0) + Math.sin(rad) * 18;
        const headY = shoulderY - (isError ? 13 : 19);
        const handleX = lerp(118, isError ? 174 : 186, wave);
        const handleY = lerp(124, isError ? 114 : 134, wave);
        const elbowX = lerp(156, isError ? 228 : 238, wave);
        const elbowY = lerp(118, isError ? 102 : 132, wave);

        return (
          <>
            {/* Machine cable pulley post on left */}
            <rect x="44" y="42" width="12" height="148" rx="4" fill="#26262E" />
            <circle cx="56" cy="126" r="9" fill="#3F3F48" stroke="#52525B" strokeWidth="2" />
            {/* Bench */}
            <rect x="160" y="156" width="96" height="11" rx="4" fill="#26262E" />
            <rect x="176" y="167" width="8" height="23" rx="2" fill="#26262E" />
            <rect x="234" y="167" width="8" height="23" rx="2" fill="#26262E" />
            {/* Footplate */}
            <line x1="94" y1="138" x2="108" y2="176" stroke="#3F3F48" strokeWidth="6" strokeLinecap="round" />

            {/* Cable line */}
            <line
              x1="58"
              y1="126"
              x2={handleX}
              y2={handleY}
              stroke="#71717A"
              strokeWidth="2.5"
              strokeDasharray="4 3"
            />
            <circle cx={handleX} cy={handleY} r="6" fill={equipColor} />

            {/* Ideal green posture plumb line */}
            <line
              x1={hipX}
              y1="52"
              x2={hipX}
              y2="162"
              stroke="#22C55E"
              strokeOpacity={isError ? 0.35 : 0.8}
              strokeWidth="2"
              strokeDasharray="5 5"
            />

            {/* Legs seated */}
            <path
              d={`M ${hipX} ${hipY} L 152 146 L 102 158`}
              fill="none"
              stroke="#71717A"
              strokeWidth="9"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Spine curve (green straight vs red rounded kyphosis) */}
            <path
              d={`M ${hipX} ${hipY} Q ${midBackX} ${midBackY} ${shoulderX} ${shoulderY}`}
              fill="none"
              stroke={guideColor}
              strokeWidth="9"
              strokeLinecap="round"
            />
            {isError && (
              <path
                d={`M ${midBackX + 10} ${midBackY - 12} Q ${midBackX + 22} ${midBackY} ${midBackX + 8} ${midBackY + 14}`}
                fill="none"
                stroke="#EF4444"
                strokeWidth="2.5"
                strokeDasharray="3 3"
              />
            )}

            {/* Arm pulling */}
            <path
              d={`M ${shoulderX} ${shoulderY + 3} L ${elbowX} ${elbowY} L ${handleX} ${handleY}`}
              fill="none"
              stroke={bodyStroke}
              strokeWidth="7"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Head */}
            <circle cx={headX} cy={headY} r="12" fill="#18181D" stroke={bodyStroke} strokeWidth="3" />
            {/* Shoulder joint cue */}
            <circle cx={shoulderX} cy={shoulderY} r="5.5" fill={highlightJoint} />
            <circle cx={hipX} cy={hipY} r="4.5" fill="#22C55E" />
          </>
        );
      }

      case "agachamento": {
        // Side-profile Squat: bar on upper back, knees + hips flex smoothly
        const ankleX = 166;
        const ankleY = 182;
        const kneeX = lerp(164, isError ? 128 : 142, wave);
        const kneeY = lerp(142, 144, wave);
        const hipX = lerp(170, isError ? 212 : 204, wave);
        const hipY = lerp(108, 144, wave);
        const shoulderX = lerp(168, isError ? 150 : 164, wave);
        const shoulderY = lerp(52, isError ? 96 : 88, wave);
        const midSpineX =
          (hipX + shoulderX) / 2 + (isError ? lerp(-6, -15, wave) : 0);
        const midSpineY =
          (hipY + shoulderY) / 2 + (isError ? lerp(3, 8, wave) : 0);
        const headX = shoulderX + (isError ? -8 : -2);
        const headY = shoulderY - 17;
        const heelLift = isError ? lerp(0, 8, wave) : 0;

        return (
          <>
            {/* Floor */}
            <line x1="56" y1="188" x2="264" y2="188" stroke="#27272F" strokeWidth="3" strokeLinecap="round" />

            {/* Ideal mid-foot vertical bar path (green plumb) */}
            <line
              x1="164"
              y1="30"
              x2="164"
              y2="188"
              stroke="#22C55E"
              strokeOpacity={isError ? 0.35 : 0.8}
              strokeWidth="2"
              strokeDasharray="5 5"
            />

            {/* Lower leg & thigh */}
            <path
              d={`M ${ankleX} ${ankleY - heelLift} L ${kneeX} ${kneeY} L ${hipX} ${hipY}`}
              fill="none"
              stroke={bodyStroke}
              strokeWidth="9"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {/* Foot */}
            <line
              x1={ankleX + 6}
              y1={ankleY - heelLift}
              x2={ankleX - 20}
              y2={ankleY}
              stroke={isError && wave > 0.35 ? "#EF4444" : "#A1A1AA"}
              strokeWidth="6"
              strokeLinecap="round"
            />

            {/* Spine (green straight vs red hyperlordosis arch) */}
            <path
              d={`M ${hipX} ${hipY} Q ${midSpineX} ${midSpineY} ${shoulderX} ${shoulderY}`}
              fill="none"
              stroke={guideColor}
              strokeWidth="9.5"
              strokeLinecap="round"
            />
            {isError && (
              <circle
                cx={midSpineX - 3}
                cy={midSpineY + 4}
                r="14"
                fill="rgba(239,68,68,0.16)"
                stroke="#EF4444"
                strokeWidth="2"
                strokeDasharray="3 3"
              />
            )}

            {/* Barbell plate on shoulder */}
            <circle cx={shoulderX + 2} cy={shoulderY + 2} r="13" fill="none" stroke={equipColor} strokeWidth="4" />
            <circle cx={shoulderX + 2} cy={shoulderY + 2} r="4" fill={equipColor} />

            {/* Head */}
            <circle cx={headX} cy={headY} r="11.5" fill="#18181D" stroke={bodyStroke} strokeWidth="3" />
            <circle cx={kneeX} cy={kneeY} r="5" fill={highlightJoint} />
            <circle cx={hipX} cy={hipY} r="5" fill={highlightJoint} />
          </>
        );
      }

      case "supino": {
        // Front-view Bench Press: highlights level bar & 45° elbows vs tilted asymmetric bar
        const cx = 160;
        const barBaseY = lerp(114, 58, wave);
        const leftTilt = isError ? lerp(5, 16, wave) : 0;
        const rightTilt = isError ? lerp(-5, -14, wave) : 0;
        const leftHandX = cx - 54;
        const rightHandX = cx + 54;
        const leftHandY = barBaseY + leftTilt;
        const rightHandY = barBaseY + rightTilt;

        const leftElbowX = cx - (isError ? 76 : 56);
        const rightElbowX = cx + (isError ? 76 : 56);
        const leftElbowY = lerp(136, 98, wave) + leftTilt * 0.5;
        const rightElbowY = lerp(136, 98, wave) + rightTilt * 0.5;

        return (
          <>
            {/* Bench silhouette */}
            <rect x="132" y="102" width="56" height="78" rx="10" fill="#1E1E26" stroke="#2F2F38" strokeWidth="2" />
            {/* Head resting on bench */}
            <circle cx={cx} cy="116" r="12" fill="#18181D" stroke="#71717A" strokeWidth="2.5" />

            {/* Ideal horizontal symmetry level guide */}
            <line
              x1="64"
              y1={barBaseY}
              x2="256"
              y2={barBaseY}
              stroke="#22C55E"
              strokeOpacity={isError ? 0.4 : 0.8}
              strokeWidth="2"
              strokeDasharray="5 5"
            />

            {/* Shoulders & Torso */}
            <line
              x1={cx - 32}
              y1={134 + (isError ? 4 : 0)}
              x2={cx + 32}
              y2={134 - (isError ? 4 : 0)}
              stroke={guideColor}
              strokeWidth="10"
              strokeLinecap="round"
            />
            <rect x={cx - 24} y="138" width="48" height="34" rx="10" fill="#26262E" stroke="#3F3F48" strokeWidth="2" />

            {/* Arms */}
            <path
              d={`M ${cx - 30} ${134 + (isError ? 4 : 0)} L ${leftElbowX} ${leftElbowY} L ${leftHandX} ${leftHandY}`}
              fill="none"
              stroke={bodyStroke}
              strokeWidth="7.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d={`M ${cx + 30} ${134 - (isError ? 4 : 0)} L ${rightElbowX} ${rightElbowY} L ${rightHandX} ${rightHandY}`}
              fill="none"
              stroke={bodyStroke}
              strokeWidth="7.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Barbell + Plates */}
            <line
              x1={leftHandX - 34}
              y1={leftHandY + (isError ? 6 : 0)}
              x2={rightHandX + 34}
              y2={rightHandY - (isError ? 6 : 0)}
              stroke={isError ? "#EF4444" : equipColor}
              strokeWidth="5"
              strokeLinecap="round"
            />
            <rect
              x={leftHandX - 34}
              y={leftHandY - 14 + (isError ? 6 : 0)}
              width="9"
              height="28"
              rx="3"
              fill={equipColor}
            />
            <rect
              x={rightHandX + 25}
              y={rightHandY - 14 - (isError ? 6 : 0)}
              width="9"
              height="28"
              rx="3"
              fill={equipColor}
            />

            {/* Elbow & Shoulder alignment nodes */}
            <circle cx={leftElbowX} cy={leftElbowY} r="5" fill={highlightJoint} />
            <circle cx={rightElbowX} cy={rightElbowY} r="5" fill={highlightJoint} />
          </>
        );
      }

      case "afundo": {
        // Front view Split Squat / Lunge: tracks knee over toe & level pelvis vs knee valgus + hip drop
        const dropY = lerp(0, 28, wave);
        const pelvisTilt = isError ? lerp(2, 11, wave) : 0;
        const leftHipX = 138;
        const rightHipX = 182;
        const leftHipY = 104 + dropY - pelvisTilt * 0.5;
        const rightHipY = 104 + dropY + pelvisTilt * 0.6;
        const shoulderY = 58 + dropY;
        const leadKneeX = isError ? lerp(138, 156, wave) : 138;
        const leadKneeY = 144 + dropY * 0.45;
        const leadAnkleX = 138;
        const leadAnkleY = 182;

        return (
          <>
            <line x1="60" y1="188" x2="260" y2="188" stroke="#27272F" strokeWidth="3" strokeLinecap="round" />

            {/* Ideal vertical knee-to-foot tracking line */}
            <line
              x1={leadAnkleX}
              y1="44"
              x2={leadAnkleX}
              y2="186"
              stroke="#22C55E"
              strokeOpacity={isError ? 0.35 : 0.85}
              strokeWidth="2"
              strokeDasharray="5 5"
            />

            {/* Ideal horizontal hip reference */}
            <line
              x1="104"
              y1={104 + dropY}
              x2="216"
              y2={104 + dropY}
              stroke="#22C55E"
              strokeOpacity={isError ? 0.35 : 0.75}
              strokeWidth="2"
              strokeDasharray="4 4"
            />

            {/* Back leg slightly behind */}
            <path
              d={`M ${rightHipX} ${rightHipY} L 188 ${150 + dropY * 0.5} L 194 182`}
              fill="none"
              stroke="#52525B"
              strokeWidth="8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Lead leg (highlighted for knee tracking) */}
            <path
              d={`M ${leftHipX} ${leftHipY} L ${leadKneeX} ${leadKneeY} L ${leadAnkleX} ${leadAnkleY}`}
              fill="none"
              stroke={bodyStroke}
              strokeWidth="9.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Pelvis bar */}
            <line
              x1={leftHipX}
              y1={leftHipY}
              x2={rightHipX}
              y2={rightHipY}
              stroke={guideColor}
              strokeWidth="9"
              strokeLinecap="round"
            />

            {/* Torso */}
            <line
              x1="160"
              y1={104 + dropY}
              x2={160 + (isError ? 8 * wave : 0)}
              y2={shoulderY}
              stroke={bodyStroke}
              strokeWidth="10"
              strokeLinecap="round"
            />
            <line
              x1={132 + (isError ? 6 * wave : 0)}
              y1={shoulderY + 2}
              x2={188 + (isError ? 6 * wave : 0)}
              y2={shoulderY + 2}
              stroke={bodyStroke}
              strokeWidth="8"
              strokeLinecap="round"
            />

            {/* Dumbbells at sides */}
            <rect x={122 + (isError ? 5 * wave : 0)} y={102 + dropY} width="10" height="22" rx="4" fill={equipColor} />
            <rect x={188 + (isError ? 5 * wave : 0)} y={102 + dropY} width="10" height="22" rx="4" fill={equipColor} />

            {/* Head */}
            <circle cx={160 + (isError ? 8 * wave : 0)} cy={shoulderY - 17} r="11.5" fill="#18181D" stroke={bodyStroke} strokeWidth="3" />

            {/* Knee alignment alert node */}
            <circle cx={leadKneeX} cy={leadKneeY} r="6.5" fill={highlightJoint} />
            {isError && wave > 0.25 && (
              <path
                d={`M ${leadKneeX - 24} ${leadKneeY} L ${leadKneeX - 9} ${leadKneeY}`}
                stroke="#EF4444"
                strokeWidth="3"
                strokeLinecap="round"
              />
            )}
          </>
        );
      }

      case "stiff": {
        // Side-profile Romanian Deadlift: crisp straight hip-hinge spine vs rounded lower back
        const ankleX = 166;
        const ankleY = 182;
        const kneeX = lerp(164, 170, wave);
        const kneeY = 144;
        const hipX = lerp(166, 206, wave);
        const hipY = lerp(106, 114, wave);

        const hingeAngle = lerp(6, 74, wave);
        const rad = (hingeAngle * Math.PI) / 180;
        const torsoLen = 62;
        const shoulderX = hipX - Math.sin(rad) * torsoLen;
        const shoulderY = hipY - Math.cos(rad) * torsoLen;

        const midSpineX =
          (hipX + shoulderX) / 2 + (isError ? lerp(0, 11, wave) : 0);
        const midSpineY =
          (hipY + shoulderY) / 2 - (isError ? lerp(0, 17, wave) : 0);

        const headX = shoulderX - Math.sin(rad) * 17;
        const headY = shoulderY - Math.cos(rad) * 17 + (isError ? 7 * wave : 0);
        const weightX = isError
          ? lerp(156, 114, wave)
          : lerp(158, 146, wave);
        const weightY = lerp(118, 152, wave);

        return (
          <>
            <line x1="56" y1="188" x2="264" y2="188" stroke="#27272F" strokeWidth="3" strokeLinecap="round" />

            {/* Ideal straight spine reference line */}
            <line
              x1={hipX}
              y1={hipY}
              x2={shoulderX}
              y2={shoulderY}
              stroke="#22C55E"
              strokeOpacity={isError ? 0.45 : 0.9}
              strokeWidth="2"
              strokeDasharray="5 4"
            />

            {/* Legs */}
            <path
              d={`M ${ankleX} ${ankleY} L ${kneeX} ${kneeY} L ${hipX} ${hipY}`}
              fill="none"
              stroke={bodyStroke}
              strokeWidth="9.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Spine */}
            <path
              d={`M ${hipX} ${hipY} Q ${midSpineX} ${midSpineY} ${shoulderX} ${shoulderY}`}
              fill="none"
              stroke={guideColor}
              strokeWidth="9.5"
              strokeLinecap="round"
            />

            {/* Arm + Dumbbell */}
            <line
              x1={shoulderX}
              y1={shoulderY + 3}
              x2={weightX}
              y2={weightY}
              stroke={bodyStroke}
              strokeWidth="7"
              strokeLinecap="round"
            />
            <rect x={weightX - 9} y={weightY - 6} width="18" height="12" rx="4" fill={equipColor} />

            {/* Head */}
            <circle cx={headX} cy={headY} r="11" fill="#18181D" stroke={bodyStroke} strokeWidth="3" />
            <circle cx={hipX} cy={hipY} r="5.5" fill="#22C55E" />
            {isError && wave > 0.25 && (
              <circle
                cx={midSpineX}
                cy={midSpineY}
                r="13"
                fill="rgba(239,68,68,0.16)"
                stroke="#EF4444"
                strokeWidth="2"
                strokeDasharray="3 3"
              />
            )}
          </>
        );
      }

      case "desenvolvimento": {
        // Side-profile Overhead Press: vertical plumb line ear-shoulder-hip-ankle vs lumbar swayback
        const ankleX = 160;
        const ankleY = 182;
        const hipX = 160 + (isError ? lerp(0, -10, wave) : 0);
        const hipY = 116;
        const shoulderX = 160 + (isError ? lerp(0, 12, wave) : 0);
        const shoulderY = 66;
        const midSpineX = 160 + (isError ? lerp(0, -14, wave) : 0);
        const midSpineY = 92;
        const headX = shoulderX + (isError ? -10 * wave : 0);
        const headY = 46;
        const handX = lerp(shoulderX - 10, shoulderX - (isError ? -12 : 2), wave);
        const handY = lerp(66, 24, wave);
        const elbowX = lerp(shoulderX - 14, shoulderX - 4, wave);
        const elbowY = lerp(84, 46, wave);

        return (
          <>
            <line x1="60" y1="188" x2="260" y2="188" stroke="#27272F" strokeWidth="3" strokeLinecap="round" />

            {/* Ideal green vertical posture plumb line */}
            <line
              x1="160"
              y1="20"
              x2="160"
              y2="186"
              stroke="#22C55E"
              strokeOpacity={isError ? 0.4 : 0.85}
              strokeWidth="2"
              strokeDasharray="5 5"
            />

            {/* Legs */}
            <line
              x1={ankleX}
              y1={ankleY}
              x2={hipX}
              y2={hipY}
              stroke={bodyStroke}
              strokeWidth="9.5"
              strokeLinecap="round"
            />

            {/* Spine */}
            <path
              d={`M ${hipX} ${hipY} Q ${midSpineX} ${midSpineY} ${shoulderX} ${shoulderY}`}
              fill="none"
              stroke={guideColor}
              strokeWidth="9.5"
              strokeLinecap="round"
            />

            {/* Arm pressing overhead */}
            <path
              d={`M ${shoulderX} ${shoulderY + 2} L ${elbowX} ${elbowY} L ${handX} ${handY}`}
              fill="none"
              stroke={bodyStroke}
              strokeWidth="7"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <rect x={handX - 9} y={handY - 5} width="18" height="10" rx="4" fill={equipColor} />

            {/* Head */}
            <circle cx={headX} cy={headY} r="11" fill="#18181D" stroke={bodyStroke} strokeWidth="3" />
            <circle cx={shoulderX} cy={shoulderY} r="5" fill={highlightJoint} />
            <circle cx={hipX} cy={hipY} r="5" fill={highlightJoint} />
            {isError && wave > 0.25 && (
              <circle
                cx={midSpineX}
                cy={midSpineY}
                r="13"
                fill="rgba(239,68,68,0.16)"
                stroke="#EF4444"
                strokeWidth="2"
                strokeDasharray="3 3"
              />
            )}
          </>
        );
      }
    }
  };

  return (
    <div className="relative w-full h-[220px] sm:h-[240px] rounded-xl bg-[#0D0D11] border border-[#26262B] overflow-hidden select-none flex flex-col justify-between">
      {/* Subtle Studio Grid Backdrop */}
      <svg
        viewBox="0 0 320 205"
        role="img"
        aria-label={`Animação de postura ${isError ? "com erro comum" : "correta"}`}
        className="w-full h-full"
      >
        <defs>
          <pattern
            id={`posture-grid-${type}`}
            width="24"
            height="24"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M 24 0 L 0 0 0 24"
              fill="none"
              stroke="rgba(255,255,255,0.04)"
              strokeWidth="1"
            />
          </pattern>
        </defs>
        <rect width="320" height="205" fill={`url(#posture-grid-${type})`} />
        {renderExerciseScene()}
      </svg>

      {/* Top HUD label inside studio player */}
      <div className="pointer-events-none absolute top-2.5 left-3 right-3 flex items-center justify-between gap-2 text-[11px]">
        <span
          className={`px-2.5 py-1 rounded-md font-bold inline-flex items-center gap-1.5 ${
            isError
              ? "bg-red-500/20 text-red-300 border border-red-500/40"
              : "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
          }`}
        >
          {isError ? (
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
          )}
          <span>{isError ? "Erro de Postura (Evitar)" : "Execução Correta (Verde)"}</span>
        </span>

        <span className="px-2 py-0.5 rounded-md bg-black/55 text-[#D4D4D8] font-mono text-[10px] tabular-nums">
          {phaseLabel}
        </span>
      </div>

      {/* Animated loop timeline scrubber */}
      <div className="pointer-events-none absolute bottom-0 left-0 right-0 h-1 bg-white/10">
        <div
          className={`h-full ${isError ? "bg-red-500" : "bg-emerald-500"}`}
          style={{ width: `${Math.round(phase * 100)}%` }}
        />
      </div>
    </div>
  );
};

interface PostureTipsCarouselProps {
  onNavigateTab?: (tab: TabId) => void;
  onSelectCombo?: (comboId: string) => void;
}

export const PostureTipsCarousel: React.FC<PostureTipsCarouselProps> = ({
  onNavigateTab,
  onSelectCombo,
}) => {
  const [photoRecords, setPhotoRecords] = useState<WeeklyPhotoRecord[]>([]);
  const [authUid, setAuthUid] = useState<string | null>(
    () => auth.currentUser?.uid ?? null
  );
  const [activeIndex, setActiveIndex] = useState(0);
  const [onlyDetectedFilter, setOnlyDetectedFilter] = useState(false);
  const [viewMode, setViewMode] = useState<"correct" | "error">("correct");
  const [isPlaying, setIsPlaying] = useState(() => {
    if (typeof window === "undefined") return true;
    return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  });
  const [slowMotion, setSlowMotion] = useState(false);
  const [phase, setPhase] = useState(0);
  const rafRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number>(0);

  // Track signed-in user for cloud photo posture sync
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setAuthUid(user?.uid ?? null);
    });
    return () => unsub();
  }, []);

  // Load local evolution photo records immediately
  useEffect(() => {
    let mounted = true;
    void loadWeeklyPhotoRecords().then((loaded) => {
      if (mounted && loaded.length > 0) {
        setPhotoRecords(loaded);
      }
    });
    return () => {
      mounted = false;
    };
  }, []);

  // Also subscribe to cloud-synced evolution photos (phone <-> PC)
  useEffect(() => {
    if (!authUid) return;
    const unsub = subscribeCloudProgressPhotos(authUid, (cloudRecs) => {
      if (cloudRecs.length > 0) {
        setPhotoRecords(cloudRecs);
      }
    });
    return () => unsub();
  }, [authUid]);

  // Smooth 60fps animation loop for the active biomechanical exercise
  useEffect(() => {
    if (!isPlaying) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      return;
    }

    lastFrameRef.current = performance.now();
    const cycleDurationMs = slowMotion ? 5600 : 2900;

    const tick = (now: number) => {
      const dt = Math.min(80, now - lastFrameRef.current);
      lastFrameRef.current = now;
      setPhase((prev) => (prev + dt / cycleDurationMs) % 1);
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [isPlaying, slowMotion]);

  // Extract latest analyzed evolution photo record with AI posture analysis
  const latestAnalyzedPhoto = useMemo(() => {
    const withAi = photoRecords
      .filter(
        (r) =>
          Boolean(r.aiMeasurements) &&
          r.aiMeasurements?.bodyDetected !== false
      )
      .sort(
        (a, b) =>
          b.date.localeCompare(a.date) ||
          b.updatedAt.localeCompare(a.updatedAt)
      );
    return withAi[0] || null;
  }, [photoRecords]);

  // Match AI posture analysis & symmetry metrics against the 6 posture tutorial slides
  const rankedSlides = useMemo(() => {
    const est: AiBodyMeasurementsEstimate | undefined =
      latestAnalyzedPhoto?.aiMeasurements;
    const combinedText = normalizeText(
      [
        est?.postureAnalysis || "",
        ...(est?.priorityFocus || []),
        est?.visualSummary || "",
      ].join(" ")
    );

    const enriched = POSTURE_TIPS_SLIDES.map((slide) => {
      let score = 0;
      if (est) {
        for (const kw of slide.keywords) {
          if (combinedText.includes(kw)) {
            score += 2;
          }
        }
        if (
          slide.symmetryTrigger === "arm" &&
          typeof est.armSymmetryDiffCm === "number" &&
          est.armSymmetryDiffCm >= 1.2
        ) {
          score += 3;
        }
        if (
          slide.symmetryTrigger === "thigh" &&
          typeof est.thighSymmetryDiffCm === "number" &&
          est.thighSymmetryDiffCm >= 1.5
        ) {
          score += 3;
        }
      }
      return {
        ...slide,
        detectedByPhotoAi: score > 0,
        relevanceScore: score,
      };
    });

    // Put photo-detected posture faults first while preserving clean natural order
    return [...enriched].sort((a, b) => b.relevanceScore - a.relevanceScore);
  }, [latestAnalyzedPhoto]);

  const detectedCount = useMemo(
    () => rankedSlides.filter((s) => s.detectedByPhotoAi).length,
    [rankedSlides]
  );

  const visibleSlides = useMemo(() => {
    if (onlyDetectedFilter && detectedCount > 0) {
      return rankedSlides.filter((s) => s.detectedByPhotoAi);
    }
    return rankedSlides;
  }, [rankedSlides, onlyDetectedFilter, detectedCount]);

  const safeIndex =
    visibleSlides.length > 0 ? activeIndex % visibleSlides.length : 0;
  const activeSlide = visibleSlides[safeIndex] || rankedSlides[0];

  const handleStep = (delta: number) => {
    if (visibleSlides.length <= 1) return;
    setActiveIndex(
      (prev) => (prev + delta + visibleSlides.length) % visibleSlides.length
    );
    setPhase(0);
  };

  return (
    <section
      aria-label="Carrossel de Dicas de Postura baseado nas fotos de evolução"
      className="rounded-2xl bg-white dark:bg-[#151518] border border-[#E2E8F0] dark:border-[#26262B] overflow-hidden"
    >
      {/* Header Row */}
      <div className="p-5 sm:p-6 border-b border-[#E2E8F0] dark:border-[#26262B] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#64748B] dark:text-[#A1A1AA]">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#FF6B00]">
              <ScanLine className="w-3.5 h-3.5" />
              <span>Dicas de Postura · Animações de Execução</span>
            </span>
            <span aria-hidden="true">·</span>
            {latestAnalyzedPhoto ? (
              <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                Conectado às fotos de {formatDateBr(latestAnalyzedPhoto.date)}
                {detectedCount > 0
                  ? ` (${detectedCount} ${
                      detectedCount === 1 ? "foco detectado" : "focos detectados"
                    })`
                  : ""}
              </span>
            ) : (
              <span>Baseado nos desvios mais detectados pela IA</span>
            )}
          </div>

          <h2 className="mt-1 text-lg sm:text-xl font-extrabold text-[#0F172A] dark:text-white tracking-tight">
            Corrija sua Postura Antes de Subir a Carga
          </h2>
        </div>

        {/* Filter + Carousel Controls */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {detectedCount > 0 && (
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F1F5F9] dark:bg-[#0B0B0D] border border-[#E2E8F0] dark:border-[#26262B]">
              <button
                type="button"
                onClick={() => {
                  setOnlyDetectedFilter(false);
                  setActiveIndex(0);
                }}
                className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  !onlyDetectedFilter
                    ? "bg-white dark:bg-[#FF6B00] text-[#0F172A] dark:text-white shadow-2xs"
                    : "text-[#475569] dark:text-[#A1A1AA]"
                }`}
              >
                Todos ({rankedSlides.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setOnlyDetectedFilter(true);
                  setActiveIndex(0);
                }}
                className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  onlyDetectedFilter
                    ? "bg-emerald-600 text-white shadow-2xs"
                    : "text-[#475569] dark:text-[#A1A1AA]"
                }`}
              >
                Das minhas fotos ({detectedCount})
              </button>
            </div>
          )}

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleStep(-1)}
              aria-label="Dica de postura anterior"
              className="min-h-[40px] min-w-[40px] rounded-xl bg-[#F8FAFC] dark:bg-[#0B0B0D] border border-[#E2E8F0] dark:border-[#26262B] hover:border-[#FF6B00] text-[#0F172A] dark:text-white inline-flex items-center justify-center transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="font-mono text-xs font-bold tabular-nums text-[#475569] dark:text-[#A1A1AA] px-1">
              {String(safeIndex + 1).padStart(2, "0")}/
              {String(visibleSlides.length).padStart(2, "0")}
            </span>
            <button
              type="button"
              onClick={() => handleStep(1)}
              aria-label="Próxima dica de postura"
              className="min-h-[40px] min-w-[40px] rounded-xl bg-[#F8FAFC] dark:bg-[#0B0B0D] border border-[#E2E8F0] dark:border-[#26262B] hover:border-[#FF6B00] text-[#0F172A] dark:text-white inline-flex items-center justify-center transition-colors cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* AI Posture Context Banner from Latest Evolution Photos (if available) */}
      {latestAnalyzedPhoto?.aiMeasurements?.postureAnalysis ? (
        <div className="px-5 sm:px-6 py-3 bg-[#F0FDF4]/70 dark:bg-emerald-950/20 border-b border-[#E2E8F0] dark:border-[#26262B] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <p className="text-[#334155] dark:text-[#D4D4D8] leading-relaxed">
            <strong className="font-bold text-emerald-700 dark:text-emerald-400">
              Leitura postural da IA ({formatDateBr(latestAnalyzedPhoto.date)}):{" "}
            </strong>
            {latestAnalyzedPhoto.aiMeasurements.postureAnalysis}
          </p>
          {onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab("evolucao")}
              className="text-xs font-bold text-[#FF6B00] hover:text-[#EA580C] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-center"
            >
              <span>Ver fotos</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ) : (
        onNavigateTab && (
          <div className="px-5 sm:px-6 py-3 bg-[#F8FAFC] dark:bg-[#111114] border-b border-[#E2E8F0] dark:border-[#26262B] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[#475569] dark:text-[#A1A1AA]">
            <span>
              Envie suas fotos (Frente, Lado e Costas) em <strong>Evolução</strong> para a IA destacar automaticamente seus desvios posturais neste carrossel.
            </span>
            <button
              type="button"
              onClick={() => onNavigateTab("evolucao")}
              className="text-xs font-bold text-[#FF6B00] hover:text-[#EA580C] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-center"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>Analisar minhas fotos</span>
            </button>
          </div>
        )
      )}

      {/* Main Carousel Slide Stage: Left Animation Player + Right Coaching Guide */}
      <div className="p-5 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left (6 cols): Interactive Animated Biomechanics Player */}
        <div className="lg:col-span-6 space-y-3">
          <PostureMotionCanvas
            type={activeSlide.animationType}
            mode={viewMode}
            phase={phase}
          />

          {/* Player Controls: Correct vs Error Toggle + Play/Pause + Speed */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F1F5F9] dark:bg-[#0B0B0D] border border-[#E2E8F0] dark:border-[#26262B]">
              <button
                type="button"
                onClick={() => setViewMode("correct")}
                className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  viewMode === "correct"
                    ? "bg-emerald-600 text-white shadow-2xs"
                    : "text-[#475569] dark:text-[#A1A1AA] hover:text-[#0F172A] dark:hover:text-white"
                }`}
              >
                Execução Correta
              </button>
              <button
                type="button"
                onClick={() => setViewMode("error")}
                className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  viewMode === "error"
                    ? "bg-red-600 text-white shadow-2xs"
                    : "text-[#475569] dark:text-[#A1A1AA] hover:text-[#0F172A] dark:hover:text-white"
                }`}
              >
                Ver Erro Comum
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setIsPlaying((prev) => !prev)}
                aria-label={isPlaying ? "Pausar animação" : "Reproduzir animação"}
                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0B0B0D] border border-[#E2E8F0] dark:border-[#26262B] hover:border-[#FF6B00] text-xs font-bold text-[#0F172A] dark:text-white inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                {isPlaying ? (
                  <>
                    <Pause className="w-3.5 h-3.5 text-[#FF6B00]" />
                    <span>Pausar</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 text-[#FF6B00]" />
                    <span>Rodar</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => setSlowMotion((prev) => !prev)}
                className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-mono font-bold inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                  slowMotion
                    ? "bg-[#FF6B00]/12 border-[#FF6B00] text-[#FF6B00]"
                    : "bg-[#F8FAFC] dark:bg-[#0B0B0D] border-[#E2E8F0] dark:border-[#26262B] text-[#475569] dark:text-[#A1A1AA]"
                }`}
              >
                <Gauge className="w-3.5 h-3.5" />
                <span>{slowMotion ? "0.5x" : "1x"}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Right (6 cols): Posture Fault Diagnosis + Correct Execution Breakdown */}
        <div className="lg:col-span-6 space-y-4">
          <div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#64748B] dark:text-[#A1A1AA]">
              <span className="font-semibold text-[#FF6B00]">
                {activeSlide.muscleFocus}
              </span>
              <span aria-hidden="true">·</span>
              <span>{activeSlide.photoAngleRef}</span>
              {activeSlide.detectedByPhotoAi && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-bold text-emerald-700 dark:text-emerald-400">
                    Prioridade das suas fotos IA
                  </span>
                </>
              )}
            </div>

            <h3 className="mt-1 text-lg sm:text-xl font-extrabold text-[#0F172A] dark:text-white tracking-tight">
              {activeSlide.exerciseName}
            </h3>
            <p className="mt-0.5 text-xs font-semibold text-[#475569] dark:text-[#A1A1AA]">
              Foco postural: {activeSlide.photoFaultTitle}
            </p>
          </div>

          {/* Contrast Breakdown: Error vs Correct */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="rounded-xl p-3.5 bg-[#FFF7ED]/70 dark:bg-red-950/20 border border-red-200/80 dark:border-red-900/50 space-y-1">
              <p className="font-bold text-red-700 dark:text-red-400">
                Erro detectado na foto/série
              </p>
              <p className="text-[#334155] dark:text-[#D4D4D8] leading-relaxed">
                {activeSlide.commonMistake}
              </p>
            </div>

            <div className="rounded-xl p-3.5 bg-[#F0FDF4]/80 dark:bg-emerald-950/20 border border-emerald-200/80 dark:border-emerald-900/50 space-y-1">
              <p className="font-bold text-emerald-700 dark:text-emerald-400">
                Como executar corretamente
              </p>
              <p className="text-[#334155] dark:text-[#D4D4D8] leading-relaxed">
                {activeSlide.correctCue}
              </p>
            </div>
          </div>

          {/* 3 Clean Execution Checkpoints */}
          <div className="space-y-2">
            <p className="text-xs font-bold text-[#0F172A] dark:text-white">
              Checklist rápido durante a execução
            </p>
            <ul className="space-y-1.5 text-xs text-[#334155] dark:text-[#D4D4D8]">
              {activeSlide.checkpoints.map((cp, idx) => (
                <li key={idx} className="flex items-start gap-2 leading-relaxed">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <span>{cp}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Breathing cue + Quick Workout Jump */}
          <div className="pt-3 border-t border-[#E2E8F0] dark:border-[#26262B] flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-[#475569] dark:text-[#A1A1AA]">
              <strong className="text-[#0F172A] dark:text-white">Cadência: </strong>
              {activeSlide.breathingCue}
            </span>

            {activeSlide.relatedComboId && onSelectCombo && (
              <button
                type="button"
                onClick={() => onSelectCombo(activeSlide.relatedComboId!)}
                className="text-xs font-bold text-[#FF6B00] hover:text-[#EA580C] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <span>Treinar esse foco</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Horizontal Slide Selector Strip */}
      <div className="px-5 sm:px-6 pb-5 pt-1">
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {visibleSlides.map((slide, idx) => {
            const isSelected = idx === safeIndex;
            return (
              <button
                key={slide.id}
                type="button"
                onClick={() => {
                  setActiveIndex(idx);
                  setPhase(0);
                }}
                className={`min-h-[42px] px-3.5 py-2 rounded-xl border text-left transition-colors shrink-0 cursor-pointer ${
                  isSelected
                    ? "bg-[#0F172A] dark:bg-[#FF6B00] border-[#0F172A] dark:border-[#FF6B00] text-white"
                    : "bg-[#F8FAFC] dark:bg-[#0B0B0D] border-[#E2E8F0] dark:border-[#26262B] hover:border-[#FF6B00]/60 text-[#0F172A] dark:text-white"
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-bold whitespace-nowrap">
                  <span
                    className={`font-mono tabular-nums text-[11px] ${
                      isSelected ? "text-[#FF6B00] dark:text-white/90" : "text-[#FF6B00]"
                    }`}
                  >
                    0{idx + 1}
                  </span>
                  <span>{slide.exerciseName}</span>
                  {slide.detectedByPhotoAi && (
                    <span
                      className={`text-[10px] font-bold ${
                        isSelected
                          ? "text-emerald-300 dark:text-white"
                          : "text-emerald-600 dark:text-emerald-400"
                      }`}
                    >
                      · IA
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
};
