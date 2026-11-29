import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Clock, RotateCcw, XCircle } from 'lucide-react';
import type { MistakeRecord, QuizAttemptRecord, QuizQuestion } from '../types/learning';
import { gradeQuizAttempt, type GradedQuizResult } from '../utils/quizEngine';

export interface QuizLaunchPreset {
  mode: 'sequential' | 'random' | 'timed' | 'topic' | 'mistakes' | 'unit' | 'mock';
  title: string;
  questionIds?: string[];
  moduleFilter?: QuizQuestion['module'] | 'all';
  unitId?: string;
  timeLimitMin?: number;
}

const QUESTION_TYPE_LABELS: Record<QuizQuestion['type'], string> = {
  single_choice: '单选题',
  multiple_choice: '多选题',
  true_false: '判断题',
  fill_blank: '填空题',
  spelling: '单词拼写题',
  word_order: '连词成句',
  error_correction: '单句改错',
  phonetic_match: '音标辨析',
};

interface UnifiedQuizViewProps {
  questions: QuizQuestion[];
  mistakes: MistakeRecord[];
  initialPreset: QuizLaunchPreset | null;
  onCompleteQuiz: (graded: GradedQuizResult, attempt: QuizAttemptRecord) => void;
  onGoToMistakes: () => void;
}

export const UnifiedQuizView: React.FC<UnifiedQuizViewProps> = ({
  questions,
  mistakes,
  initialPreset,
  onCompleteQuiz,
  onGoToMistakes,
}) => {
  const [selectedMode, setSelectedMode] = useState<QuizLaunchPreset['mode']>(
    initialPreset?.mode ?? 'sequential',
  );
  const [moduleFilter, setModuleFilter] = useState<QuizQuestion['module'] | 'all'>(
    initialPreset?.moduleFilter ?? 'all',
  );
  const [quizTitle, setQuizTitle] = useState<string>(initialPreset?.title ?? '综合顺序练习');
  const [activeQuestions, setActiveQuestions] = useState<QuizQuestion[]>([]);
  const [started, setStarted] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string | string[]>>({});
  const [gradedResult, setGradedResult] = useState<GradedQuizResult | null>(null);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [timeLimitSec, setTimeLimitSec] = useState<number | null>(null);

  const launchQuiz = (preset: QuizLaunchPreset) => {
    let pool = [...questions];
    if (preset.questionIds && preset.questionIds.length > 0) {
      const idSet = new Set(preset.questionIds);
      pool = pool.filter((q) => idSet.has(q.id));
    } else if (preset.unitId) {
      pool = pool.filter((q) => q.unitId === preset.unitId);
    } else if (preset.mode === 'mistakes') {
      const errIds = new Set(mistakes.filter((m) => !m.mastered).map((m) => m.questionId));
      pool = pool.filter((q) => errIds.has(q.id));
    } else if (preset.moduleFilter && preset.moduleFilter !== 'all') {
      pool = pool.filter((q) => q.module === preset.moduleFilter);
    }

    if (preset.mode === 'random' || preset.mode === 'mock') {
      pool = [...pool].sort((a, b) => a.id.localeCompare(b.id)).reverse().slice(0, 10);
    }

    setSelectedMode(preset.mode);
    setQuizTitle(preset.title);
    setActiveQuestions(pool);
    setCurrentIndex(0);
    setAnswers({});
    setGradedResult(null);
    setConfirmSubmit(false);
    setElapsedSec(0);
    setTimeLimitSec(preset.timeLimitMin ? preset.timeLimitMin * 60 : null);
    setStarted(true);
  };

  useEffect(() => {
    if (initialPreset) {
      launchQuiz(initialPreset);
    }
  }, [initialPreset]);

  useEffect(() => {
    if (!started || gradedResult) return;
    const id = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [started, gradedResult]);

  const handleFinishSubmit = () => {
    const graded = gradeQuizAttempt(activeQuestions, answers);
    setGradedResult(graded);
    setConfirmSubmit(false);
    const attempt: QuizAttemptRecord = {
      id: `att-${Date.now()}`,
      mode: selectedMode,
      title: quizTitle,
      score: graded.score,
      totalPoints: graded.totalPoints,
      correctCount: graded.correctCount,
      totalCount: graded.totalCount,
      durationSec: Math.max(1, elapsedSec),
      timestamp: Date.now(),
      moduleBreakdown: graded.moduleBreakdown,
    };
    onCompleteQuiz(graded, attempt);
  };

  useEffect(() => {
    if (timeLimitSec && elapsedSec >= timeLimitSec && started && !gradedResult && activeQuestions.length > 0) {
      handleFinishSubmit();
    }
  }, [elapsedSec, timeLimitSec, started, gradedResult]);

  const currentQuestion = activeQuestions[currentIndex];
  const answeredCount = useMemo(
    () => activeQuestions.filter((q) => {
      const a = answers[q.id];
      return Array.isArray(a) ? a.length > 0 : Boolean(a && a.trim());
    }).length,
    [activeQuestions, answers],
  );

  // Lobby / Mode Selector
  if (!started) {
    const activeMistakeCount = mistakes.filter((m) => !m.mastered).length;
    return (
      <div className="space-y-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div>
            <h2 className="font-display text-xl font-bold text-slate-900">统一练习与测试引擎</h2>
            <p className="text-sm text-slate-600 mt-1">
              支持单选、判断、填空、拼写、连词成句与改错等题型。所有题目均标明来源（当前示范题库均为「系统原创」），答错题目自动同步至错题本。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <label className="text-xs text-slate-600 flex items-center gap-2">
              <span>题库模块筛选</span>
              <select
                aria-label="选择题库模块"
                value={moduleFilter}
                onChange={(e) => setModuleFilter(e.target.value as QuizQuestion['module'] | 'all')}
                className="border border-slate-200 rounded-lg px-3 py-1.5 text-sm bg-white text-slate-900"
              >
                <option value="all">全部模块 ({questions.length} 题)</option>
                <option value="vocabulary">词汇专项</option>
                <option value="grammar">语法专项</option>
                <option value="pronunciation">语音辨析</option>
                <option value="listening">听力理解</option>
                <option value="reading">阅读理解</option>
                <option value="zhongkao">中考综合</option>
              </select>
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[
            {
              mode: 'sequential' as const,
              title: '顺序练习',
              desc: '按筛选模块依次作答，系统巩固每个知识点',
              action: () =>
                launchQuiz({
                  mode: 'sequential',
                  title: '顺序专项练习',
                  moduleFilter,
                }),
            },
            {
              mode: 'random' as const,
              title: '随机抽题 (10题)',
              desc: '从当前题库抽取最多10题进行综合训练',
              action: () =>
                launchQuiz({
                  mode: 'random',
                  title: '随机巩固测验',
                  moduleFilter,
                }),
            },
            {
              mode: 'timed' as const,
              title: '限时挑战 (5分钟)',
              desc: '开启倒计时限时作答，训练考场时间把控能力',
              action: () =>
                launchQuiz({
                  mode: 'timed',
                  title: '5分钟限时挑战',
                  moduleFilter,
                  timeLimitMin: 5,
                }),
            },
            {
              mode: 'mistakes' as const,
              title: `错题重练 (${activeMistakeCount} 题)`,
              desc: '专门调取错题本中尚未掌握的题目再次检测',
              action: () =>
                launchQuiz({
                  mode: 'mistakes',
                  title: '错题本专项重练',
                }),
            },
          ].map((card) => (
            <div
              key={card.mode}
              className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
            >
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900">{card.title}</h3>
                <p className="text-xs text-slate-600 mt-1">{card.desc}</p>
              </div>
              <button
                type="button"
                onClick={card.action}
                className="w-full py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors"
              >
                开始作答
              </button>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (activeQuestions.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-4">
        <div className="text-base font-medium text-slate-800">当前筛选条件或错题队列下暂无题目</div>
        <button
          type="button"
          onClick={() => setStarted(false)}
          className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg"
        >
          返回选择其他练习模式
        </button>
      </div>
    );
  }

  // Results Screen
  if (gradedResult) {
    return (
      <div className="space-y-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs text-slate-500">{quizTitle} · 自动判分报告</div>
            <div className="flex items-baseline gap-3">
              <span className="font-display text-3xl font-bold font-mono tabular-nums text-blue-700">
                {gradedResult.score} / {gradedResult.totalPoints} 分
              </span>
              <span className="text-sm text-slate-600 tabular-nums">
                正确 {gradedResult.correctCount} / {gradedResult.totalCount} 题 · 正确率{' '}
                {gradedResult.accuracyPct}%
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onGoToMistakes}
              className="px-4 py-2 text-xs font-medium text-amber-800 bg-amber-50 hover:bg-amber-100 rounded-lg"
            >
              前往错题本复习
            </button>
            <button
              type="button"
              onClick={() => setStarted(false)}
              className="px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>返回练习中心</span>
            </button>
          </div>
        </div>

        <div className="space-y-3">
          {gradedResult.items.map((item, idx) => (
            <div
              key={item.question.id}
              className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-500">
                  第 {idx + 1} 题 · {item.question.knowledgeLabel} · 来源：{item.question.source}
                </span>
                <span
                  className={`flex items-center gap-1 font-medium ${
                    item.isCorrect ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {item.isCorrect ? (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>正确 (+{item.earnedPoints}分)</span>
                    </>
                  ) : (
                    <>
                      <XCircle className="w-4 h-4" />
                      <span>错误（已自动记入错题本）</span>
                    </>
                  )}
                </span>
              </div>
              <div className="text-sm font-medium text-slate-900 whitespace-pre-line">
                {item.question.prompt}
              </div>
              <div className="text-xs space-y-1 bg-slate-50 rounded-lg p-3">
                <div>
                  你的答案：<strong className="text-slate-900">{item.userAnswer || '（未作答）'}</strong>
                  <span className="mx-2 text-slate-300">|</span>
                  正确答案：
                  <strong className="text-emerald-700">
                    {Array.isArray(item.question.correctAnswer)
                      ? item.question.correctAnswer.join(' / ')
                      : item.question.correctAnswer}
                  </strong>
                </div>
                <div className="text-slate-600">解析：{item.question.explanationZh}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Active Answering Screen
  const remainingSec = timeLimitSec ? Math.max(0, timeLimitSec - elapsedSec) : null;

  return (
    <div className="space-y-6">
      {/* Top Progress Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-xs text-slate-500">{quizTitle}</div>
          <div className="text-sm font-semibold text-slate-900 tabular-nums">
            第 {currentIndex + 1} / {activeQuestions.length} 题 · 已作答 {answeredCount} 题
          </div>
        </div>

        <div className="flex items-center gap-3">
          {remainingSec !== null ? (
            <span className="text-xs font-mono tabular-nums text-amber-700 flex items-center gap-1">
              <Clock className="w-4 h-4" />
              剩余 {Math.floor(remainingSec / 60)}:{String(remainingSec % 60).padStart(2, '0')}
            </span>
          ) : (
            <span className="text-xs font-mono tabular-nums text-slate-500 flex items-center gap-1">
              <Clock className="w-4 h-4" />
              用时 {Math.floor(elapsedSec / 60)}:{String(elapsedSec % 60).padStart(2, '0')}
            </span>
          )}
          <button
            type="button"
            onClick={() => setStarted(false)}
            className="px-3 py-1.5 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg"
          >
            退出练习
          </button>
        </div>
      </div>

      {/* Question Card */}
      {currentQuestion && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>
              {currentQuestion.knowledgeLabel} · 分值 {currentQuestion.points} 分 · 来源：
              {currentQuestion.source}
            </span>
            <span>题型：{QUESTION_TYPE_LABELS[currentQuestion.type] ?? currentQuestion.type}</span>
          </div>

          <div className="text-base font-medium text-slate-900 whitespace-pre-line leading-relaxed">
            {currentQuestion.prompt}
          </div>

          {currentQuestion.options && currentQuestion.options.length > 0 ? (
            <div className="grid grid-cols-1 gap-2.5">
              {currentQuestion.options.map((opt) => {
                const chosen = answers[currentQuestion.id] === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() =>
                      setAnswers((prev) => ({ ...prev, [currentQuestion.id]: opt }))
                    }
                    className={`p-3.5 text-left text-sm rounded-xl border transition-colors ${
                      chosen
                        ? 'border-blue-600 bg-blue-50 text-blue-950 font-medium'
                        : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>
          ) : (
            <div>
              <label htmlFor="quiz-text-answer" className="block text-xs text-slate-500 mb-1.5">
                请输入完整答案
              </label>
              <input
                id="quiz-text-answer"
                type="text"
                value={(answers[currentQuestion.id] as string) ?? ''}
                onChange={(e) =>
                  setAnswers((prev) => ({ ...prev, [currentQuestion.id]: e.target.value }))
                }
                placeholder="在此输入答案..."
                className="w-full border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-900"
              />
            </div>
          )}

          {/* Question Navigation + Submit */}
          <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={currentIndex === 0}
                onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 rounded-lg"
              >
                上一题
              </button>
              <button
                type="button"
                disabled={currentIndex >= activeQuestions.length - 1}
                onClick={() =>
                  setCurrentIndex((i) => Math.min(activeQuestions.length - 1, i + 1))
                }
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 rounded-lg"
              >
                下一题
              </button>
            </div>

            {!confirmSubmit ? (
              <button
                type="button"
                onClick={() => setConfirmSubmit(true)}
                className="px-5 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
              >
                提交答卷
              </button>
            ) : (
              <div className="flex items-center gap-2 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-lg">
                <span className="text-xs text-amber-900">
                  确认交卷？（已答 {answeredCount}/{activeQuestions.length} 题）
                </span>
                <button
                  type="button"
                  onClick={handleFinishSubmit}
                  className="px-3 py-1 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded"
                >
                  确认交卷
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmSubmit(false)}
                  className="px-2 py-1 text-xs text-slate-600 hover:text-slate-900"
                >
                  取消
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Answer Card Grid */}
      <div className="bg-white border border-slate-200 rounded-xl p-4">
        <div className="text-xs text-slate-500 mb-2">答题卡（点击题号跳转）</div>
        <div className="flex flex-wrap gap-2">
          {activeQuestions.map((q, idx) => {
            const isAns = Boolean(answers[q.id]);
            const isCur = idx === currentIndex;
            return (
              <button
                key={q.id}
                type="button"
                onClick={() => setCurrentIndex(idx)}
                className={`w-8 h-8 rounded-lg text-xs font-mono tabular-nums border ${
                  isCur
                    ? 'border-blue-600 bg-blue-600 text-white'
                    : isAns
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 bg-white text-slate-600'
                }`}
              >
                {idx + 1}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
