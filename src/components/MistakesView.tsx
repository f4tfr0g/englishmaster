import React, { useMemo, useState } from 'react';
import { CheckCircle2, RotateCcw, Star, Trash2 } from 'lucide-react';
import type { MistakeRecord, NavSectionId, QuizAttemptRecord, QuizQuestion } from '../types/learning';
import { analyzeWeaknesses } from '../utils/quizEngine';

interface MistakesViewProps {
  mistakes: MistakeRecord[];
  questions: QuizQuestion[];
  quizAttempts: QuizAttemptRecord[];
  onMarkMastered: (mistakeId: string, mastered: boolean) => void;
  onToggleFavorite: (mistakeId: string) => void;
  onDeleteMistake: (mistakeId: string) => void;
  onStartMistakeQuiz: () => void;
  onNavigateModule: (section: NavSectionId) => void;
}

const MODULE_LABELS: Record<string, string> = {
  vocabulary: '词汇',
  grammar: '语法',
  pronunciation: '发音',
  listening: '听力',
  reading: '阅读',
  zhongkao: '中考专项',
};

export const MistakesView: React.FC<MistakesViewProps> = ({
  mistakes,
  questions,
  quizAttempts,
  onMarkMastered,
  onToggleFavorite,
  onDeleteMistake,
  onStartMistakeQuiz,
  onNavigateModule,
}) => {
  const [moduleFilter, setModuleFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'active' | 'mastered' | 'all'>('active');
  const [sortBy, setSortBy] = useState<'recent' | 'count'>('recent');
  const [retryInputs, setRetryInputs] = useState<Record<string, string>>({});
  const [retryFeedback, setRetryFeedback] = useState<Record<string, boolean | null>>({});

  const weaknesses = useMemo(
    () => analyzeWeaknesses(mistakes, quizAttempts),
    [mistakes, quizAttempts],
  );

  const filteredMistakes = useMemo(() => {
    const list = mistakes.filter((m) => {
      if (moduleFilter !== 'all' && m.module !== moduleFilter) return false;
      if (statusFilter === 'active' && m.mastered) return false;
      if (statusFilter === 'mastered' && !m.mastered) return false;
      return true;
    });
    return list.sort((a, b) =>
      sortBy === 'count' ? b.wrongCount - a.wrongCount : b.lastWrongAt - a.lastWrongAt,
    );
  }, [mistakes, moduleFilter, statusFilter, sortBy]);

  const activeCount = mistakes.filter((m) => !m.mastered).length;

  const handleInlineRetry = (m: MistakeRecord) => {
    const input = (retryInputs[m.id] ?? '').trim().toLowerCase();
    if (!input) return;
    const linkedQ = questions.find((q) => q.id === m.questionId);
    const validTargets = linkedQ
      ? (Array.isArray(linkedQ.correctAnswer) ? linkedQ.correctAnswer : [linkedQ.correctAnswer])
      : [m.correctAnswer];
    const isOk = validTargets.some((ans) => ans.trim().toLowerCase() === input);
    setRetryFeedback((prev) => ({ ...prev, [m.id]: isOk }));
    if (isOk) {
      onMarkMastered(m.id, true);
    }
  };

  return (
    <div className="space-y-6">
      {/* Weakness Insights Panel */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-bold text-slate-900">
              错题本与薄弱点智能分析
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              当前待订正错题 <strong className="font-mono tabular-nums text-slate-900">{activeCount}</strong> 题 ·
              已掌握 <strong className="font-mono tabular-nums text-emerald-700">{mistakes.length - activeCount}</strong> 题
            </p>
          </div>
          {activeCount > 0 && (
            <button
              type="button"
              onClick={onStartMistakeQuiz}
              className="px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>一键重练所有错题</span>
            </button>
          )}
        </div>

        {weaknesses.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {weaknesses.map((w, idx) => (
              <div key={idx} className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-2">
                <div className="text-xs text-amber-800 font-medium">
                  薄弱项 · 累计错误 {w.mistakeCount} 次
                </div>
                <div className="text-sm font-semibold text-slate-900">{w.knowledgeLabel}</div>
                <div className="text-xs text-slate-600">{w.recommendedAction}</div>
                <button
                  type="button"
                  onClick={() =>
                    onNavigateModule(
                      w.module === 'grammar'
                        ? 'grammar'
                        : w.module === 'pronunciation'
                          ? 'pronunciation'
                          : w.module === 'vocabulary'
                            ? 'vocabulary'
                            : 'quiz',
                    )
                  }
                  className="text-xs font-medium text-blue-600 hover:text-blue-700"
                >
                  前往对应模块巩固 →
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg p-4">
            暂无薄弱项告警。当你完成测验并出现错题时，系统将自动聚合高频错因并推荐针对性复习路径。
          </div>
        )}
      </section>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="按知识点模块筛选错题"
            value={moduleFilter}
            onChange={(e) => setModuleFilter(e.target.value)}
            className="border border-slate-200 rounded-lg px-3 py-1.5 text-sm bg-white"
          >
            <option value="all">全部模块</option>
            <option value="vocabulary">词汇</option>
            <option value="grammar">语法</option>
            <option value="pronunciation">发音</option>
            <option value="listening">听力</option>
            <option value="reading">阅读</option>
            <option value="zhongkao">中考专项</option>
          </select>

          <select
            aria-label="按掌握状态筛选错题"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'active' | 'mastered' | 'all')}
            className="border border-slate-200 rounded-lg px-3 py-1.5 text-sm bg-white"
          >
            <option value="active">待订正 ({activeCount})</option>
            <option value="mastered">已掌握</option>
            <option value="all">全部记录</option>
          </select>
        </div>

        <select
          aria-label="错题排序方式"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as 'recent' | 'count')}
          className="border border-slate-200 rounded-lg px-3 py-1.5 text-sm bg-white"
        >
          <option value="recent">按最近错误时间排序</option>
          <option value="count">按错误次数由高到低</option>
        </select>
      </div>

      {/* Mistakes List */}
      {filteredMistakes.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          当前筛选条件下没有错题记录。
        </div>
      ) : (
        <div className="space-y-4">
          {filteredMistakes.map((m) => {
            const linkedQ = questions.find((q) => q.id === m.questionId);
            const fb = retryFeedback[m.id];
            return (
              <div key={m.id} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <span>
                    {m.knowledgeLabel} · 模块 {MODULE_LABELS[m.module] ?? m.module} · 错{' '}
                    <strong className="font-mono tabular-nums text-red-700">{m.wrongCount}</strong> 次
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onToggleFavorite(m.id)}
                      aria-label="收藏错题"
                      className={`p-1.5 rounded border ${
                        m.isFavorite
                          ? 'border-amber-300 bg-amber-50 text-amber-600'
                          : 'border-slate-200 text-slate-500'
                      }`}
                    >
                      <Star className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onMarkMastered(m.id, !m.mastered)}
                      className={`px-2.5 py-1 rounded text-xs font-medium flex items-center gap-1 ${
                        m.mastered
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{m.mastered ? '已掌握' : '标为已掌握'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteMistake(m.id)}
                      aria-label="删除错题"
                      className="p-1.5 text-slate-400 hover:text-red-600 rounded"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="text-sm font-medium text-slate-900 whitespace-pre-line">{m.prompt}</div>

                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs space-y-1">
                  <div>
                    上次作答：<span className="text-red-700">{m.lastUserAnswer}</span>
                    <span className="mx-2 text-slate-300">|</span>
                    正确答案：<strong className="text-emerald-700">{m.correctAnswer}</strong>
                  </div>
                  <div className="text-slate-600">解析：{m.explanationZh}</div>
                </div>

                {/* Inline Retry */}
                {!m.mastered && (
                  <div className="pt-1 flex flex-wrap items-center gap-2">
                    {linkedQ?.options ? (
                      <select
                        aria-label={`重选 ${m.knowledgeLabel} 答案`}
                        value={retryInputs[m.id] ?? ''}
                        onChange={(e) =>
                          setRetryInputs((prev) => ({ ...prev, [m.id]: e.target.value }))
                        }
                        className="border border-slate-200 rounded-lg px-3 py-1.5 text-xs bg-white"
                      >
                        <option value="">选择正确答案重练...</option>
                        {linkedQ.options.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        aria-label="输入订正答案"
                        value={retryInputs[m.id] ?? ''}
                        onChange={(e) =>
                          setRetryInputs((prev) => ({ ...prev, [m.id]: e.target.value }))
                        }
                        placeholder="输入订正答案..."
                        className="border border-slate-200 rounded-lg px-3 py-1.5 text-xs bg-white w-56"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => handleInlineRetry(m)}
                      className="px-3 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
                    >
                      提交重做
                    </button>
                    {fb === false && (
                      <span className="text-xs text-red-700">仍不一致，请查看上方解析再试一次</span>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
