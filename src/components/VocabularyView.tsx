import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  CheckCircle2,
  Download,
  Flag,
  Search,
  Sparkles,
  Star,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import type {
  BookId,
  CurriculumUnit,
  TextbookVolume,
  VocabProgressRecord,
  VocabularyWord,
} from '../types/learning';
import {
  getMasteryLabel,
  summarizeVocabularyStats,
} from '../utils/spacedRepetition';
import {
  filterAndSortVocabulary,
  type VocabularySortMode,
} from '../utils/vocabSearchSort';
import {
  buildVocabChoiceOptions,
  formatChoiceMeaningLabel,
} from '../utils/vocabChoiceEngine';
import { speakEnglishText, stopEnglishSpeech } from '../utils/audioSpeech';
import { VocabMemoryCurveD3 } from './VocabMemoryCurveD3';
import type { VocabReviewJumpOptions } from './DueVocabReminderWidget';

export interface VocabLaunchPreset extends VocabReviewJumpOptions {
  nonce: number;
}

interface VocabularyViewProps {
  books: TextbookVolume[];
  units?: CurriculumUnit[];
  vocabulary: VocabularyWord[];
  vocabProgress: Record<string, VocabProgressRecord>;
  showPhoneticUs: boolean;
  ttsRate: number;
  launchPreset?: VocabLaunchPreset | null;
  onRecordVocabReview: (wordId: string, isCorrect: boolean) => void;
  onToggleFavorite: (wordId: string) => void;
  onToggleHardWord: (wordId: string) => void;
}

type PracticeMode = 'browse' | 'en_to_zh' | 'zh_to_en' | 'listen_pick' | 'spelling';

const PAGE_SIZE = 50;

export const VocabularyView: React.FC<VocabularyViewProps> = ({
  books,
  units = [],
  vocabulary,
  vocabProgress,
  showPhoneticUs,
  ttsRate,
  launchPreset,
  onRecordVocabReview,
  onToggleFavorite,
  onToggleHardWord,
}) => {
  const [mode, setMode] = useState<PracticeMode>(launchPreset?.mode ?? 'browse');
  const [bookFilter, setBookFilter] = useState<'all' | BookId>('all');
  const [unitFilter, setUnitFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'due' | 'favorites' | 'hard'>(
    launchPreset?.statusFilter ?? 'all',
  );
  const [sortMode, setSortMode] = useState<VocabularySortMode>(
    launchPreset?.sortMode ?? 'default',
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedWordId, setSelectedWordId] = useState<string>(
    launchPreset?.wordId ?? vocabulary[0]?.id ?? '',
  );
  const [page, setPage] = useState(0);

  useEffect(() => {
    if (!launchPreset) return;
    if (launchPreset.statusFilter) setStatusFilter(launchPreset.statusFilter);
    if (launchPreset.sortMode) setSortMode(launchPreset.sortMode);
    if (launchPreset.mode) setMode(launchPreset.mode);
    if (launchPreset.wordId) setSelectedWordId(launchPreset.wordId);
    setBookFilter('all');
    setUnitFilter('all');
    setSearchQuery('');
    setPage(0);
    setPracticeIndex(0);
    setPracticeFeedback({ answered: false, isCorrect: false });
    setSpellingInput('');
  }, [launchPreset?.nonce]);

  // Practice state
  const [practiceIndex, setPracticeIndex] = useState(0);
  const [spellingInput, setSpellingInput] = useState('');
  const [autoPlayAudio, setAutoPlayAudio] = useState(true);
  const [recentPracticeWordIds, setRecentPracticeWordIds] = useState<string[]>([]);
  const [practiceFeedback, setPracticeFeedback] = useState<{
    answered: boolean;
    isCorrect: boolean;
    chosen?: string;
  }>({ answered: false, isCorrect: false });
  const ttsRateRef = useRef(ttsRate);
  ttsRateRef.current = ttsRate;

  const stats = useMemo(
    () => summarizeVocabularyStats(vocabulary, vocabProgress),
    [vocabulary, vocabProgress],
  );

  const availableUnits = useMemo(() => {
    if (bookFilter === 'all') return units;
    return units.filter((u) => u.bookId === bookFilter);
  }, [units, bookFilter]);

  const filteredItems = useMemo(
    () =>
      filterAndSortVocabulary({
        vocabulary,
        vocabProgress,
        bookFilter,
        unitFilter,
        statusFilter,
        searchQuery,
        sortMode,
      }),
    [vocabulary, vocabProgress, bookFilter, unitFilter, statusFilter, searchQuery, sortMode],
  );

  const filteredWords = useMemo(() => filteredItems.map((item) => item.word), [filteredItems]);

  const fuzzyHitCount = useMemo(
    () =>
      filteredItems.filter((item) => item.matchType === 'typo' || item.matchType === 'subsequence')
        .length,
    [filteredItems],
  );

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pagedItems = useMemo(
    () => filteredItems.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE),
    [filteredItems, safePage],
  );

  const activeWord =
    filteredWords.find((w) => w.id === selectedWordId) ??
    pagedItems[0]?.word ??
    filteredWords[0] ??
    null;

  const practicePool = filteredWords.length >= 4 ? filteredWords : vocabulary;
  const currentPracticeWord = practicePool[practiceIndex % Math.max(1, practicePool.length)];

  const choiceOptions = useMemo(() => {
    if (!currentPracticeWord || mode === 'browse' || mode === 'spelling') return [];
    return buildVocabChoiceOptions({
      targetWord: currentPracticeWord,
      vocabulary,
      mode,
      optionCount: 4,
      recentWordIds: recentPracticeWordIds,
      seed: practiceIndex,
    });
  }, [currentPracticeWord, vocabulary, mode, recentPracticeWordIds, practiceIndex]);

  // Auto-play English word pronunciation in 看英选汉 / 听音选词 when enabled
  useEffect(() => {
    if (mode !== 'en_to_zh' && mode !== 'listen_pick') return;
    if (!autoPlayAudio || !currentPracticeWord) return;
    speakEnglishText(currentPracticeWord.word, ttsRateRef.current);
  }, [mode, autoPlayAudio, currentPracticeWord?.id, practiceIndex]);

  // Stop ongoing speech when leaving practice view or unmounting
  useEffect(() => {
    if (mode === 'browse') {
      stopEnglishSpeech();
    }
  }, [mode]);

  useEffect(() => {
    return () => {
      stopEnglishSpeech();
    };
  }, []);

  const handleSubmitChoice = (chosenId: string) => {
    if (!currentPracticeWord || practiceFeedback.answered) return;
    const isCorrect = chosenId === currentPracticeWord.id;
    setPracticeFeedback({ answered: true, isCorrect, chosen: chosenId });
    onRecordVocabReview(currentPracticeWord.id, isCorrect);
  };

  const handleSubmitSpelling = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPracticeWord || practiceFeedback.answered) return;
    const isCorrect =
      spellingInput.trim().toLowerCase() === currentPracticeWord.word.toLowerCase();
    setPracticeFeedback({ answered: true, isCorrect, chosen: spellingInput });
    onRecordVocabReview(currentPracticeWord.id, isCorrect);
  };

  const handleNextPractice = () => {
    if (currentPracticeWord) {
      const shownIds = [
        currentPracticeWord.id,
        ...choiceOptions.filter((opt) => opt.id !== currentPracticeWord.id).map((opt) => opt.id),
      ];
      setRecentPracticeWordIds((prev) => [...prev, ...shownIds].slice(-16));
    }
    setPracticeIndex((i) => i + 1);
    setSpellingInput('');
    setPracticeFeedback({ answered: false, isCorrect: false });
  };

  const handleExportCsv = () => {
    const header = 'Word,IPA,POS,Meaning,Book,Unit,Example\n';
    const rows = filteredWords
      .map(
        (w) =>
          `"${w.word}","${w.ipa}","${w.pos}","${w.meaningZh}","${w.bookId}","${w.unitId}","${w.exampleEn.replace(/"/g, '""')}"`,
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'english-master-vocabulary.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Top Stats + Mode Switcher */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
          <span>
            词库总量：<strong className="font-mono tabular-nums text-slate-900">{stats.totalWords}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            已掌握：<strong className="font-mono tabular-nums text-emerald-700">{stats.masteredCount}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            到期需复习：<strong className="font-mono tabular-nums text-amber-700">{stats.dueReviewCount}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            收藏词：<strong className="font-mono tabular-nums text-blue-700">{stats.favoriteCount}</strong>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="单词学习模式">
          {[
            { id: 'browse', label: '词卡浏览' },
            { id: 'en_to_zh', label: '看英选汉' },
            { id: 'zh_to_en', label: '看汉选英' },
            { id: 'listen_pick', label: '听音选词' },
            { id: 'spelling', label: '单词拼写' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={mode === tab.id}
              onClick={() => {
                setMode(tab.id as PracticeMode);
                setPracticeFeedback({ answered: false, isCorrect: false });
                setSpellingInput('');
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                mode === tab.id
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Filters & Fuzzy Search / Sort Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              aria-label="模糊匹配搜索英文或中文释义"
              data-testid="vocab-fuzzy-search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(0);
              }}
              placeholder="模糊搜索：拼写容错 / 简拼 / 中文释义"
              className="pl-9 pr-3 py-1.5 text-sm border border-slate-200 rounded-lg bg-white text-slate-900 w-full"
            />
          </div>

          <select
            aria-label="按教材册别筛选"
            value={bookFilter}
            onChange={(e) => {
              setBookFilter(e.target.value as 'all' | BookId);
              setUnitFilter('all');
              setPage(0);
            }}
            className="border border-slate-200 rounded-lg px-3 py-1.5 text-sm bg-white text-slate-900"
          >
            <option value="all">全部册别</option>
            {books.map((b) => (
              <option key={b.id} value={b.id}>
                {b.title}
              </option>
            ))}
          </select>

          {availableUnits.length > 0 && (
            <select
              aria-label="按教材单元筛选"
              value={unitFilter}
              onChange={(e) => {
                setUnitFilter(e.target.value);
                setPage(0);
              }}
              className="border border-slate-200 rounded-lg px-3 py-1.5 text-sm bg-white text-slate-900 max-w-48"
            >
              <option value="all">全部单元</option>
              {availableUnits.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.bookId.toUpperCase()} {u.unitNumber}: {u.title}
                </option>
              ))}
            </select>
          )}

          <select
            aria-label="按掌握与收藏筛选"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as 'all' | 'due' | 'favorites' | 'hard');
              setPage(0);
            }}
            className="border border-slate-200 rounded-lg px-3 py-1.5 text-sm bg-white text-slate-900"
          >
            <option value="all">全部状态</option>
            <option value="due">待间隔复习</option>
            <option value="favorites">已收藏单词</option>
            <option value="hard">难词标记</option>
          </select>

          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>导出词表 (CSV)</span>
          </button>
        </div>

        {/* Quick Sort Shortcuts, Full Sort Dropdown & Fuzzy Match Status */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-100 text-xs">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="快捷排序选项">
            <span className="text-slate-500 flex items-center gap-1 mr-0.5">
              <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
              <span>自动排序：</span>
            </span>
            {[
              { id: 'default' as const, label: '默认顺序' },
              { id: 'error_desc' as const, label: '按易错程度' },
              { id: 'mastery_asc' as const, label: '熟练度由低到高' },
              { id: 'mastery_desc' as const, label: '熟练度由高到低' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                data-testid={`vocab-quick-sort-${opt.id}`}
                onClick={() => {
                  setSortMode(opt.id);
                  setPage(0);
                }}
                className={`px-2.5 py-1 rounded-md border font-medium transition-colors whitespace-nowrap ${
                  sortMode === opt.id
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {opt.label}
              </button>
            ))}

            <select
              aria-label="单词列表自动排序方式"
              data-testid="vocab-sort-select"
              value={sortMode}
              onChange={(e) => {
                setSortMode(e.target.value as VocabularySortMode);
                setPage(0);
              }}
              className="border border-slate-200 rounded-md px-2 py-1 text-xs bg-white text-slate-700 ml-1"
            >
              <option value="default">教材默认 / 搜索相关度</option>
              <option value="error_desc">易错程度（高 → 低）</option>
              <option value="mastery_asc">记忆熟练度（低 → 高）</option>
              <option value="mastery_desc">记忆熟练度（高 → 低）</option>
              <option value="due_first">到期优先复习</option>
            </select>
          </div>

          {searchQuery.trim() ? (
            <div
              data-testid="vocab-fuzzy-status"
              className="flex items-center gap-1.5 text-indigo-700 bg-indigo-50 border border-indigo-200/80 px-2.5 py-1 rounded-md"
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>
                已命中 <strong>{filteredItems.length}</strong> 词
                {fuzzyHitCount > 0 ? `（含 ${fuzzyHitCount} 条拼写容错/简拼模糊匹配）` : '（精确/包含匹配）'}
              </span>
            </div>
          ) : (
            <span className="text-slate-400">
              支持拼写容错（enviroment → environment）与简拼（grt → greet）
            </span>
          )}
        </div>
      </div>

      {/* Mode 1: Browse & Detail */}
      {mode === 'browse' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl flex flex-col max-h-[640px]">
            <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between text-xs text-slate-500">
              <span>当前筛选共 {filteredItems.length} 词</span>
              {totalPages > 1 && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safePage === 0}
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                    className="px-2 py-0.5 border border-slate-200 rounded disabled:opacity-40"
                  >
                    上一页
                  </button>
                  <span className="font-mono tabular-nums">
                    {safePage + 1}/{totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages - 1}
                    onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                    className="px-2 py-0.5 border border-slate-200 rounded disabled:opacity-40"
                  >
                    下一页
                  </button>
                </div>
              )}
            </div>
            <div
              data-testid="vocab-word-list"
              className="divide-y divide-slate-100 overflow-y-auto flex-1"
            >
              {pagedItems.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  当前筛选条件下暂无单词。请尝试调整搜索词或筛选条件。
                </div>
              ) : (
                pagedItems.map((item) => {
                  const w = item.word;
                  const isSelected = activeWord?.id === w.id;
                  const masteryBadgeClass =
                    item.masteryLevel >= 4
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : item.masteryLevel >= 2
                        ? 'bg-blue-50 text-blue-800 border-blue-200'
                        : item.masteryLevel >= 1
                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                          : 'bg-slate-50 text-slate-600 border-slate-200';
                  return (
                    <button
                      key={w.id}
                      type="button"
                      data-testid={`vocab-row-${w.id}`}
                      data-word={w.word}
                      onClick={() => setSelectedWordId(w.id)}
                      className={`w-full text-left p-4 flex items-center justify-between gap-3 transition-colors ${
                        isSelected ? 'bg-blue-50' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-baseline gap-1.5">
                          <span className="font-semibold text-slate-900">{w.word}</span>
                          <span className="text-xs font-mono text-slate-500">{w.ipa}</span>
                          {(item.matchType === 'typo' || item.matchType === 'subsequence') && (
                            <span
                              data-testid="vocab-fuzzy-badge"
                              className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 font-medium"
                            >
                              {item.matchType === 'typo' ? '容错匹配' : '模糊匹配'}
                            </span>
                          )}
                          {w.verificationStatus === '待核对' && (
                            <span className="text-[10px] px-1 rounded bg-amber-50 text-amber-700 border border-amber-200">
                              待核对
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-600 truncate mt-0.5">
                          {w.pos} {w.meaningZh}
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <span
                          className={`text-[11px] px-2 py-0.5 rounded border font-medium tabular-nums ${masteryBadgeClass}`}
                        >
                          Lv.{item.masteryLevel} · {getMasteryLabel(item.masteryLevel)}
                        </span>
                        {(item.wrongCount > 0 || item.isHardWord) && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 flex items-center gap-1 font-medium tabular-nums">
                            <AlertTriangle className="w-3 h-3" />
                            <span>
                              {item.isHardWord && item.wrongCount > 0
                                ? `难词 · 错${item.wrongCount}次`
                                : item.isHardWord
                                  ? '易错难词'
                                  : `错 ${item.wrongCount} 次`}
                            </span>
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
            {activeWord ? (
              <div className="space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
                  <div>
                    <div className="text-xs text-slate-500 mb-1 flex flex-wrap items-center gap-1.5">
                      <span>
                        {activeWord.bookId.toUpperCase()} · {activeWord.unitLabel ?? activeWord.topic} · 来源：{activeWord.source}
                      </span>
                      {activeWord.sourcePage && <span>· p.{activeWord.sourcePage}</span>}
                      {activeWord.verificationStatus === '待核对' && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800">
                          待核对
                        </span>
                      )}
                    </div>
                    <h2 className="font-display text-3xl font-bold text-slate-900">
                      {activeWord.word}
                    </h2>
                    <div className="mt-1.5 flex flex-wrap items-center gap-3 text-sm font-mono text-slate-600">
                      <span>英 {activeWord.ipa || '教材未标注'}</span>
                      {showPhoneticUs && activeWord.ipaUs && <span>美 {activeWord.ipaUs}</span>}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => speakEnglishText(activeWord.word, ttsRate)}
                      className="px-3 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg flex items-center gap-1.5"
                    >
                      <Volume2 className="w-4 h-4" />
                      <span>语音预览</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleFavorite(activeWord.id)}
                      aria-label="收藏或取消收藏单词"
                      className={`p-2 rounded-lg border ${
                        vocabProgress[activeWord.id]?.isFavorite
                          ? 'border-amber-300 bg-amber-50 text-amber-600'
                          : 'border-slate-200 text-slate-500 hover:bg-slate-50'
                      }`}
                    >
                      <Star className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleHardWord(activeWord.id)}
                      aria-label="标记或取消难词"
                      className={`p-2 rounded-lg border ${
                        vocabProgress[activeWord.id]?.isHardWord
                          ? 'border-red-300 bg-red-50 text-red-600'
                          : 'border-slate-200 text-slate-500 hover:bg-slate-50'
                      }`}
                    >
                      <Flag className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div>
                  <div className="text-xs text-slate-500 mb-1">词性与中文释义</div>
                  <div className="text-base font-medium text-slate-900">
                    <span className="font-mono text-blue-700 mr-2">{activeWord.pos}</span>
                    {activeWord.meaningZh}
                  </div>
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-1.5">
                  {activeWord.exampleEn ? (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs text-slate-500">语境例句（点击右方朗读）</span>
                        <button
                          type="button"
                          onClick={() => speakEnglishText(activeWord.exampleEn, ttsRate)}
                          aria-label="朗读例句"
                          className="p-1 text-slate-500 hover:text-blue-600 rounded"
                        >
                          <Volume2 className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="text-sm font-medium text-slate-900">{activeWord.exampleEn}</div>
                      {activeWord.exampleZh && (
                        <div className="text-sm text-slate-600">{activeWord.exampleZh}</div>
                      )}
                    </>
                  ) : (
                    <div className="text-xs text-slate-500">
                      教材词表仅提供词形、音标、词性与中文释义（可在对应单元课文或对话中查看语境）。
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                  {activeWord.collocations && activeWord.collocations.length > 0 && (
                    <div className="border border-slate-200 rounded-lg p-3.5">
                      <div className="text-xs text-slate-500 mb-1">常用搭配</div>
                      <div className="text-slate-800">{activeWord.collocations.join(' · ')}</div>
                    </div>
                  )}
                  {activeWord.forms && activeWord.forms.length > 0 && (
                    <div className="border border-slate-200 rounded-lg p-3.5">
                      <div className="text-xs text-slate-500 mb-1">词形变化</div>
                      <div className="text-slate-800">{activeWord.forms.join(' / ')}</div>
                    </div>
                  )}
                  {activeWord.derivatives && activeWord.derivatives.length > 0 && (
                    <div className="border border-slate-200 rounded-lg p-3.5">
                      <div className="text-xs text-slate-500 mb-1">派生词</div>
                      <div className="text-slate-800">{activeWord.derivatives.join(' · ')}</div>
                    </div>
                  )}
                  {(activeWord.synonyms || activeWord.antonyms) && (
                    <div className="border border-slate-200 rounded-lg p-3.5">
                      <div className="text-xs text-slate-500 mb-1">近义 / 反义词</div>
                      <div className="text-slate-800">
                        {activeWord.synonyms ? `近：${activeWord.synonyms.join(', ')} ` : ''}
                        {activeWord.antonyms ? `反：${activeWord.antonyms.join(', ')}` : ''}
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 text-xs text-slate-500">
                  <span>
                    注：语音预览调用浏览器 Web Speech API 合成，非教材原版录音。间隔复习周期：1 / 3 / 7 / 15 / 30 天。
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onRecordVocabReview(activeWord.id, false)}
                      className="px-3 py-1.5 text-xs font-medium text-amber-800 bg-amber-50 hover:bg-amber-100 rounded-lg"
                    >
                      标为未记牢
                    </button>
                    <button
                      type="button"
                      onClick={() => onRecordVocabReview(activeWord.id, true)}
                      className="px-3 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded-lg"
                    >
                      已掌握 (+1级)
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="py-12 text-center text-sm text-slate-500">请选择左侧单词查看详情</div>
            )}
          </div>
        </div>
      ) : (
        /* Practice Modes */
        <div className="bg-white border border-slate-200 rounded-xl p-6 max-w-2xl mx-auto space-y-6">
          {currentPracticeWord ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span>
                  训练词序 {(practiceIndex % practicePool.length) + 1} / {practicePool.length}
                </span>
                <div className="flex items-center gap-3">
                  {(mode === 'en_to_zh' || mode === 'listen_pick') && (
                    <button
                      type="button"
                      role="switch"
                      aria-checked={autoPlayAudio}
                      data-testid="vocab-autoplay-toggle"
                      onClick={() => {
                        const next = !autoPlayAudio;
                        setAutoPlayAudio(next);
                        if (!next) stopEnglishSpeech();
                      }}
                      className={`px-2.5 py-1 rounded-lg border font-medium inline-flex items-center gap-1.5 transition-colors ${
                        autoPlayAudio
                          ? 'bg-blue-50 border-blue-200 text-blue-700 hover:bg-blue-100'
                          : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {autoPlayAudio ? (
                        <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <VolumeX className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>自动朗读：{autoPlayAudio ? '开' : '关'}</span>
                    </button>
                  )}
                  <span>系统将自动更新间隔重复复习计划</span>
                </div>
              </div>

              <div className="text-center py-4 space-y-3">
                {mode === 'en_to_zh' && (
                  <>
                    <div
                      data-testid="vocab-practice-word"
                      className="font-display text-3xl font-bold text-slate-900"
                    >
                      {currentPracticeWord.word}
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-3 text-sm font-mono text-slate-500">
                      <span>{currentPracticeWord.ipa || '教材未标注音标'}</span>
                      {showPhoneticUs && currentPracticeWord.ipaUs && (
                        <span>美 {currentPracticeWord.ipaUs}</span>
                      )}
                    </div>
                    <div className="pt-1 flex items-center justify-center">
                      <button
                        type="button"
                        data-testid="vocab-practice-speak-btn"
                        onClick={() => speakEnglishText(currentPracticeWord.word, ttsRate)}
                        className="px-4 py-2 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200/80 rounded-lg inline-flex items-center gap-1.5 transition-colors"
                      >
                        <Volume2 className="w-4 h-4" aria-hidden="true" />
                        <span>朗读单词</span>
                      </button>
                    </div>
                  </>
                )}
                {mode === 'zh_to_en' && (
                  <>
                    <div className="text-xs text-slate-500">{currentPracticeWord.pos}</div>
                    <div className="font-display text-2xl font-bold text-slate-900">
                      {currentPracticeWord.meaningZh}
                    </div>
                  </>
                )}
                {mode === 'listen_pick' && (
                  <div className="space-y-3">
                    <p className="text-sm text-slate-600">点击下方按钮播放合成语音，选出对应单词</p>
                    <button
                      type="button"
                      onClick={() => speakEnglishText(currentPracticeWord.word, ttsRate)}
                      className="px-5 py-3 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg inline-flex items-center gap-2"
                    >
                      <Volume2 className="w-5 h-5" />
                      <span>播放单词读音</span>
                    </button>
                  </div>
                )}
                {mode === 'spelling' && (
                  <div className="space-y-2">
                    <div className="text-sm text-slate-600">
                      {currentPracticeWord.pos} {currentPracticeWord.meaningZh}
                    </div>
                    <div className="text-xs font-mono text-slate-500">{currentPracticeWord.ipa}</div>
                    <button
                      type="button"
                      onClick={() => speakEnglishText(currentPracticeWord.word, ttsRate)}
                      className="text-xs text-blue-600 hover:text-blue-700 inline-flex items-center gap-1"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      <span>听提示发音</span>
                    </button>
                  </div>
                )}
              </div>

              {mode === 'spelling' ? (
                <form onSubmit={handleSubmitSpelling} className="space-y-3">
                  <input
                    type="text"
                    aria-label="拼写英文单词"
                    value={spellingInput}
                    onChange={(e) => setSpellingInput(e.target.value)}
                    disabled={practiceFeedback.answered}
                    placeholder="请输入完整英文单词..."
                    className="w-full border border-slate-200 rounded-lg px-4 py-3 text-center text-lg font-mono text-slate-900"
                  />
                  {!practiceFeedback.answered && (
                    <button
                      type="submit"
                      className="w-full py-2.5 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
                    >
                      检查拼写
                    </button>
                  )}
                </form>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {choiceOptions.map((opt, idx) => {
                    const isSelected = practiceFeedback.chosen === opt.id;
                    const isRight = opt.id === currentPracticeWord.id;
                    let btnStyle = 'border-slate-200 bg-white hover:bg-slate-50 text-slate-800';
                    if (practiceFeedback.answered) {
                      if (isRight) btnStyle = 'border-emerald-500 bg-emerald-50 text-emerald-900';
                      else if (isSelected) btnStyle = 'border-red-400 bg-red-50 text-red-900';
                    }
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`vocab-choice-option-${idx}`}
                        data-word-id={opt.id}
                        disabled={practiceFeedback.answered}
                        onClick={() => handleSubmitChoice(opt.id)}
                        className={`p-4 border rounded-xl text-left text-sm font-medium transition-colors ${btnStyle}`}
                      >
                        {mode === 'en_to_zh' ? formatChoiceMeaningLabel(opt) : opt.word}
                      </button>
                    );
                  })}
                </div>
              )}

              {practiceFeedback.answered && (
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="flex items-center gap-2 text-sm">
                    {practiceFeedback.isCorrect ? (
                      <>
                        <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                        <span className="text-emerald-800 font-medium">
                          回答正确！已提升掌握度并排入后续复习周期。
                        </span>
                      </>
                    ) : (
                      <>
                        <XCircle className="w-5 h-5 text-red-600 shrink-0" />
                        <span className="text-red-800 font-medium">
                          正确答案：{currentPracticeWord.word} ({currentPracticeWord.meaningZh})
                        </span>
                      </>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handleNextPractice}
                    className="px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg whitespace-nowrap shrink-0"
                  >
                    下一词
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="text-center text-sm text-slate-500">词库为空</div>
          )}
        </div>
      )}

      {/* 7-Day D3 Memory Curve Trend Chart (bottom placement) */}
      <VocabMemoryCurveD3 vocabProgress={vocabProgress} />
    </div>
  );
};
