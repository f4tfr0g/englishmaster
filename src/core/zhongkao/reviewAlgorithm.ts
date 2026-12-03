/**
 * 初中英语中考复习算法逻辑框架（纯函数模块，零教材硬编码）
 *
 * 三轮复习自适应调度框架：
 * - 第一轮（距中考 > 120 天）：教材夯基与词汇语法扫盲（优先未学单元 + 基础高频词句）
 * - 第二轮（45 < 距中考 <= 120 天）：专题突破与错题清零（语法/完形/阅读/听力按薄弱权重集中攻坚）
 * - 第三轮（距中考 <= 45 天）：真题模拟与高频考点保分冲刺（优先考纲高权重 + 错题防复发 + 限时套卷）
 */

import type {
  CoreMistakeItem,
  CoreModuleId,
  KnowledgeDimensionStats,
} from '../contracts/modules';

export type ZhongkaoReviewStageId = 'round1_foundation' | 'round2_special' | 'round3_sprint';

export interface ZhongkaoKnowledgeMetadata {
  knowledgeId: string;
  label: string;
  moduleId: CoreModuleId;
  bookId?: string;
  unitId?: string;
  examWeight: number; // 1..5
}

export interface ZhongkaoReviewPlanInput {
  studentId: string;
  daysUntilExam: number;
  dailyGoalMinutes: number;
  knowledgeCatalog: ZhongkaoKnowledgeMetadata[];
  knowledgeStats: KnowledgeDimensionStats[];
  mistakes: CoreMistakeItem[];
  now?: number;
}

export interface ZhongkaoPriorityTarget {
  knowledgeId: string;
  label: string;
  moduleId: CoreModuleId;
  bookId?: string;
  unitId?: string;
  examWeight: number;
  accuracyPct: number;
  activeMistakeCount: number;
  priorityScore: number; // 0..100
  recommendedActionZh: string;
}

export interface ZhongkaoDailyTask {
  dayIndex: number; // 1..7
  dayLabel: string;
  focusModuleId: CoreModuleId;
  focusModuleLabelZh: string;
  titleZh: string;
  targetKnowledgeIds: string[];
  estimatedMinutes: number;
  difficultyTarget: 'basic' | 'intermediate' | 'advanced' | 'zhongkao';
  rationaleZh: string;
}

export interface ZhongkaoReviewPlanResult {
  studentId: string;
  generatedAt: number;
  daysUntilExam: number;
  dailyGoalMinutes: number;
  stage: {
    id: ZhongkaoReviewStageId;
    titleZh: string;
    strategyZh: string;
    allocation: {
      vocabularyPct: number;
      grammarPct: number;
      readingClozePct: number;
      listeningWritingPct: number;
    };
  };
  readinessScore: number; // 0..100 综合备考就绪度
  weakTargets: ZhongkaoPriorityTarget[];
  sevenDaySchedule: ZhongkaoDailyTask[];
}

const MODULE_LABELS_ZH: Record<CoreModuleId, string> = {
  vocabulary: '词汇记忆',
  grammar: '语法专项',
  pronunciation: '语音辨析',
  listening: '听力理解',
  speaking: '口语表达',
  reading: '阅读与完形',
  writing: '写作表达',
  quiz: '真题模考',
  mistakes: '错题清零',
};

export function resolveZhongkaoStage(daysUntilExam: number): ZhongkaoReviewPlanResult['stage'] {
  if (daysUntilExam > 120) {
    return {
      id: 'round1_foundation',
      titleZh: '第一轮：六册教材夯基与核心词汇扫盲',
      strategyZh: '按七上至九下单元主线稳步推进，优先补齐未学知识点与高频基础语法，夯实词汇底座。',
      allocation: {
        vocabularyPct: 35,
        grammarPct: 30,
        readingClozePct: 20,
        listeningWritingPct: 15,
      },
    };
  }
  if (daysUntilExam > 45) {
    return {
      id: 'round2_special',
      titleZh: '第二轮：语法专题突破与完形阅读提分',
      strategyZh: '围绕中考高频语法与阅读/完形失分点定向强化，配合错题周期复现实现薄弱项清零。',
      allocation: {
        vocabularyPct: 20,
        grammarPct: 30,
        readingClozePct: 35,
        listeningWritingPct: 15,
      },
    };
  }
  return {
    id: 'round3_sprint',
    titleZh: '第三轮：中考真题模拟与高权重考点冲刺',
    strategyZh: '以限时真题套卷与高权重易错点复盘为核心，保持做题节奏并消除高频失误。',
    allocation: {
      vocabularyPct: 15,
      grammarPct: 20,
      readingClozePct: 40,
      listeningWritingPct: 25,
    },
  };
}

export function generateZhongkaoReviewPlan(
  input: ZhongkaoReviewPlanInput,
): ZhongkaoReviewPlanResult {
  const now = input.now ?? Date.now();
  const daysUntilExam = Math.max(1, Math.round(input.daysUntilExam));
  const dailyGoalMinutes = Math.max(15, Math.min(180, Math.round(input.dailyGoalMinutes || 30)));
  const stage = resolveZhongkaoStage(daysUntilExam);

  const statsMap = new Map<string, KnowledgeDimensionStats>();
  for (const st of input.knowledgeStats) {
    statsMap.set(st.knowledgeId, st);
  }

  const activeMistakeByKnowledge = new Map<string, number>();
  for (const m of input.mistakes) {
    if (m.mastered) continue;
    activeMistakeByKnowledge.set(
      m.knowledgeId,
      (activeMistakeByKnowledge.get(m.knowledgeId) ?? 0) + m.wrongCount,
    );
  }

  // 计算各知识点中考复习优先级得分 (0..100)
  const scoredTargets: ZhongkaoPriorityTarget[] = input.knowledgeCatalog.map((meta) => {
    const stat = statsMap.get(meta.knowledgeId);
    const accuracyPct = stat && stat.attemptCount > 0 ? stat.accuracyPct : 0;
    const activeMistakeCount = activeMistakeByKnowledge.get(meta.knowledgeId) ?? 0;
    const examWeight = Math.max(1, Math.min(5, meta.examWeight || 3));

    // 考纲权重分 (0..35)
    const examScore = (examWeight / 5) * 35;

    // 薄弱缺口分 (0..40)
    let gapScore = 24;
    if (!stat || stat.attemptCount === 0) {
      gapScore = stage.id === 'round1_foundation' ? 34 : 26;
    } else if (stat.progressLevel === 'not_mastered') {
      gapScore = 36 + ((100 - accuracyPct) / 100) * 4;
    } else if (stat.progressLevel === 'vague') {
      gapScore = 24 + ((100 - accuracyPct) / 100) * 8;
    } else {
      gapScore = Math.max(4, ((100 - accuracyPct) / 100) * 14);
    }

    // 错题积压分 (0..25)
    const mistakeScore = Math.min(25, activeMistakeCount * 7);

    const priorityScore = Number(Math.min(100, examScore + gapScore + mistakeScore).toFixed(1));

    let recommendedActionZh = '保持巩固并衔接中考难度变式题';
    if (activeMistakeCount > 0) {
      recommendedActionZh = `优先复盘 ${activeMistakeCount} 次历史错题并完成同类变式巩固`;
    } else if (!stat || stat.attemptCount === 0) {
      recommendedActionZh = '完成首轮知识点精讲与基础诊断测验';
    } else if (stat.progressLevel === 'not_mastered') {
      recommendedActionZh = `正确率仅 ${accuracyPct}%，回溯核心规则后进行专项强化`;
    } else if (stat.progressLevel === 'vague') {
      recommendedActionZh = '针对易混辨析点开展 5 题微专题训练';
    }

    return {
      knowledgeId: meta.knowledgeId,
      label: meta.label,
      moduleId: meta.moduleId,
      bookId: meta.bookId,
      unitId: meta.unitId,
      examWeight,
      accuracyPct,
      activeMistakeCount,
      priorityScore,
      recommendedActionZh,
    };
  });

  scoredTargets.sort(
    (a, b) =>
      b.priorityScore - a.priorityScore ||
      b.examWeight - a.examWeight ||
      a.knowledgeId.localeCompare(b.knowledgeId),
  );

  // 计算综合备考就绪度 (0..100)
  let readinessScore = 0;
  if (input.knowledgeCatalog.length > 0) {
    let weightedSum = 0;
    let totalWeight = 0;
    for (const meta of input.knowledgeCatalog) {
      const w = Math.max(1, Math.min(5, meta.examWeight || 3));
      const stat = statsMap.get(meta.knowledgeId);
      const levelScore =
        !stat || stat.attemptCount === 0
          ? 0
          : stat.progressLevel === 'mastered'
            ? 100
            : stat.progressLevel === 'vague'
              ? 60
              : Math.max(20, stat.accuracyPct * 0.5);
      weightedSum += levelScore * w;
      totalWeight += w;
    }
    const baseReadiness = totalWeight > 0 ? weightedSum / totalWeight : 0;
    const totalActiveMistakes = Array.from(activeMistakeByKnowledge.values()).reduce(
      (sum, v) => sum + v,
      0,
    );
    readinessScore = Math.max(0, Math.min(100, Math.round(baseReadiness - totalActiveMistakes * 2)));
  }

  // 生成 7 天动态复习排程（根据阶段自动调整模块与难度梯度）
  const stageModuleCycle: CoreModuleId[] =
    stage.id === 'round1_foundation'
      ? ['vocabulary', 'grammar', 'reading', 'listening', 'vocabulary', 'grammar', 'quiz']
      : stage.id === 'round2_special'
        ? ['grammar', 'reading', 'mistakes', 'listening', 'grammar', 'reading', 'quiz']
        : ['reading', 'mistakes', 'quiz', 'listening', 'grammar', 'mistakes', 'quiz'];

  const difficultyByStage: Record<
    ZhongkaoReviewStageId,
    'basic' | 'intermediate' | 'advanced' | 'zhongkao'
  > = {
    round1_foundation: 'basic',
    round2_special: 'intermediate',
    round3_sprint: 'zhongkao',
  };

  const dayNames = ['第 1 天', '第 2 天', '第 3 天', '第 4 天', '第 5 天', '第 6 天', '第 7 天'];
  const sevenDaySchedule: ZhongkaoDailyTask[] = stageModuleCycle.map((mod, idx) => {
    const matchingTargets = scoredTargets
      .filter((t) => (mod === 'mistakes' || mod === 'quiz' ? true : t.moduleId === mod))
      .slice(0, 2);
    const fallbackTargets = matchingTargets.length > 0 ? matchingTargets : scoredTargets.slice(0, 2);

    const targetLabels = fallbackTargets.map((t) => t.label).join('、') || '综合核心考点';
    const titleZh =
      mod === 'quiz'
        ? stage.id === 'round3_sprint'
          ? '中考全真限时模拟检测与失分复盘'
          : '阶段综合小测与薄弱点再诊断'
        : mod === 'mistakes'
          ? `错题本清零专项：${targetLabels}`
          : `${MODULE_LABELS_ZH[mod]}强化：${targetLabels}`;

    const rationaleZh =
      mod === 'mistakes'
        ? '依据错题频次降序重练，防止同类考点在考场反复失分。'
        : mod === 'quiz'
          ? '以周为单位检验掌握度变化，动态更新下周推题权重。'
          : `聚焦当前阶段高优先级考点（最高权重 ${fallbackTargets[0]?.priorityScore ?? 60} 分）。`;

    return {
      dayIndex: idx + 1,
      dayLabel: dayNames[idx],
      focusModuleId: mod,
      focusModuleLabelZh: MODULE_LABELS_ZH[mod],
      titleZh,
      targetKnowledgeIds: fallbackTargets.map((t) => t.knowledgeId),
      estimatedMinutes: mod === 'quiz' ? Math.min(60, dailyGoalMinutes + 10) : dailyGoalMinutes,
      difficultyTarget: mod === 'quiz' && stage.id !== 'round1_foundation'
        ? 'zhongkao'
        : difficultyByStage[stage.id],
      rationaleZh,
    };
  });

  return {
    studentId: input.studentId,
    generatedAt: now,
    daysUntilExam,
    dailyGoalMinutes,
    stage,
    readinessScore,
    weakTargets: scoredTargets.slice(0, 8),
    sevenDaySchedule,
  };
}
