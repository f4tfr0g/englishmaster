import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  ChevronRight,
  Loader2,
  Mic,
  Search,
  Sparkles,
  Square,
  Volume2,
} from 'lucide-react';
import type {
  BookId,
  PronunciationScoreRecord,
  SpeakingAiEvaluation,
  SpeakingScenario,
  TextbookVolume,
} from '../types/learning';
import { AudioRecorderCanvas } from './AudioRecorderCanvas';
import { speakEnglishText } from '../utils/audioSpeech';
import {
  evaluatePronunciationTranscript,
  type SpeechScoreResult,
} from '../utils/speechAnalysis';

interface SpeakingViewProps {
  books?: TextbookVolume[];
  speakings: SpeakingScenario[];
  ttsRate: number;
  onLogSpeakingPractice: (title: string) => void;
  onRecordPronunciationScore?: (
    record: Omit<PronunciationScoreRecord, 'id' | 'timestamp' | 'dateKey'>,
  ) => void;
}

type SpeakingFilter = 'all' | 'textbook' | 'original' | BookId;

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string }; isFinal?: boolean }> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export const SpeakingView: React.FC<SpeakingViewProps> = ({
  books = [],
  speakings,
  ttsRate,
  onLogSpeakingPractice,
  onRecordPronunciationScore,
}) => {
  const [filter, setFilter] = useState<SpeakingFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>(speakings[0]?.id ?? '');
  const [myRole, setMyRole] = useState<'A' | 'B'>('B');
  const [practiceLineIdx, setPracticeLineIdx] = useState(0);

  // Web Speech API Recognition + AI Evaluation state
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const [isListening, setIsListening] = useState(false);
  const [spokenText, setSpokenText] = useState('');
  const [speechError, setSpeechError] = useState<string | null>(null);
  const [localScore, setLocalScore] = useState<SpeechScoreResult | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiEval, setAiEval] = useState<SpeakingAiEvaluation | null>(null);

  const textbookSpeakings = useMemo(
    () => speakings.filter((s) => s.source === '教材原文'),
    [speakings],
  );
  const originalSpeakings = useMemo(
    () => speakings.filter((s) => s.source !== '教材原文'),
    [speakings],
  );

  const filteredSpeakings = useMemo(() => {
    const base =
      filter === 'all'
        ? speakings
        : filter === 'textbook'
          ? textbookSpeakings
          : filter === 'original'
            ? originalSpeakings
            : speakings.filter((s) => s.bookId === filter);

    const q = searchQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.titleEn.toLowerCase().includes(q) ||
        item.descriptionZh.toLowerCase().includes(q) ||
        item.keyWords.some((k) => k.toLowerCase().includes(q)),
    );
  }, [speakings, textbookSpeakings, originalSpeakings, filter, searchQuery]);

  const active = filteredSpeakings.find((s) => s.id === selectedId) ?? filteredSpeakings[0];
  const targetLine = active
    ? active.dialogue[practiceLineIdx % active.dialogue.length]
    : undefined;

  useEffect(() => {
    setSpokenText('');
    setSpeechError(null);
    setLocalScore(null);
    setAiEval(null);
    setAiError(null);
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      setIsListening(false);
    }
  }, [active?.id, practiceLineIdx]);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  const handleApplyFilter = (next: SpeakingFilter) => {
    setFilter(next);
    setPracticeLineIdx(0);
    const nextList =
      next === 'all'
        ? speakings
        : next === 'textbook'
          ? textbookSpeakings
          : next === 'original'
            ? originalSpeakings
            : speakings.filter((s) => s.bookId === next);
    if (nextList[0]) setSelectedId(nextList[0].id);
  };

  const evaluateLocally = (transcript: string, logToReport: boolean) => {
    if (!targetLine || !active) return;
    const res = evaluatePronunciationTranscript(targetLine.en, transcript);
    setLocalScore(res);
    if (logToReport && transcript.trim().length > 0) {
      onRecordPronunciationScore?.({
        targetType: 'sentence',
        targetLabel: active.title.slice(0, 16),
        spokenText: transcript.trim(),
        score: res.score,
        feedbackZh: res.feedbackZh,
      });
      onLogSpeakingPractice(`口语语音识别跟读：${active.title} (${res.score}分)`);
    }
  };

  const startSpeechRecognition = () => {
    if (!targetLine) return;
    setSpeechError(null);
    setAiError(null);
    setAiEval(null);

    const win = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRecognition;
      webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
    };
    const SpeechRecCtor = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRecCtor) {
      setSpeechError(
        '当前浏览器不支持 Web Speech API 语音识别（推荐使用桌面端 Chrome / Edge）。你也可以在下方文本框输入朗读识别文本进行对比与 AI 评估。',
      );
      return;
    }

    try {
      const recognition = new SpeechRecCtor();
      recognitionRef.current = recognition;
      recognition.lang = 'en-US';
      recognition.interimResults = true;
      recognition.continuous = false;
      recognition.maxAlternatives = 1;

      let latestTranscript = '';

      recognition.onresult = (ev) => {
        const parts: string[] = [];
        for (let i = 0; i < ev.results.length; i++) {
          parts.push(ev.results[i][0].transcript);
        }
        latestTranscript = parts.join(' ').trim();
        setSpokenText(latestTranscript);
        evaluateLocally(latestTranscript, false);
      };

      recognition.onerror = (ev) => {
        setIsListening(false);
        if (ev.error === 'not-allowed') {
          setSpeechError('麦克风权限被拒绝，请在浏览器地址栏允许访问麦克风后重试。');
        } else if (ev.error === 'no-speech') {
          setSpeechError('未检测到语音输入，请靠近麦克风清晰朗读目标句子。');
        } else {
          setSpeechError(`语音识别暂停 (${ev.error})，请重试或在下方输入框进行文本模拟评测。`);
        }
      };

      recognition.onend = () => {
        setIsListening(false);
        if (latestTranscript.trim()) {
          evaluateLocally(latestTranscript, true);
        }
      };

      setSpokenText('');
      setLocalScore(null);
      setIsListening(true);
      recognition.start();
    } catch {
      setIsListening(false);
      setSpeechError('启动语音识别失败，请检查麦克风权限或浏览器兼容性。');
    }
  };

  const stopSpeechRecognition = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
    }
    setIsListening(false);
  };

  const handleRequestAiEvaluation = async () => {
    if (!targetLine || !active) return;
    const textToEval = spokenText.trim();
    if (!textToEval) {
      setAiError('请先使用语音识别朗读该句（或在下方输入识别文本）后再发起 AI 深度评估。');
      return;
    }

    setAiLoading(true);
    setAiError(null);
    try {
      const resp = await fetch('/api/speaking/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetText: targetLine.en,
          spokenText: textToEval,
          scenarioTitle: active.title,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setAiError(data.error || 'AI 口语评估暂时不可用，请稍后重试。');
        return;
      }
      const evaluation = data as SpeakingAiEvaluation;
      setAiEval(evaluation);
      onRecordPronunciationScore?.({
        targetType: 'sentence',
        targetLabel: active.title.slice(0, 16),
        spokenText: textToEval,
        score: evaluation.score,
        feedbackZh: evaluation.fluencyNote,
      });
    } catch {
      setAiError('无法连接 AI 口语评估服务，请稍后重试。');
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left Scenario Selector */}
      <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl flex flex-col max-h-[820px]">
        <div className="p-3.5 border-b border-slate-100 space-y-2.5">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="口语场景来源筛选">
            <button
              type="button"
              data-testid="speaking-filter-all"
              onClick={() => handleApplyFilter('all')}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors ${
                filter === 'all'
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              全部 ({speakings.length})
            </button>
            <button
              type="button"
              data-testid="speaking-filter-textbook"
              onClick={() => handleApplyFilter('textbook')}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors flex items-center gap-1 ${
                filter === 'textbook'
                  ? 'bg-blue-600 text-white'
                  : 'bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200/80'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
              <span>教材课文 ({textbookSpeakings.length})</span>
            </button>
            <button
              type="button"
              data-testid="speaking-filter-original"
              onClick={() => handleApplyFilter('original')}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors flex items-center gap-1 ${
                filter === 'original'
                  ? 'bg-blue-600 text-white'
                  : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200/80'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>系统原创 ({originalSpeakings.length})</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            {books.length > 0 && (
              <select
                aria-label="按册别筛选口语对话"
                value={filter}
                onChange={(e) => handleApplyFilter(e.target.value as SpeakingFilter)}
                className="flex-1 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs bg-white text-slate-900"
              >
                <option value="all">全部口语情景 ({speakings.length})</option>
                <option value="textbook">全部教材课文对话 ({textbookSpeakings.length})</option>
                <option value="original">全部系统原创场景 ({originalSpeakings.length})</option>
                {books.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.title}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="relative">
            <Search
              className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜索主题、单元或关键词..."
              aria-label="搜索口语训练情景"
              className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50/70 focus:bg-white focus:outline-none focus:border-blue-500 text-slate-900"
            />
          </div>
        </div>

        <div className="divide-y divide-slate-100 overflow-y-auto flex-1">
          {filteredSpeakings.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              未找到匹配的口语对话，请清空搜索或切换分类。
            </div>
          ) : (
            filteredSpeakings.map((item) => {
              const isSelected = active?.id === item.id;
              const isTextbook = item.source === '教材原文';
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(item.id);
                    setPracticeLineIdx(0);
                  }}
                  className={`w-full text-left p-4 transition-colors ${
                    isSelected ? 'bg-blue-50' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                    <span className="truncate">{item.titleEn}</span>
                    <span
                      className={`shrink-0 px-1.5 py-0.5 rounded text-[11px] font-medium ${
                        isTextbook
                          ? 'bg-blue-100/70 text-blue-700'
                          : 'bg-emerald-100/70 text-emerald-700'
                      }`}
                    >
                      {item.source}
                    </span>
                  </div>
                  <div className="font-semibold text-sm text-slate-900 mt-1">{item.title}</div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    共 {item.dialogue.length} 句对话 · 支持语音识别与 AI 发音点评
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Right Active Speaking Practice Workspace */}
      <div className="lg:col-span-8 space-y-6">
        {!active || !targetLine ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
            请从左侧选择一个口语训练情景开始跟读练习。
          </div>
        ) : (
          <>
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
                <div className="space-y-1">
                  <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded font-medium ${
                        active.source === '教材原文'
                          ? 'bg-blue-50 text-blue-700 border border-blue-200/80'
                          : 'bg-emerald-50 text-emerald-700 border border-emerald-200/80'
                      }`}
                    >
                      {active.source}
                    </span>
                    <span>{active.titleEn}</span>
                  </div>
                  <h2 className="font-display text-xl font-bold text-slate-900">{active.title}</h2>
                  <p className="text-sm text-slate-600">{active.descriptionZh}</p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      speakEnglishText(active.dialogue.map((l) => l.en).join(' '), ttsRate)
                    }
                    className="px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200/80 rounded-lg flex items-center gap-1.5"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>整段示范朗读</span>
                  </button>
                  <div className="flex items-center gap-1">
                    <span className="text-xs text-slate-500 mr-0.5">我扮演：</span>
                    {(['A', 'B'] as const).map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setMyRole(r)}
                        className={`px-2.5 py-1.5 text-xs font-medium rounded-lg ${
                          myRole === r
                            ? 'bg-blue-600 text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        角色 {r}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Useful Expressions */}
              {active.usefulExpressions.length > 0 && (
                <div>
                  <div className="text-xs font-medium text-slate-500 mb-2">
                    常用表达与核心句型（点击听标准发音）
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {active.usefulExpressions.map((exp, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => speakEnglishText(exp.en, ttsRate)}
                        className="border border-slate-200 rounded-lg p-3 text-left hover:border-blue-400 flex items-center justify-between gap-2 transition-colors"
                      >
                        <div>
                          <div className="text-sm font-medium text-slate-900">{exp.en}</div>
                          <div className="text-xs text-slate-500 mt-0.5">{exp.zh}</div>
                        </div>
                        <Volume2 className="w-4 h-4 text-blue-600 shrink-0" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Role-play Dialogue */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="text-xs font-medium text-slate-500">
                    角色扮演对话（点击“跟读这句”切换下方语音识别与波形对比目标句）
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setPracticeLineIdx((prev) => (prev + 1) % active.dialogue.length)
                    }
                    className="text-xs font-medium text-blue-600 hover:text-blue-700 flex items-center gap-0.5"
                  >
                    <span>下一句跟读</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="space-y-2.5">
                  {active.dialogue.map((line, idx) => {
                    const isMine = line.role === myRole;
                    const isTarget = idx === practiceLineIdx % active.dialogue.length;
                    return (
                      <div
                        key={idx}
                        className={`border rounded-xl p-4 flex items-center justify-between gap-3 transition-colors ${
                          isTarget
                            ? 'border-blue-500 bg-blue-50/60'
                            : isMine
                              ? 'border-emerald-200 bg-emerald-50/30'
                              : 'border-slate-200 bg-white'
                        }`}
                      >
                        <div className="space-y-1">
                          <div className="text-xs text-slate-500">
                            {line.name} (角色 {line.role}){' '}
                            {isMine ? '· 你的台词' : '· 对方台词'}
                          </div>
                          <div className="text-base font-medium text-slate-900 leading-relaxed">
                            {line.en}
                          </div>
                          <div className="text-xs text-slate-600">{line.zh}</div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => speakEnglishText(line.en, ttsRate)}
                            aria-label={`播放台词 ${line.en}`}
                            className="p-2 text-slate-600 hover:text-blue-600 rounded-lg"
                          >
                            <Volume2 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setPracticeLineIdx(idx)}
                            className={`px-2.5 py-1.5 text-xs font-medium rounded-lg ${
                              isTarget
                                ? 'bg-blue-600 text-white'
                                : 'text-blue-700 bg-blue-50 hover:bg-blue-100'
                            }`}
                          >
                            {isTarget ? '当前跟读' : '跟读这句'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Web Speech Recognition + AI Pronunciation Coach */}
            <div
              data-testid="speaking-speech-recognition-card"
              className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                    <Mic className="w-4 h-4 text-blue-600" />
                    <span>实时语音识别对比与 AI 口语评分</span>
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    通过 Web Speech API 实时识别你的朗读，逐词比对标准台词并支持调用 AI 生成发音改进建议
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {!isListening ? (
                    <button
                      type="button"
                      data-testid="speaking-start-recognition-btn"
                      onClick={startSpeechRecognition}
                      className="px-3.5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg flex items-center gap-1.5"
                    >
                      <Mic className="w-3.5 h-3.5" />
                      <span>开始语音识别朗读</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={stopSpeechRecognition}
                      className="px-3.5 py-2 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg flex items-center gap-1.5"
                    >
                      <Square className="w-3.5 h-3.5" />
                      <span>停止识别</span>
                    </button>
                  )}

                  <button
                    type="button"
                    data-testid="speaking-ai-eval-btn"
                    disabled={aiLoading}
                    onClick={handleRequestAiEvaluation}
                    className="px-3.5 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 rounded-lg flex items-center gap-1.5"
                  >
                    {aiLoading ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>AI 评估中...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>AI 发音深度评分</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
                <div className="text-[11px] text-slate-500">标准台词：</div>
                <div className="text-sm font-semibold text-slate-900">{targetLine.en}</div>
                <div className="pt-2 border-t border-slate-200/80 space-y-1.5">
                  <label htmlFor="speaking-transcript-input" className="text-[11px] text-slate-500 block">
                    语音识别结果（支持实时识别自动填入，也可手动输入对比测试）：
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="speaking-transcript-input"
                      data-testid="speaking-transcript-input"
                      type="text"
                      value={spokenText}
                      onChange={(e) => setSpokenText(e.target.value)}
                      placeholder="点击“开始语音识别朗读”开口跟读，或在此输入朗读文本..."
                      className="flex-1 px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-blue-500"
                    />
                    <button
                      type="button"
                      data-testid="speaking-local-score-btn"
                      onClick={() => evaluateLocally(spokenText, true)}
                      disabled={!spokenText.trim()}
                      className="px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 disabled:opacity-50 rounded-lg whitespace-nowrap"
                    >
                      立即比对打分
                    </button>
                  </div>
                </div>
              </div>

              {speechError && (
                <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">
                  {speechError}
                </div>
              )}

              {localScore && (
                <div
                  data-testid="speaking-local-score-panel"
                  className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-800">
                      实时识别匹配度（已计入学习报告发音曲线）
                    </span>
                    <span
                      className={`px-2.5 py-1 rounded-lg text-sm font-bold font-mono ${
                        localScore.score >= 85
                          ? 'bg-emerald-100 text-emerald-800'
                          : localScore.score >= 65
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-red-100 text-red-700'
                      }`}
                    >
                      {localScore.score} / 100 分
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {localScore.wordMatches.map((wm, idx) => (
                      <span
                        key={`${wm.word}-${idx}`}
                        className={`px-2 py-0.5 rounded text-xs font-medium ${
                          wm.status === 'matched'
                            ? 'bg-emerald-100 text-emerald-800'
                            : wm.status === 'close'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-red-100 text-red-700 line-through'
                        }`}
                      >
                        {wm.word}
                      </span>
                    ))}
                  </div>

                  <p className="text-xs text-slate-700">{localScore.feedbackZh}</p>
                  {localScore.tips.length > 0 && (
                    <ul className="list-disc pl-4 text-xs text-slate-600 space-y-1">
                      {localScore.tips.map((tip, idx) => (
                        <li key={idx}>{tip}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {aiError && (
                <div
                  data-testid="speaking-ai-error"
                  className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg p-3 flex items-center gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{aiError}</span>
                </div>
              )}

              {aiEval && (
                <div
                  data-testid="speaking-ai-eval-panel"
                  className="p-4 rounded-xl bg-indigo-50/70 border border-indigo-200 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-indigo-900">
                      AI 口语发音深度评估 · {aiEval.providerLabel}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="px-2.5 py-0.5 rounded bg-indigo-600 text-white text-xs font-bold">
                        AI 评分 {aiEval.score} 分
                      </span>
                      <span className="px-2 py-0.5 rounded bg-white text-indigo-800 text-xs font-medium border border-indigo-200">
                        准确度 {aiEval.accuracyPct}%
                      </span>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                    <div className="bg-white rounded-lg p-3 border border-indigo-100">
                      <div className="text-slate-500 font-medium">流畅度与连读评价</div>
                      <div className="text-slate-800 mt-1">{aiEval.fluencyNote}</div>
                    </div>
                    <div className="bg-white rounded-lg p-3 border border-indigo-100">
                      <div className="text-slate-500 font-medium">重音与语调建议</div>
                      <div className="text-slate-800 mt-1">{aiEval.intonationNote}</div>
                    </div>
                  </div>
                  {aiEval.improvementTips.length > 0 && (
                    <div className="bg-white rounded-lg p-3 border border-indigo-100 text-xs">
                      <div className="font-medium text-indigo-900 mb-1">针对性改进清单：</div>
                      <ul className="list-disc pl-4 text-slate-700 space-y-1">
                        {aiEval.improvementTips.map((t, i) => (
                          <li key={i}>{t}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>

            <AudioRecorderCanvas
              sentenceEn={targetLine.en}
              sentenceZh={targetLine.zh}
              ttsRate={ttsRate}
              onPracticeDone={() => onLogSpeakingPractice(`口语情景练习：${active.title}`)}
            />
          </>
        )}
      </div>
    </div>
  );
};
