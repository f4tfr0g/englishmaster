import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateZhongkaoReviewPlan,
  resolveZhongkaoStage,
  type ZhongkaoKnowledgeMetadata,
} from './reviewAlgorithm';
import type { CoreMistakeItem, KnowledgeDimensionStats } from '../contracts/modules';

const CATALOG: ZhongkaoKnowledgeMetadata[] = [
  { knowledgeId: 'kp_passive', label: '被动语态', moduleId: 'grammar', examWeight: 5 },
  { knowledgeId: 'kp_vocab', label: '高频动词搭配', moduleId: 'vocabulary', examWeight: 4 },
  { knowledgeId: 'kp_reading', label: '阅读细节推理', moduleId: 'reading', examWeight: 5 },
  { knowledgeId: 'kp_listening', label: '听力意图理解', moduleId: 'listening', examWeight: 3 },
];

const STATS: KnowledgeDimensionStats[] = [
  {
    knowledgeId: 'kp_passive',
    knowledgeLabel: '被动语态',
    moduleId: 'grammar',
    attemptCount: 4,
    correctCount: 1,
    wrongCount: 3,
    accuracyPct: 25,
    averageScoreRatio: 0.25,
    totalDurationSeconds: 100,
    lastPracticedAt: Date.now() - 10000,
    progressLevel: 'not_mastered',
  },
  {
    knowledgeId: 'kp_vocab',
    knowledgeLabel: '高频动词搭配',
    moduleId: 'vocabulary',
    attemptCount: 5,
    correctCount: 5,
    wrongCount: 0,
    accuracyPct: 100,
    averageScoreRatio: 1,
    totalDurationSeconds: 80,
    lastPracticedAt: Date.now() - 5000,
    progressLevel: 'mastered',
  },
];

const MISTAKES: CoreMistakeItem[] = [
  {
    mistakeId: 'mk_1',
    studentId: 'stu_1',
    exerciseId: 'ex_1',
    kind: 'single_choice',
    moduleId: 'grammar',
    difficulty: 'zhongkao',
    knowledgeId: 'kp_passive',
    knowledgeLabel: '被动语态',
    prompt: 'More trees ____ next year.',
    lastUserAnswer: 'A',
    correctAnswer: 'D',
    explanationZh: '将来时被动。',
    tags: ['语法'],
    wrongCount: 2,
    firstWrongAt: Date.now() - 20000,
    lastWrongAt: Date.now() - 10000,
    mastered: false,
    isFavorite: false,
  },
];

test('resolveZhongkaoStage maps daysUntilExam to round 1, round 2, and round 3 accurately', () => {
  assert.equal(resolveZhongkaoStage(180).id, 'round1_foundation');
  assert.equal(resolveZhongkaoStage(90).id, 'round2_special');
  assert.equal(resolveZhongkaoStage(30).id, 'round3_sprint');
});

test('generateZhongkaoReviewPlan prioritizes high-weight weak knowledge with active mistakes and produces a 7-day schedule', () => {
  const plan = generateZhongkaoReviewPlan({
    studentId: 'stu_1',
    daysUntilExam: 30,
    dailyGoalMinutes: 40,
    knowledgeCatalog: CATALOG,
    knowledgeStats: STATS,
    mistakes: MISTAKES,
  });

  assert.equal(plan.stage.id, 'round3_sprint');
  assert.equal(plan.sevenDaySchedule.length, 7);
  assert.equal(plan.weakTargets[0].knowledgeId, 'kp_passive');
  assert.ok(plan.weakTargets[0].priorityScore > plan.weakTargets[plan.weakTargets.length - 1].priorityScore);
  assert.equal(plan.sevenDaySchedule[0].difficultyTarget, 'zhongkao');
  assert.ok(plan.readinessScore >= 0 && plan.readinessScore <= 100);
});
