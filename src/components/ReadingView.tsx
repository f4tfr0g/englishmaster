import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Pause,
  Play,
  Sparkles,
  Volume2,
  XCircle,
} from 'lucide-react';
import type {
  BookId,
  QuizQuestion,
  ReadingArticle,
  TextbookVolume,
  VocabProgressRecord,
  VocabularyWord,
} from '../types/learning';
import {
  pauseEnglishSpeech,
  resumeEnglishSpeech,
  speakEnglishText,
  stopEnglishSpeech,
} from '../utils/audioSpeech';
import { InteractiveWordText } from './InteractiveWordText';

interface ReadingViewProps {
  books?: TextbookVolume[];
  readings: ReadingArticle[];
  questions: QuizQuestion[];
  vocabulary?: VocabularyWord[];
  vocabProgress?: Record<string, VocabProgressRecord>;
  completedReadingIds: string[];
  ttsRate: number;
  onMarkReadingCompleted: (id: string) => void;
  onRecordQuestionResult: (question: QuizQuestion, userAnswer: string, isCorrect: boolean) => void;
  onAddGeneratedReadings?: (readings: ReadingArticle[], questions: QuizQuestion[]) => void;
  onAddWordToVocab?: (word: VocabularyWord) => void;
}

type ReadingFilter = 'all' | 'lexile700' | 'original' | 'ai' | BookId;

export const ReadingView: React.FC<ReadingViewProps> = ({
  books = [],
  readings,
  questions,
  vocabulary = [],
  vocabProgress = {},
  completedReadingIds,
  ttsRate,
  onMarkReadingCompleted,
  onRecordQuestionResult,
  onAddGeneratedReadings,
  onAddWordToVocab,
}) => {
  const [bookFilter, setBookFilter] = useState<ReadingFilter>('all');
  const [selectedId, setSelectedId] = useState<string>(readings[0]?.id ?? '');
  const [activeSentenceId, setActiveSentenceId] = useState<string>(
    readings[0]?.sentences[0]?.id ?? '',
  );
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [submitted, setSubmitted] = useState(false);

  // AI Reading Generator state
  const [targetLexile, setTargetLexile] = useState<number>(700);
  const [topicHint, setTopicHint] = useState<string>('');
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [genSuccessMsg, setGenSuccessMsg] = useState<string | null>(null);
  const [readingSpeechState, setReadingSpeechState] = useState<'idle' | 'playing' | 'paused'>('idle');
  const speechSessionRef = useRef(0);

  useEffect(() => {
    speechSessionRef.current += 1;
    stopEnglishSpeech();
    setReadingSpeechState('idle');
    return () => {
      speechSessionRef.current += 1;
      stopEnglishSpeech();
    };
  }, [selectedId, bookFilter]);

  const lexile700Readings = readings.filter((r) => Boolean(r.lexile));
  const originalReadings = readings.filter((r) => r.source === '系统原创');
  const aiReadings = readings.filter((r) => r.source === 'AI生成');

  const filteredReadings =
    bookFilter === 'all'
      ? readings
      : bookFilter === 'lexile700'
        ? lexile700Readings
        : bookFilter === 'original'
          ? originalReadings
          : bookFilter === 'ai'
            ? aiReadings
            : readings.filter((r) => r.bookId === bookFilter);

  const activeArticle = filteredReadings.find((r) => r.id === selectedId) ?? filteredReadings[0];

  const activeSentenceIndex = activeArticle
    ? Math.max(
        0,
        activeArticle.sentences.findIndex((s) => s.id === activeSentenceId),
      )
    : 0;

  const activeSentence = activeArticle
    ? activeArticle.sentences[activeSentenceIndex] ?? activeArticle.sentences[0]
    : undefined;

  const handleStepSentence = (delta: -1 | 1) => {
    if (!activeArticle || activeArticle.sentences.length === 0) return;
    const nextIdx = Math.max(
      0,
      Math.min(activeArticle.sentences.length - 1, activeSentenceIndex + delta),
    );
    const target = activeArticle.sentences[nextIdx];
    if (target) {
      setActiveSentenceId(target.id);
    }
  };
  const linkedQuestions = activeArticle
    ? questions.filter((q) => activeArticle.questionIds.includes(q.id))
    : [];

  const applyFilter = (nextFilter: ReadingFilter) => {
    setBookFilter(nextFilter);
    const nextList =
      nextFilter === 'all'
        ? readings
        : nextFilter === 'lexile700'
          ? lexile700Readings
          : nextFilter === 'original'
            ? originalReadings
            : nextFilter === 'ai'
              ? aiReadings
              : readings.filter((r) => r.bookId === nextFilter);
    if (nextList[0]) {
      setSelectedId(nextList[0].id);
      setActiveSentenceId(nextList[0].sentences[0]?.id ?? '');
    }
    setAnswers({});
    setSubmitted(false);
  };

  const handleGenerateAiReadings = async () => {
    if (isGenerating) return;
    setIsGenerating(true);
    setGenError(null);
    setGenSuccessMsg(null);

    try {
      const response = await fetch('/api/reading/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetLexile,
          topicHint: topicHint.trim(),
          existingTitles: readings.slice(0, 20).map((r) => r.title),
        }),
      });

      const data = (await response.json()) as {
        readings?: ReadingArticle[];
        questions?: QuizQuestion[];
        error?: string;
      };

      if (!response.ok || !Array.isArray(data.readings) || data.readings.length === 0) {
        throw new Error(data.error || `生成失败（状态码 ${response.status}），请稍后重试。`);
      }

      const generatedReadings = data.readings;
      const generatedQuestions = Array.isArray(data.questions) ? data.questions : [];

      onAddGeneratedReadings?.(generatedReadings, generatedQuestions);
      setBookFilter('ai');
      setSelectedId(generatedReadings[0].id);
      setActiveSentenceId(generatedReadings[0].sentences[0]?.id ?? '');
      setAnswers({});
      setSubmitted(false);
      setGenSuccessMsg(
        `已成功生成 ${generatedReadings.length} 篇约 ${targetLexile}L 中考科普短文（共配套 ${generatedQuestions.length} 道阅读检测题），并自动存入阅读库！`,
      );
    } catch (err: unknown) {
      setGenError(err instanceof Error ? err.message : 'AI 生成阅读短文失败，请稍后重试。');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSubmit = () => {
    if (!activeArticle) return;
    setSubmitted(true);
    for (const q of linkedQuestions) {
      const userAns = answers[q.id] ?? '';
      const expected = Array.isArray(q.correctAnswer) ? q.correctAnswer[0] : q.correctAnswer;
      onRecordQuestionResult(q, userAns, userAns === expected);
    }
    onMarkReadingCompleted(activeArticle.id);
  };

  const handleFullArticleSpeak = () => {
    if (!activeArticle) return;
    const sessionId = speechSessionRef.current + 1;
    speechSessionRef.current = sessionId;
    const fullText = activeArticle.sentences.map((s) => s.en).join(' ');
    const res = speakEnglishText(fullText, ttsRate, undefined, {
      onEnd: () => {
        if (speechSessionRef.current === sessionId) {
          setReadingSpeechState('idle');
        }
      },
      onError: () => {
        if (speechSessionRef.current === sessionId) {
          setReadingSpeechState('idle');
        }
      },
    });
    if (res.ok) {
      setReadingSpeechState('playing');
    }
  };

  const handleTogglePauseSpeech = () => {
    if (readingSpeechState === 'playing') {
      pauseEnglishSpeech();
      setReadingSpeechState('paused');
    } else if (readingSpeechState === 'paused') {
      resumeEnglishSpeech();
      setReadingSpeechState('playing');
    }
  };

  return (
    <div className="space-y-6">
      {/* AI Reading Generator Panel */}
      <section
        data-testid="ai-reading-generator"
        aria-label="AI 蓝思分级阅读生成器"
        className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-2.5">
            <Sparkles className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                AI 中考科普阅读定制生成（自动入库）
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                根据你的蓝思阅读指数自动创作 3 篇中考难度科普短文，每篇自动配套 5 道阅读理解检测与逐句精讲，并自动保存至阅读数据库
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="ai-lexile-select" className="text-xs text-slate-600">
              目标蓝思值
            </label>
            <select
              id="ai-lexile-select"
              data-testid="ai-lexile-select"
              value={targetLexile}
              onChange={(e) => setTargetLexile(Number(e.target.value))}
              disabled={isGenerating}
              className="border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-mono bg-white text-slate-900"
            >
              <option value={650}>650L（七下—八上）</option>
              <option value={700}>700L（中考推荐）</option>
              <option value={750}>750L（中考进阶）</option>
              <option value={800}>800L（拔高冲刺）</option>
            </select>

            <input
              type="text"
              value={topicHint}
              onChange={(e) => setTopicHint(e.target.value)}
              disabled={isGenerating}
              placeholder="可选主题（如：航天、海洋、AI）"
              aria-label="科普阅读可选主题"
              className="w-48 sm:w-56 border border-slate-200 rounded-lg px-3 py-1.5 text-xs bg-slate-50/70 focus:bg-white focus:outline-none focus:border-blue-500 text-slate-900"
            />

            <button
              type="button"
              data-testid="ai-generate-readings-btn"
              onClick={handleGenerateAiReadings}
              disabled={isGenerating}
              className="px-4 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  <span>正在生成 3 篇短文...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>AI 生成 3 篇科普短文（含 15 题）</span>
                </>
              )}
            </button>
          </div>
        </div>

        {genSuccessMsg && (
          <div
            data-testid="ai-generate-success"
            className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3.5 py-2.5 flex items-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{genSuccessMsg}</span>
          </div>
        )}

        {genError && (
          <div
            data-testid="ai-generate-error"
            className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5 flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
            <span>{genError}</span>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl flex flex-col max-h-[700px]">
          <div className="p-3 border-b border-slate-100 space-y-2.5">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="快捷阅读分类">
              <button
                type="button"
                data-testid="reading-filter-all"
                onClick={() => applyFilter('all')}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors ${
                  bookFilter === 'all'
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                全部 ({readings.length})
              </button>
              <button
                type="button"
                data-testid="reading-filter-lexile700"
                onClick={() => applyFilter('lexile700')}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors ${
                  bookFilter === 'lexile700'
                    ? 'bg-blue-600 text-white'
                    : 'bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200/80'
                }`}
              >
                蓝思 700L 精读 ({lexile700Readings.length})
              </button>
              <button
                type="button"
                data-testid="reading-filter-ai"
                onClick={() => applyFilter('ai')}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors ${
                  bookFilter === 'ai'
                    ? 'bg-blue-600 text-white'
                    : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200/80'
                }`}
              >
                AI 生成 ({aiReadings.length})
              </button>
              <button
                type="button"
                onClick={() => applyFilter('original')}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors ${
                  bookFilter === 'original'
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                系统原创 ({originalReadings.length})
              </button>
            </div>

            {books.length > 0 && (
              <select
                aria-label="按教材册别或难度筛选阅读"
                value={bookFilter}
                onChange={(e) => applyFilter(e.target.value as ReadingFilter)}
                className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs bg-white text-slate-900"
              >
                <option value="all">全部阅读 ({readings.length} 篇)</option>
                <option value="lexile700">
                  蓝思 700L 科普精读 ({lexile700Readings.length} 篇 · 含检测)
                </option>
                <option value="ai">AI 定制生成短文 ({aiReadings.length} 篇 · 每篇5题)</option>
                <option value="original">系统原创阅读 ({originalReadings.length} 篇 · 含检测)</option>
                {books.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.title}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="divide-y divide-slate-100 overflow-y-auto flex-1">
            {filteredReadings.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                {bookFilter === 'ai'
                  ? '尚未生成 AI 科普短文，点击上方「AI 生成 3 篇科普短文」即可一键生成并自动入库。'
                  : '当前筛选暂无阅读篇章'}
              </div>
            ) : (
              filteredReadings.map((art) => {
                const done = completedReadingIds.includes(art.id);
                const qCount = art.questionIds.length;
                return (
                  <button
                    key={art.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(art.id);
                      setActiveSentenceId(art.sentences[0]?.id ?? '');
                      setAnswers({});
                      setSubmitted(false);
                    }}
                    className={`w-full text-left p-4 transition-colors ${
                      art.id === activeArticle?.id ? 'bg-blue-50' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                      <span className="truncate">
                        {art.lexile ? `${art.lexile} · ` : ''}
                        {art.source === 'AI生成' ? 'AI生成 · ' : ''}
                        {art.level} · {art.genre}
                        {qCount > 0 ? ` · ${qCount}题检测` : ''}
                      </span>
                      {done && <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />}
                    </div>
                    <div className="font-semibold text-sm text-slate-900 mt-1">{art.title}</div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        <div className="lg:col-span-8 space-y-6">
          {!activeArticle ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
              请从左侧选择一篇阅读短文，或点击上方按钮让 AI 为你定制生成 3 篇科普短文。
            </div>
          ) : (
            <>
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
                  <div>
                    <div className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5">
                      {activeArticle.lexile && (
                        <span className="font-mono font-semibold text-blue-700 bg-blue-50 border border-blue-200/80 px-2 py-0.5 rounded">
                          Lexile {activeArticle.lexile}
                        </span>
                      )}
                      {activeArticle.source === 'AI生成' && (
                        <span className="font-medium text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-2 py-0.5 rounded">
                          AI 定制生成
                        </span>
                      )}
                      <span>
                        {activeArticle.level} · {activeArticle.genre} · 来源：{activeArticle.source}
                      </span>
                    </div>
                    <h2 className="font-display text-xl font-bold text-slate-900 mt-1.5">
                      {activeArticle.title}
                    </h2>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      data-testid="reading-full-speak-btn"
                      onClick={handleFullArticleSpeak}
                      className="px-3.5 py-2 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200/80 rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                    >
                      <Volume2 className="w-4 h-4" />
                      <span>{readingSpeechState === 'idle' ? '全文朗读' : '重新朗读'}</span>
                    </button>
                    <button
                      type="button"
                      data-testid="reading-full-pause-btn"
                      disabled={readingSpeechState === 'idle'}
                      onClick={handleTogglePauseSpeech}
                      aria-label={readingSpeechState === 'paused' ? '继续全文朗读' : '暂停全文朗读'}
                      className={`px-3.5 py-2 text-xs font-medium rounded-lg border flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                        readingSpeechState === 'paused'
                          ? 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border-emerald-200'
                          : readingSpeechState === 'playing'
                            ? 'text-amber-700 bg-amber-50 hover:bg-amber-100 border-amber-200'
                            : 'text-slate-400 bg-slate-50 border-slate-200 cursor-not-allowed'
                      }`}
                    >
                      {readingSpeechState === 'paused' ? (
                        <>
                          <Play className="w-4 h-4" />
                          <span>继续</span>
                        </>
                      ) : (
                        <>
                          <Pause className="w-4 h-4" />
                          <span>暂停</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <div className="text-xs text-slate-500">
                  点击文中任意句子（或句前序号 / 句中单词）即可自动切换下方逐句精讲；点击英文单词同时弹出悬浮词典（音标、词义与一键加入词汇复习库）：
                </div>

                {/* Clickable Passage with Word Popover */}
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 leading-9 text-base text-slate-900">
                  {activeArticle.sentences.map((sent, idx) => {
                    const isSelected = sent.id === activeSentence?.id;
                    return (
                      <span
                        key={sent.id}
                        data-testid={`reading-sentence-${idx}`}
                        role="button"
                        tabIndex={0}
                        onClick={() => setActiveSentenceId(sent.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setActiveSentenceId(sent.id);
                          }
                        }}
                        className={`text-left inline mr-2 px-1.5 py-0.5 rounded-md transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-blue-100/90 text-blue-950 font-medium ring-1 ring-blue-300/70'
                            : 'hover:bg-slate-200/70'
                        }`}
                      >
                        <span
                          className={`inline-flex items-center justify-center w-4 h-4 mr-1 text-[10px] font-mono font-bold rounded align-middle select-none ${
                            isSelected
                              ? 'bg-blue-600 text-white'
                              : 'bg-slate-200/90 text-slate-600'
                          }`}
                        >
                          {idx + 1}
                        </span>
                        <InteractiveWordText
                          text={sent.en}
                          vocabulary={vocabulary}
                          vocabProgress={vocabProgress}
                          ttsRate={ttsRate}
                          onAddWordToVocab={(word) => onAddWordToVocab?.(word)}
                          onSentenceSelect={() => setActiveSentenceId(sent.id)}
                        />
                      </span>
                    );
                  })}
                </div>

                {/* Sentence Analyzer Card */}
                {activeSentence && (
                  <div
                    data-testid="reading-sentence-analyzer"
                    className="border border-slate-200 rounded-xl p-5 space-y-3 bg-white"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 text-xs font-mono font-semibold bg-blue-50 text-blue-700 border border-blue-200 rounded">
                          第 {activeSentenceIndex + 1} / {activeArticle.sentences.length} 句
                        </span>
                        <span className="text-xs font-medium text-blue-700">
                          逐句精讲 · {activeSentence.structureLabel}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          data-testid="reading-prev-sentence"
                          disabled={activeSentenceIndex <= 0}
                          onClick={() => handleStepSentence(-1)}
                          className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg flex items-center gap-1 transition-colors"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                          <span>上一句</span>
                        </button>
                        <button
                          type="button"
                          data-testid="reading-next-sentence"
                          disabled={activeSentenceIndex >= activeArticle.sentences.length - 1}
                          onClick={() => handleStepSentence(1)}
                          className="px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200/80 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg flex items-center gap-1 transition-colors"
                        >
                          <span>下一句</span>
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => speakEnglishText(activeSentence.en, ttsRate)}
                          aria-label="朗读当前选中句子"
                          className="p-1.5 text-slate-500 hover:text-blue-600 rounded-lg hover:bg-slate-100"
                        >
                          <Volume2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                    <div
                      data-testid="reading-active-sentence-en"
                      className="text-base font-medium text-slate-900 leading-relaxed"
                    >
                      {activeSentence.en}
                    </div>
                    {activeSentence.zh && (
                      <div className="text-base text-slate-700 leading-relaxed">
                        {activeSentence.zh}
                      </div>
                    )}
                    {activeSentence.grammarNote && (
                      <div className="text-xs text-slate-600 bg-slate-50 rounded-lg p-3">
                        <strong>语法结构解析：</strong>
                        {activeSentence.grammarNote}
                      </div>
                    )}
                    {activeSentence.keyWords.length > 0 && (
                      <div className="text-xs text-slate-600">
                        <strong>句中词汇：</strong>
                        {activeSentence.keyWords.map((kw) => `${kw.word} (${kw.meaning})`).join(' · ')}
                      </div>
                    )}
                  </div>
                )}

                {activeArticle.keyPhrases.length > 0 && (
                  <div className="text-xs text-slate-600">
                    <strong>全文重点短语：</strong>
                    {activeArticle.keyPhrases.join(' · ')}
                  </div>
                )}
              </div>

              {/* Reading Comprehension Questions or Completion */}
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-base font-semibold text-slate-900">
                    {linkedQuestions.length > 0
                      ? `阅读理解检测（共 ${linkedQuestions.length} 题）`
                      : '教材课文精读打卡'}
                  </h3>
                  {completedReadingIds.includes(activeArticle.id) && (
                    <span className="text-xs font-medium text-emerald-700 flex items-center gap-1">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>已完成</span>
                    </span>
                  )}
                </div>

                {linkedQuestions.length === 0 ? (
                  <div className="space-y-4">
                    <p className="text-sm text-slate-600">
                      本篇为教材原版精读语篇，可逐句点击文本听取语音朗读并梳理段落脉络。读完后点击下方按钮记录阅读完成。
                    </p>
                    <button
                      type="button"
                      disabled={completedReadingIds.includes(activeArticle.id)}
                      onClick={() => onMarkReadingCompleted(activeArticle.id)}
                      className="px-5 py-2.5 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:bg-emerald-600 rounded-lg"
                    >
                      {completedReadingIds.includes(activeArticle.id)
                        ? '本篇已标记完成'
                        : '标记本篇阅读已完成'}
                    </button>
                  </div>
                ) : (
                  <>
                    {linkedQuestions.map((q, idx) => {
                      const chosen = answers[q.id] ?? '';
                      const expected = Array.isArray(q.correctAnswer)
                        ? q.correctAnswer[0]
                        : q.correctAnswer;
                      const isCorrect = submitted && chosen === expected;
                      return (
                        <div
                          key={q.id}
                          className="space-y-2.5 border-b border-slate-100 pb-4 last:border-b-0"
                        >
                          <div className="text-sm font-medium text-slate-900">
                            {idx + 1}. {q.prompt}
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {q.options?.map((opt) => (
                              <button
                                key={opt}
                                type="button"
                                disabled={submitted}
                                onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: opt }))}
                                className={`p-3 text-left text-sm rounded-lg border transition-colors ${
                                  chosen === opt
                                    ? 'border-blue-600 bg-blue-50 text-blue-900 font-medium'
                                    : 'border-slate-200 bg-white hover:bg-slate-50'
                                }`}
                              >
                                {opt}
                              </button>
                            ))}
                          </div>
                          {submitted && (
                            <div className="text-xs space-y-1 pt-1">
                              <div
                                className={`flex items-center gap-1.5 font-medium ${
                                  isCorrect ? 'text-emerald-700' : 'text-red-700'
                                }`}
                              >
                                {isCorrect ? (
                                  <CheckCircle2 className="w-4 h-4" />
                                ) : (
                                  <XCircle className="w-4 h-4" />
                                )}
                                <span>{isCorrect ? '回答正确' : `正确答案：${expected}`}</span>
                              </div>
                              <div className="text-slate-600">{q.explanationZh}</div>
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {!submitted ? (
                      <button
                        type="button"
                        onClick={handleSubmit}
                        className="px-5 py-2.5 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
                      >
                        提交阅读答案
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setAnswers({});
                          setSubmitted(false);
                        }}
                        className="px-4 py-2 text-sm font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200/80 rounded-lg"
                      >
                        重新作答
                      </button>
                    )}
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
