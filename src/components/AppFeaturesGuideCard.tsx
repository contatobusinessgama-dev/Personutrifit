import React, { useMemo, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  Camera,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Compass,
  Droplets,
  Dumbbell,
  Sparkles,
  TrendingUp,
  Trophy,
  User,
  Utensils,
} from "lucide-react";
import { TabId } from "../types";

type FeatureCategory = "todas" | "treinos" | "nutricao" | "evolucao" | "conta";

interface AppFeatureGuideItem {
  id: string;
  number: string;
  category: Exclude<FeatureCategory, "todas">;
  categoryLabel: string;
  title: string;
  summary: string;
  whereToFind: string;
  steps: string[];
  proTip: string;
  ctaLabel: string;
  actionType: "tab" | "start_workout" | "weekly_summary" | "water_settings";
  targetTab?: TabId;
  icon: React.ComponentType<{ className?: string }>;
}

const APP_FEATURES_GUIDE: AppFeatureGuideItem[] = [
  {
    id: "treinos_cargas",
    number: "01",
    category: "treinos",
    categoryLabel: "Treinos",
    title: "Treinos do Dia, Cargas e Cronômetro",
    summary:
      "Execute seus treinos A, B, C ou D, anote pesos, troque exercícios e controle o descanso.",
    whereToFind: "Aba Treinos · ou botão Iniciar Treino Agora no Início",
    steps: [
      "Escolha o treino do dia (A, B, C ou D) e defina quantos exercícios deseja fazer na sessão.",
      "Para cada exercício, informe a carga levantada (kg) e marque as séries concluídas.",
      "Se o aparelho estiver ocupado, toque em Trocar para escolher uma variação equivalente.",
      "Use o cronômetro de descanso entre séries e clique em Finalizar Treino para salvar seu volume e constância.",
    ],
    proTip:
      "Você também pode adicionar exercícios extras personalizados em qualquer ficha de treino — eles ficam salvos na sua conta.",
    ctaLabel: "Iniciar Treino Agora",
    actionType: "start_workout",
    targetTab: "treinos",
    icon: Dumbbell,
  },
  {
    id: "biblioteca_exercicios",
    number: "02",
    category: "treinos",
    categoryLabel: "Treinos",
    title: "Biblioteca de Exercícios e Dicas IA",
    summary:
      "Pesquise exercícios por músculo ou equipamento no celular e no computador, com guia técnico.",
    whereToFind: "Aba Biblioteca (no menu inferior do celular ou menu lateral do PC)",
    steps: [
      "Abra a aba Biblioteca e filtre por grupo muscular (Peito, Costas, Pernas, Glúteos, Braços ou Abdômen).",
      "Use a barra de busca para encontrar rapidamente qualquer exercício ou equipamento.",
      "Toque em um exercício para ver a execução correta, respiração e músculos trabalhados.",
      "Peça uma Dica do Personal IA no exercício para receber ajustes de postura e progressão salvos automaticamente.",
    ],
    proTip:
      "Sempre que tiver dúvida na academia sobre a execução de um aparelho, abra a Biblioteca no celular em segundos.",
    ctaLabel: "Abrir Biblioteca",
    actionType: "tab",
    targetTab: "biblioteca",
    icon: BookOpen,
  },
  {
    id: "personal_ia",
    number: "03",
    category: "treinos",
    categoryLabel: "Treinos",
    title: "Personal IA (Treinos Sob Medida)",
    summary:
      "Converse com seu Personal IA para montar rotinas, adaptar treinos ou tirar dúvidas de execução.",
    whereToFind: "Aba Personal IA",
    steps: [
      "Acesse a aba Personal IA e escolha um atalho pronto ou digite sua dúvida no campo de conversa.",
      "Informe se você treina em casa ou na academia, tempo disponível e se sente algum desconforto articular.",
      "A IA usa seu perfil, peso atual, objetivo e histórico real de treinos para responder de forma personalizada.",
      "Aplique as sugestões diretamente nos seus treinos da semana.",
    ],
    proTip:
      "Quanto mais detalhado for seu pedido (ex.: 'treino de 35 min só com halteres para foco em glúteos'), mais precisa fica a ficha.",
    ctaLabel: "Abrir Personal IA",
    actionType: "tab",
    targetTab: "personal",
    icon: Sparkles,
  },
  {
    id: "resumo_semanal_ia",
    number: "04",
    category: "treinos",
    categoryLabel: "Treinos",
    title: "Resumo de Performance Semanal IA",
    summary:
      "Receba uma análise completa dos treinos concluídos nos últimos 7 dias e o foco da próxima semana.",
    whereToFind: "Aba Início · botão Resumo Semanal IA",
    steps: [
      "No painel Início, toque em Resumo Semanal IA (no topo ou na aba Acompanhe sua evolução).",
      "Clique no botão para solicitar ao Personal IA a leitura das suas sessões e cargas levantadas.",
      "Leia os pontos fortes da semana, evolução de volume e a recomendação prática de foco para a semana seguinte.",
      "Seu último resumo fica salvo e sincronizado entre celular e computador.",
    ],
    proTip:
      "Gere o resumo todo domingo à noite ou segunda de manhã para começar a semana sabendo exatamente onde progredir carga.",
    ctaLabel: "Abrir Resumo Semanal IA",
    actionType: "weekly_summary",
    icon: TrendingUp,
  },
  {
    id: "nutri_ia",
    number: "05",
    category: "nutricao",
    categoryLabel: "Nutrição & Água",
    title: "Nutri IA, Cardápio e Lista de Compras",
    summary:
      "Metas automáticas de calorias e proteínas, cardápio diário inteligente e lista de mercado marcada.",
    whereToFind: "Aba Nutri IA",
    steps: [
      "Abra a aba Nutri IA para ver suas metas diárias de calorias, proteínas, carboidratos e gorduras já calculadas.",
      "Informe preferências alimentares, restrições ou o que você tem na geladeira e gere seu cardápio.",
      "Peça substituições práticas de refeições sempre que precisar variar sem sair da meta.",
      "Use a Lista de Compras gerada para marcar cada item no mercado — ela sincroniza em tempo real na sua conta.",
    ],
    proTip:
      "Sempre que seu peso ou objetivo mudar no Perfil, a Nutri IA recalcula automaticamente suas calorias e proteínas.",
    ctaLabel: "Abrir Nutri IA",
    actionType: "tab",
    targetTab: "nutri",
    icon: Utensils,
  },
  {
    id: "agua_lembretes",
    number: "06",
    category: "nutricao",
    categoryLabel: "Nutrição & Água",
    title: "Controle de Água e Alerta Sonoro Forte",
    summary:
      "Registre sua hidratação diária e ative lembretes com som alto e notificação para qualquer celular.",
    whereToFind: "Aba Início · cartão Água hoje",
    steps: [
      "No cartão Água hoje, toque em +250 ml ou +500 ml cada vez que beber água.",
      "Toque em Lembrete para abrir as configurações de aviso de hidratação.",
      "Escolha o intervalo (30m, 45m, 1h, 1h30 ou 2h), horário de início e término, e mantenha Som ON.",
      "Toque em Testar alerta para confirmar o volume do som forte no seu celular ou computador.",
    ],
    proTip:
      "Ative também 'Navegador ON' para receber o aviso mesmo quando estiver em outra aba ou com a tela do celular bloqueada.",
    ctaLabel: "Configurar Lembrete de Água",
    actionType: "water_settings",
    icon: Droplets,
  },
  {
    id: "fotos_tracos_sombra",
    number: "07",
    category: "evolucao",
    categoryLabel: "Evolução & Fotos",
    title: "Fotos Semanais, Traços IA e Sombra Verde Ideal",
    summary:
      "Salve fotos de Frente, Lado e Costas com data, traços de circunferência e sombra verde de peso e postura ideal.",
    whereToFind: "Aba Evolução · cartão Fotos da Evolução Semanal",
    steps: [
      "Na aba Evolução, selecione a data das fotos, informe o peso do dia e toque em Salvar data.",
      "Envie as 3 fotos (Frente, Lado e Costas) em boa iluminação e corpo inteiro.",
      "Clique em Medir e Traçar Circunferências com IA para manter os traços medidos (barriga, cintura, peito, pernas e braços) em cima da foto.",
      "Use a Sombra Verde (Peso e Postura Ideal) sempre ativa para visualizar o que precisa reduzir ou ganhar no seu objetivo, comparar semanas e baixar em PNG.",
    ],
    proTip:
      "Clique em qualquer medida da tabela de 10 pontos para destacar exatamente aquele traço na foto e salve as medidas no Histórico com 1 clique.",
    ctaLabel: "Abrir Fotos e Sombra Verde",
    actionType: "tab",
    targetTab: "evolucao",
    icon: Camera,
  },
  {
    id: "peso_graficos_medalhas",
    number: "08",
    category: "evolucao",
    categoryLabel: "Evolução & Fotos",
    title: "Gráfico de Peso, Medidas e Medalhas com Fogos",
    summary:
      "Acompanhe a curva do seu peso até a meta e desbloqueie medalhas de Bronze, Prata e Ouro.",
    whereToFind: "Aba Evolução",
    steps: [
      "Role até o formulário Registro Rápido de Peso e Medidas na aba Evolução.",
      "Digite a data, peso atual e medidas principais (peito, cintura, abdômen, braço, coxa e panturrilha) e salve.",
      "Filtre o gráfico por 30 dias, 90 dias ou Tudo para ver sua distância exata até o peso meta.",
      "A cada 1 kg eliminado você desbloqueia Bronze, aos 5 kg Prata e aos 10 kg Ouro — com celebração de fogos de artifício.",
    ],
    proTip:
      "Pese-se sempre no mesmo horário (preferencialmente em jejum pela manhã) uma vez por semana para um gráfico fiel.",
    ctaLabel: "Ver Gráficos e Medalhas",
    actionType: "tab",
    targetTab: "evolucao",
    icon: Trophy,
  },
  {
    id: "perfil_objetivo",
    number: "09",
    category: "conta",
    categoryLabel: "Conta & Nuvem",
    title: "Perfil, Avaliação de 10 Pontos e Objetivo",
    summary:
      "Configure altura, peso meta, objetivo principal, foto de perfil e medidas detalhadas direita/esquerda.",
    whereToFind: "Aba Perfil & Medidas (ou tocando na sua foto no topo)",
    steps: [
      "Toque na sua foto de perfil no topo ou acesse a aba Perfil & Medidas.",
      "Atualize altura, idade, peso meta e frequência semanal de treinos para calibrar todos os cálculos do app.",
      "Defina seu objetivo principal (Emagrecer, Ganhar Massa ou Recomposição) — isso ajusta a Sombra Verde, a Nutri IA e o Personal IA.",
      "Preencha a avaliação completa de 10 medidas sempre que fizer uma avaliação física.",
    ],
    proTip:
      "Manter altura e peso meta corretos garante que os traços das fotos, a Sombra Verde e suas calorias fiquem muito mais precisos.",
    ctaLabel: "Abrir Perfil e Medidas",
    actionType: "tab",
    targetTab: "perfil",
    icon: User,
  },
  {
    id: "sincronizacao_nuvem",
    number: "10",
    category: "conta",
    categoryLabel: "Conta & Nuvem",
    title: "Sincronização Automática (Celular e Computador)",
    summary:
      "Tudo o que você faz no celular aparece automaticamente no computador e vice-versa em tempo real.",
    whereToFind: "Ativo automaticamente ao entrar na sua conta",
    steps: [
      "Entre com o mesmo e-mail ou usuário no celular e no computador.",
      "Fotos semanais, traços de circunferência, treinos, cargas, água, cardápios e lista de compras sincronizam sozinhos na nuvem.",
      "Ao trocar de aparelho ou voltar para a aba do app, seus dados mais recentes são atualizados automaticamente.",
      "Instale o app na tela inicial do celular (botão Instalar App) para abrir em tela cheia como aplicativo nativo.",
    ],
    proTip:
      "Tire as fotos de evolução direto pela câmera do celular e analise depois em tela grande no computador com todos os traços preservados.",
    ctaLabel: "Ver Minha Conta",
    actionType: "tab",
    targetTab: "perfil",
    icon: Cloud,
  },
];

const CATEGORY_FILTERS: { id: FeatureCategory; label: string }[] = [
  { id: "todas", label: "Todas (10)" },
  { id: "treinos", label: "Treinos" },
  { id: "nutricao", label: "Nutrição & Água" },
  { id: "evolucao", label: "Evolução & Fotos" },
  { id: "conta", label: "Conta & Nuvem" },
];

interface AppFeaturesGuideCardProps {
  onNavigateTab: (tab: TabId) => void;
  onStartTodayWorkout: () => void;
  onOpenWeeklySummary: () => void;
  onOpenWaterSettings: () => void;
}

export const AppFeaturesGuideCard: React.FC<AppFeaturesGuideCardProps> = ({
  onNavigateTab,
  onStartTodayWorkout,
  onOpenWeeklySummary,
  onOpenWaterSettings,
}) => {
  const [activeCategory, setActiveCategory] = useState<FeatureCategory>("todas");
  const [selectedId, setSelectedId] = useState<string>(APP_FEATURES_GUIDE[0].id);

  const filteredItems = useMemo(() => {
    if (activeCategory === "todas") return APP_FEATURES_GUIDE;
    return APP_FEATURES_GUIDE.filter((item) => item.category === activeCategory);
  }, [activeCategory]);

  const activeItem = useMemo(() => {
    return (
      filteredItems.find((item) => item.id === selectedId) ||
      filteredItems[0] ||
      APP_FEATURES_GUIDE[0]
    );
  }, [filteredItems, selectedId]);

  const activeIndex = filteredItems.findIndex((i) => i.id === activeItem.id);

  const handleRunFeatureAction = (item: AppFeatureGuideItem) => {
    if (item.actionType === "start_workout") {
      onStartTodayWorkout();
      return;
    }
    if (item.actionType === "weekly_summary") {
      onOpenWeeklySummary();
      return;
    }
    if (item.actionType === "water_settings") {
      onOpenWaterSettings();
      return;
    }
    if (item.targetTab) {
      onNavigateTab(item.targetTab);
    }
  };

  const handleStepSelection = (delta: number) => {
    if (filteredItems.length <= 1) return;
    const nextIdx =
      (activeIndex + delta + filteredItems.length) % filteredItems.length;
    setSelectedId(filteredItems[nextIdx].id);
  };

  const ActiveIcon = activeItem.icon;

  return (
    <section
      id="guia-funcionalidades-app"
      aria-label="Guia completo de funcionalidades do aplicativo e como usar"
      className="rounded-2xl bg-white dark:bg-[#151518] border border-[#E2E8F0] dark:border-[#26262B] overflow-hidden"
    >
      {/* Card Header + Clean Category Filter Bar */}
      <div className="p-5 sm:p-6 border-b border-[#E2E8F0] dark:border-[#26262B] flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#64748B] dark:text-[#A1A1AA]">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#FF6B00]">
              <Compass className="w-3.5 h-3.5" />
              <span>Guia Completo do App</span>
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {APP_FEATURES_GUIDE.length} recursos passo a passo
            </span>
          </div>
          <h2 className="mt-1 text-lg sm:text-xl font-extrabold text-[#0F172A] dark:text-white tracking-tight text-balance">
            Todas as Funcionalidades e Como Fazer
          </h2>
          <p className="mt-0.5 text-xs sm:text-sm text-[#475569] dark:text-[#A1A1AA] max-w-2xl">
            Selecione qualquer recurso abaixo para ver o passo a passo completo e ir direto para a tela certa.
          </p>
        </div>

        {/* Interactive Filter Tabs */}
        <div
          role="tablist"
          aria-label="Filtrar funcionalidades por categoria"
          className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#F1F5F9] dark:bg-[#0B0B0D] border border-[#E2E8F0] dark:border-[#26262B] self-start lg:self-auto"
        >
          {CATEGORY_FILTERS.map((cat) => {
            const isSelected = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => {
                  setActiveCategory(cat.id);
                  const nextList =
                    cat.id === "todas"
                      ? APP_FEATURES_GUIDE
                      : APP_FEATURES_GUIDE.filter((f) => f.category === cat.id);
                  if (
                    nextList.length > 0 &&
                    !nextList.some((f) => f.id === selectedId)
                  ) {
                    setSelectedId(nextList[0].id);
                  }
                }}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isSelected
                    ? "bg-white dark:bg-[#FF6B00] text-[#0F172A] dark:text-white shadow-2xs"
                    : "text-[#475569] dark:text-[#A1A1AA] hover:text-[#0F172A] dark:hover:text-white"
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* DESKTOP MASTER-DETAIL LAYOUT (lg+) */}
      <div className="hidden lg:grid lg:grid-cols-12 divide-x divide-[#E2E8F0] dark:divide-[#26262B]">
        {/* Left Directory List (5 cols) */}
        <div className="lg:col-span-5 divide-y divide-[#E2E8F0] dark:divide-[#26262B] max-h-[540px] overflow-y-auto">
          {filteredItems.map((item) => {
            const Icon = item.icon;
            const isActive = item.id === activeItem.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedId(item.id)}
                className={`w-full px-5 py-3.5 text-left flex items-start gap-3 transition-colors cursor-pointer ${
                  isActive
                    ? "bg-[#FFF7ED] dark:bg-[#1E140D]"
                    : "bg-white dark:bg-[#151518] hover:bg-[#F8FAFC] dark:hover:bg-[#1C1C21]"
                }`}
              >
                <span
                  className={`mt-0.5 font-mono text-xs font-bold tabular-nums shrink-0 ${
                    isActive
                      ? "text-[#FF6B00]"
                      : "text-[#94A3B8] dark:text-[#71717A]"
                  }`}
                >
                  {item.number}
                </span>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-sm font-bold leading-snug ${
                        isActive
                          ? "text-[#0F172A] dark:text-white"
                          : "text-[#1E293B] dark:text-[#E4E4E7]"
                      }`}
                    >
                      {item.title}
                    </span>
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        isActive
                          ? "text-[#FF6B00]"
                          : "text-[#94A3B8] dark:text-[#71717A]"
                      }`}
                    />
                  </div>
                  <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#A1A1AA] line-clamp-2 leading-relaxed">
                    {item.summary}
                  </p>
                </div>
              </button>
            );
          })}
        </div>

        {/* Right How-To Detail Pane (7 cols) */}
        <div className="lg:col-span-7 p-6 sm:p-7 flex flex-col justify-between gap-6 bg-[#FCFCFD] dark:bg-[#111114]">
          <div className="space-y-5">
            {/* Active Feature Header */}
            <div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#64748B] dark:text-[#A1A1AA]">
                <span className="font-mono font-bold tabular-nums text-[#FF6B00]">
                  Funcionalidade {activeItem.number} de{" "}
                  {String(APP_FEATURES_GUIDE.length).padStart(2, "0")}
                </span>
                <span aria-hidden="true">·</span>
                <span>{activeItem.categoryLabel}</span>
                <span aria-hidden="true">·</span>
                <span>{activeItem.whereToFind}</span>
              </div>

              <div className="mt-2 flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#FF6B00]/12 border border-[#FF6B00]/25 text-[#FF6B00] flex items-center justify-center shrink-0">
                  <ActiveIcon className="w-5 h-5" />
                </div>
                <h3 className="text-xl font-extrabold text-[#0F172A] dark:text-white tracking-tight">
                  {activeItem.title}
                </h3>
              </div>

              <p className="mt-2 text-sm text-[#475569] dark:text-[#D4D4D8] leading-relaxed">
                {activeItem.summary}
              </p>
            </div>

            {/* Numbered Step-by-Step Instructions */}
            <div className="pt-4 border-t border-[#E2E8F0] dark:border-[#26262B]">
              <h4 className="text-xs font-bold text-[#0F172A] dark:text-white mb-3">
                Como fazer passo a passo
              </h4>
              <ol className="space-y-3">
                {activeItem.steps.map((step, idx) => (
                  <li key={idx} className="flex items-start gap-3 text-sm">
                    <span className="w-6 h-6 rounded-lg bg-[#0F172A] dark:bg-[#FF6B00] text-white font-mono text-xs font-bold tabular-nums flex items-center justify-center shrink-0 mt-0.5">
                      {idx + 1}
                    </span>
                    <span className="text-[#334155] dark:text-[#E4E4E7] leading-relaxed">
                      {step}
                    </span>
                  </li>
                ))}
              </ol>
            </div>

            {/* Practical Tip Strip */}
            <div className="pt-4 border-t border-[#E2E8F0] dark:border-[#26262B]">
              <p className="text-xs text-[#475569] dark:text-[#A1A1AA] leading-relaxed">
                <strong className="font-bold text-[#0F172A] dark:text-white">
                  Dica prática:{" "}
                </strong>
                {activeItem.proTip}
              </p>
            </div>
          </div>

          {/* Action Footer: Primary Direct Jump + Prev/Next */}
          <div className="pt-4 border-t border-[#E2E8F0] dark:border-[#26262B] flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => handleRunFeatureAction(activeItem)}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#FF6B00] hover:bg-[#F97316] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
            >
              <span>{activeItem.ctaLabel}</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleStepSelection(-1)}
                disabled={filteredItems.length <= 1}
                aria-label="Funcionalidade anterior"
                className="min-h-[40px] px-3 py-2 rounded-xl bg-white dark:bg-[#151518] border border-[#E2E8F0] dark:border-[#26262B] hover:border-[#FF6B00] disabled:opacity-40 text-xs font-semibold text-[#0F172A] dark:text-white inline-flex items-center gap-1 transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>Anterior</span>
              </button>
              <button
                type="button"
                onClick={() => handleStepSelection(1)}
                disabled={filteredItems.length <= 1}
                aria-label="Próxima funcionalidade"
                className="min-h-[40px] px-3 py-2 rounded-xl bg-white dark:bg-[#151518] border border-[#E2E8F0] dark:border-[#26262B] hover:border-[#FF6B00] disabled:opacity-40 text-xs font-semibold text-[#0F172A] dark:text-white inline-flex items-center gap-1 transition-colors cursor-pointer"
              >
                <span>Próxima</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* MOBILE / TABLET EXPANDABLE LIST (< lg) */}
      <div className="lg:hidden divide-y divide-[#E2E8F0] dark:divide-[#26262B]">
        {filteredItems.map((item) => {
          const Icon = item.icon;
          const isOpen = item.id === activeItem.id;
          return (
            <div key={item.id} className="bg-white dark:bg-[#151518]">
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setSelectedId(item.id)}
                className={`w-full px-4 py-4 text-left flex items-start justify-between gap-3 transition-colors cursor-pointer ${
                  isOpen
                    ? "bg-[#FFF7ED] dark:bg-[#1E140D]"
                    : "hover:bg-[#F8FAFC] dark:hover:bg-[#1C1C21]"
                }`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <span className="mt-0.5 font-mono text-xs font-bold tabular-nums text-[#FF6B00] shrink-0">
                    {item.number}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[11px] text-[#64748B] dark:text-[#A1A1AA]">
                      <Icon className="w-3.5 h-3.5 text-[#FF6B00] shrink-0" />
                      <span>{item.categoryLabel}</span>
                    </div>
                    <h3 className="mt-0.5 text-sm font-bold text-[#0F172A] dark:text-white">
                      {item.title}
                    </h3>
                    <p className="mt-0.5 text-xs text-[#475569] dark:text-[#A1A1AA] leading-relaxed">
                      {item.summary}
                    </p>
                  </div>
                </div>
                <ChevronDown
                  className={`w-4 h-4 text-[#64748B] shrink-0 mt-1 transition-transform ${
                    isOpen ? "rotate-180 text-[#FF6B00]" : ""
                  }`}
                />
              </button>

              {isOpen && (
                <div className="px-4 pb-5 pt-3 bg-[#FCFCFD] dark:bg-[#111114] border-t border-[#E2E8F0] dark:border-[#26262B] space-y-4">
                  <p className="text-[11px] text-[#64748B] dark:text-[#A1A1AA]">
                    <strong className="text-[#0F172A] dark:text-white">
                      Onde encontrar:{" "}
                    </strong>
                    {item.whereToFind}
                  </p>

                  <div>
                    <h4 className="text-xs font-bold text-[#0F172A] dark:text-white mb-2.5">
                      Como fazer passo a passo
                    </h4>
                    <ol className="space-y-2.5">
                      {item.steps.map((step, idx) => (
                        <li key={idx} className="flex items-start gap-2.5 text-xs">
                          <span className="w-5 h-5 rounded-md bg-[#0F172A] dark:bg-[#FF6B00] text-white font-mono text-[11px] font-bold tabular-nums flex items-center justify-center shrink-0 mt-0.5">
                            {idx + 1}
                          </span>
                          <span className="text-[#334155] dark:text-[#E4E4E7] leading-relaxed">
                            {step}
                          </span>
                        </li>
                      ))}
                    </ol>
                  </div>

                  <p className="text-xs text-[#475569] dark:text-[#A1A1AA] leading-relaxed pt-2 border-t border-[#E2E8F0] dark:border-[#26262B]">
                    <strong className="text-[#0F172A] dark:text-white">
                      Dica prática:{" "}
                    </strong>
                    {item.proTip}
                  </p>

                  <button
                    type="button"
                    onClick={() => handleRunFeatureAction(item)}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#FF6B00] hover:bg-[#F97316] text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <span>{item.ctaLabel}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
};
