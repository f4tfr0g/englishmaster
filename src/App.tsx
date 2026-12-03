/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { useEffect, useMemo, useState } from 'react';
import type {
  AiStudyPlanResponse,
  BookId,
  CurriculumImportPayload,
  NavSectionId,
  PronunciationScoreRecord,
  QuizAttemptRecord,
  QuizQuestion,
  ReadingArticle,
  UnitProgressState,
  UserSettings,
  VocabularyWord,
} from './types/learning';
import { getBaseBundle, mergeImportedPayloads } from './utils/curriculumData';
import { attachQuestionContexts } from './utils/quizMaterialResolver';
import {
  createEmptyLearningState,
  DEFAULT_SETTINGS,
  getDateKey,
  loadLearningState,
  loadUserSettings,
  saveLearningState,
  saveUserSettings,
  type PersistedLearningState,
} from './utils/storage';
import { createInitialVocabProgress, updateVocabProgress } from './utils/spacedRepetition';
import { mergeMistakeRecords, type GradedQuizResult } from './utils/quizEngine';
import {
  builtInQuizUnitTestAdapter,
  defaultKnowledgeMasteryEngine,
  type PerformanceSignal,
} from './engine/knowledgeMastery';
import { setPreferredSpeechAccent, setPreferredSpeechVoiceURI } from './utils/audioSpeech';
import { AppShell } from './components/AppShell';
import { DashboardView } from './components/DashboardView';
import { CurriculumView } from './components/CurriculumView';
import { VocabularyView, type VocabLaunchPreset } from './components/VocabularyView';
import type { VocabReviewJumpOptions } from './components/DueVocabReminderWidget';
import { GrammarView } from './components/GrammarView';
import { PronunciationView } from './components/PronunciationView';
import { ListeningView } from './components/ListeningView';
import { SpeakingView } from './components/SpeakingView';
import { ReadingView } from './components/ReadingView';
import { WritingView } from './components/WritingView';
import { UnifiedQuizView, type QuizLaunchPreset } from './components/UnifiedQuizView';
import { MistakesView } from './components/MistakesView';
import { ReportView } from './components/ReportView';
import { ZhongkaoView } from './components/ZhongkaoView';
import { AiTutorChatView } from './components/AiTutorChatView';
import { SystemArchitectureHubView } from './components/SystemArchitectureHubView';
import { SettingsView } from './components/SettingsView';

export default function App() {
  const [settings, setSettings] = useState<UserSettings>(() => loadUserSettings());
  const [learningState, setLearningState] = useState<PersistedLearningState>(() =>
    createEmptyLearningState(),
  );
  const [hydrated, setHydrated] = useState(false);

  const [activeSection, setActiveSection] = useState<NavSectionId>('dashboard');
  const [selectedBookId, setSelectedBookId] = useState<BookId>(settings.currentBookId);
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(null);
  const [quizPreset, setQuizPreset] = useState<QuizLaunchPreset | null>(null);
  const [vocabLaunchPreset, setVocabLaunchPreset] = useState<VocabLaunchPreset | null>(null);

  useEffect(() => {
    let mounted = true;
    loadLearningState().then((loaded) => {
      if (!mounted) return;
      setLearningState(loaded);
      setHydrated(true);
    });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    saveLearningState(learningState);
  }, [learningState, hydrated]);

  useEffect(() => {
    setPreferredSpeechVoiceURI(settings.ttsVoiceURI ?? '');
    setPreferredSpeechAccent(settings.ttsAccent ?? 'en-GB');
  }, [settings.ttsVoiceURI, settings.ttsAccent]);

  const bundle = useMemo(() => {
    const base = getBaseBundle();
    const merged = mergeImportedPayloads(base, learningState.importedPayloads);
    const customReadings = learningState.customReadings ?? [];
    const customQuestions = learningState.customQuestions ?? [];
    if (customReadings.length === 0 && customQuestions.length === 0) return merged;

    const readingMap = new Map(merged.readings.map((r) => [r.id, r]));
    for (const r of customReadings) {
      readingMap.set(r.id, r);
    }
    const questionMap = new Map(merged.questions.map((q) => [q.id, q]));
    for (const q of customQuestions) {
      questionMap.set(q.id, q);
    }
    const mergedReadings = [
      ...customReadings,
      ...merged.readings.filter((r) => !customReadings.some((cr) => cr.id === r.id)),
    ];
    const enrichedQuestions = attachQuestionContexts(Array.from(questionMap.values()), {
      readings: mergedReadings,
      listenings: merged.listenings,
      phonemes: merged.phonemes,
      speechFlow: merged.speechFlow,
      books: merged.books,
      units: merged.units,
      grammar: merged.grammar,
    });
    return {
      ...merged,
      readings: mergedReadings,
      questions: enrichedQuestions,
    };
  }, [learningState.importedPayloads, learningState.customReadings, learningState.customQuestions]);

  const appendStudyLog = (
    prev: PersistedLearningState,
    module: NavSectionId,
    title: string,
    minutes: number,
  ): PersistedLearningState['studyLogs'] => {
    const entry = {
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      dateKey: getDateKey(),
      module,
      title,
      minutes,
      timestamp: Date.now(),
    };
    return [entry, ...prev.studyLogs].slice(0, 120);
  };

  const handleUpdateSettings = (next: UserSettings) => {
    setSettings(next);
    setSelectedBookId(next.currentBookId);
    saveUserSettings(next);
  };

  const handleChangeCurrentBook = (bookId: BookId) => {
    const next = { ...settings, currentBookId: bookId };
    handleUpdateSettings(next);
  };

  const handleNavigate = (section: NavSectionId) => {
    setActiveSection(section);
    if (section !== 'quiz') setQuizPreset(null);
    if (section !== 'vocabulary') setVocabLaunchPreset(null);
    setLearningState((prev) => ({ ...prev, lastVisitedSection: section }));
  };

  const handleOpenVocabReview = (options?: VocabReviewJumpOptions) => {
    setVocabLaunchPreset({
      statusFilter: options?.statusFilter ?? 'due',
      sortMode: options?.sortMode ?? 'due_first',
      mode: options?.mode ?? 'browse',
      wordId: options?.wordId,
      nonce: Date.now(),
    });
    setActiveSection('vocabulary');
    setLearningState((prev) => ({ ...prev, lastVisitedSection: 'vocabulary' }));
  };

  const handleOpenBook = (bookId: BookId) => {
    setSelectedBookId(bookId);
    setSelectedUnitId(null);
    handleNavigate('curriculum');
  };

  const handleOpenUnit = (unitId: string) => {
    const unit = bundle.units.find((u) => u.id === unitId);
    if (unit) setSelectedBookId(unit.bookId);
    setSelectedUnitId(unitId);
    handleNavigate('curriculum');
  };

  const handleUpdateUnitProgress = (unitId: string, patch: Partial<UnitProgressState>) => {
    const unit = bundle.units.find((u) => u.id === unitId);
    setLearningState((prev) => {
      const existing = prev.unitProgress[unitId] ?? {
        unitId,
        status: 'not_started',
        completedTasks: [],
        projectNote: '',
        updatedAt: Date.now(),
      };
      const nextUnit: UnitProgressState = {
        ...existing,
        ...patch,
        updatedAt: Date.now(),
      };
      return {
        ...prev,
        unitProgress: { ...prev.unitProgress, [unitId]: nextUnit },
        lastVisitedUnitId: unitId,
        studyLogs: appendStudyLog(
          prev,
          'curriculum',
          `教材同步：${unit ? `${unit.unitNumber} ${unit.title}` : unitId}`,
          3,
        ),
      };
    });
  };

  const handleRecordVocabReview = (wordId: string, isCorrect: boolean) => {
    const wordObj = bundle.vocabulary.find((v) => v.id === wordId);
    setLearningState((prev) => {
      const updated = updateVocabProgress(prev.vocabProgress[wordId], wordId, isCorrect);
      return {
        ...prev,
        vocabProgress: { ...prev.vocabProgress, [wordId]: updated },
        studyLogs: appendStudyLog(
          prev,
          'vocabulary',
          `单词记忆：${wordObj?.word ?? wordId}`,
          1,
        ),
      };
    });
  };

  const handleToggleVocabFavorite = (wordId: string) => {
    setLearningState((prev) => {
      const base = prev.vocabProgress[wordId] ?? createInitialVocabProgress(wordId);
      return {
        ...prev,
        vocabProgress: {
          ...prev.vocabProgress,
          [wordId]: { ...base, isFavorite: !base.isFavorite },
        },
      };
    });
  };

  const handleToggleVocabHard = (wordId: string) => {
    setLearningState((prev) => {
      const base = prev.vocabProgress[wordId] ?? createInitialVocabProgress(wordId);
      return {
        ...prev,
        vocabProgress: {
          ...prev.vocabProgress,
          [wordId]: { ...base, isHardWord: !base.isHardWord },
        },
      };
    });
  };

  const handleMarkGrammarCompleted = (grammarId: string) => {
    const g = bundle.grammar.find((item) => item.id === grammarId);
    setLearningState((prev) => {
      const exists = prev.completedGrammarIds.includes(grammarId);
      const nextIds = exists
        ? prev.completedGrammarIds.filter((id) => id !== grammarId)
        : [...prev.completedGrammarIds, grammarId];
      return {
        ...prev,
        completedGrammarIds: nextIds,
        studyLogs: exists
          ? prev.studyLogs
          : appendStudyLog(prev, 'grammar', `语法学习：${g?.title ?? grammarId}`, 5),
      };
    });
  };

  const handleMarkPhonemePracticed = (phonemeId: string) => {
    const ph = bundle.phonemes.find((item) => item.id === phonemeId);
    setLearningState((prev) => {
      const exists = prev.practicedPhonemeIds.includes(phonemeId);
      if (exists) return prev;
      return {
        ...prev,
        practicedPhonemeIds: [...prev.practicedPhonemeIds, phonemeId],
        studyLogs: appendStudyLog(
          prev,
          'pronunciation',
          `音标发音练习：${ph?.symbol ?? phonemeId}`,
          2,
        ),
      };
    });
  };

  const handleRecordPronunciationScore = (
    record: Omit<PronunciationScoreRecord, 'id' | 'timestamp' | 'dateKey'>,
  ) => {
    const entry: PronunciationScoreRecord = {
      ...record,
      id: `pron-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
      dateKey: getDateKey(),
    };
    setLearningState((prev) => ({
      ...prev,
      pronunciationScores: [...(prev.pronunciationScores ?? []), entry].slice(-80),
      studyLogs: appendStudyLog(
        prev,
        record.targetType === 'phoneme' ? 'pronunciation' : 'speaking',
        `发音评测：${record.targetLabel} (${record.score}分)`,
        2,
      ),
    }));
  };

  const handleAddWordToVocab = (word: VocabularyWord) => {
    setLearningState((prev) => {
      const existing = prev.vocabProgress[word.id];
      const nextRecord = existing
        ? { ...existing, isHardWord: true, nextReviewAt: Date.now() }
        : {
            ...createInitialVocabProgress(word.id),
            isHardWord: true,
            isFavorite: true,
            nextReviewAt: Date.now(),
          };
      return {
        ...prev,
        vocabProgress: {
          ...prev.vocabProgress,
          [word.id]: nextRecord,
        },
        studyLogs: appendStudyLog(prev, 'vocabulary', `阅读/听力收录生词：${word.word}`, 1),
      };
    });
  };

  const handleSaveStudyPlan = (plan: AiStudyPlanResponse) => {
    setLearningState((prev) => ({
      ...prev,
      savedStudyPlan: plan,
    }));
  };

  const handleRecordKnowledgeSignal = (signal: PerformanceSignal) => {
    setLearningState((prev) => ({
      ...prev,
      knowledgeMastery: defaultKnowledgeMasteryEngine.evaluateBatch(
        prev.knowledgeMastery ?? {},
        [signal],
      ),
    }));
  };

  const handleRecordSingleQuestion = (
    question: QuizQuestion,
    userAnswer: string,
    isCorrect: boolean,
  ) => {
    const now = Date.now();
    const signal: PerformanceSignal = {
      knowledgeId: question.knowledgeId,
      isCorrect,
      scoreRatio: isCorrect ? 1 : 0,
      difficulty: question.difficulty,
      source: 'single_question',
      timestamp: now,
    };
    setLearningState((prev) => ({
      ...prev,
      knowledgeMastery: defaultKnowledgeMasteryEngine.evaluateBatch(
        prev.knowledgeMastery ?? {},
        [signal],
      ),
      mistakes: isCorrect
        ? prev.mistakes
        : mergeMistakeRecords(prev.mistakes, [
            {
              question,
              userAnswer,
              isCorrect,
              earnedPoints: 0,
            },
          ]),
    }));
  };

  const handleCompleteQuiz = (graded: GradedQuizResult, attempt: QuizAttemptRecord) => {
    const signals = builtInQuizUnitTestAdapter.toPerformanceSignals(graded.items, attempt.timestamp);
    setLearningState((prev) => ({
      ...prev,
      knowledgeMastery: defaultKnowledgeMasteryEngine.evaluateBatch(
        prev.knowledgeMastery ?? {},
        signals,
      ),
      quizAttempts: [attempt, ...prev.quizAttempts].slice(0, 100),
      mistakes: mergeMistakeRecords(prev.mistakes, graded.items),
      studyLogs: appendStudyLog(
        prev,
        'quiz',
        `测验完成：${attempt.title} (${graded.accuracyPct}%)`,
        Math.max(1, Math.round(attempt.durationSec / 60)),
      ),
    }));
  };

  const handleLaunchPresetQuiz = (preset: QuizLaunchPreset) => {
    setQuizPreset({ ...preset });
    setActiveSection('quiz');
  };

  const handleImportTextbookPayload = (payload: CurriculumImportPayload) => {
    setLearningState((prev) => ({
      ...prev,
      importedPayloads: [...prev.importedPayloads, payload],
    }));
  };

  const handleAddGeneratedReadings = (
    newReadings: ReadingArticle[],
    newQuestions: QuizQuestion[],
  ) => {
    setLearningState((prev) => ({
      ...prev,
      customReadings: [
        ...newReadings,
        ...(prev.customReadings ?? []).filter(
          (existing) => !newReadings.some((nr) => nr.id === existing.id),
        ),
      ],
      customQuestions: [
        ...(prev.customQuestions ?? []).filter(
          (existing) => !newQuestions.some((nq) => nq.id === existing.id),
        ),
        ...newQuestions,
      ],
      studyLogs: appendStudyLog(
        prev,
        'reading',
        `AI 生成 ${newReadings.length} 篇蓝思科普短文（含 ${newQuestions.length} 题）`,
        2,
      ),
    }));
  };

  const handleRestoreBackup = (
    restoredSettings: UserSettings,
    restoredState: PersistedLearningState,
  ) => {
    setSettings(restoredSettings);
    saveUserSettings(restoredSettings);
    setSelectedBookId(restoredSettings.currentBookId);
    setLearningState(restoredState);
  };

  const handleResetAllData = () => {
    const empty = createEmptyLearningState();
    setLearningState(empty);
    saveLearningState(empty);
    setSettings(DEFAULT_SETTINGS);
    saveUserSettings(DEFAULT_SETTINGS);
    setSelectedBookId(DEFAULT_SETTINGS.currentBookId);
    setSelectedUnitId(null);
  };

  if (!hydrated) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-600">
        正在加载初中英语智能学习系统本地数据...
      </div>
    );
  }

  return (
    <AppShell
      activeSection={activeSection}
      onSelectSection={handleNavigate}
      currentBookId={settings.currentBookId}
      books={bundle.books}
      onChangeBook={handleChangeCurrentBook}
      onStartDailyQuiz={() =>
        handleLaunchPresetQuiz({
          mode: 'random',
          title: '今日综合巩固练习',
          moduleFilter: 'all',
        })
      }
    >
      {activeSection === 'dashboard' && (
        <DashboardView
          settings={settings}
          books={bundle.books}
          units={bundle.units}
          vocabulary={bundle.vocabulary}
          grammar={bundle.grammar}
          phonemes={bundle.phonemes}
          listenings={bundle.listenings}
          readings={bundle.readings}
          writingPrompts={bundle.writingPrompts}
          unitProgress={learningState.unitProgress}
          vocabProgress={learningState.vocabProgress}
          completedGrammarIds={learningState.completedGrammarIds}
          practicedPhonemeIds={learningState.practicedPhonemeIds}
          completedListeningIds={learningState.completedListeningIds}
          completedReadingIds={learningState.completedReadingIds}
          savedWritings={learningState.savedWritings}
          mistakes={learningState.mistakes}
          quizAttempts={learningState.quizAttempts}
          studyLogs={learningState.studyLogs}
          pronunciationScores={learningState.pronunciationScores ?? []}
          savedStudyPlan={learningState.savedStudyPlan}
          onSaveStudyPlan={handleSaveStudyPlan}
          onNavigate={handleNavigate}
          onOpenBook={handleOpenBook}
          onOpenUnit={handleOpenUnit}
          onOpenVocabReview={handleOpenVocabReview}
          onRecordVocabReview={handleRecordVocabReview}
          onUpdateSettings={handleUpdateSettings}
        />
      )}

      {activeSection === 'curriculum' && (
        <CurriculumView
          books={bundle.books}
          units={bundle.units}
          vocabulary={bundle.vocabulary}
          grammar={bundle.grammar}
          questions={bundle.questions}
          selectedBookId={selectedBookId}
          selectedUnitId={selectedUnitId}
          unitProgress={learningState.unitProgress}
          ttsRate={settings.ttsRate}
          onSelectBook={(id) => {
            setSelectedBookId(id);
            setSelectedUnitId(null);
          }}
          onSelectUnit={setSelectedUnitId}
          onUpdateUnitProgress={handleUpdateUnitProgress}
          onStartUnitQuiz={(unitId) => {
            const u = bundle.units.find((item) => item.id === unitId);
            handleLaunchPresetQuiz({
              mode: 'unit',
              title: `${u?.unitNumber ?? ''} ${u?.title ?? ''} 单元检测`,
              unitId,
            });
          }}
          onNavigateModule={handleNavigate}
        />
      )}

      {activeSection === 'vocabulary' && (
        <VocabularyView
          books={bundle.books}
          units={bundle.units}
          vocabulary={bundle.vocabulary}
          vocabProgress={learningState.vocabProgress}
          showPhoneticUs={settings.showPhoneticUs}
          ttsRate={settings.ttsRate}
          launchPreset={vocabLaunchPreset}
          onRecordVocabReview={handleRecordVocabReview}
          onToggleFavorite={handleToggleVocabFavorite}
          onToggleHardWord={handleToggleVocabHard}
        />
      )}

      {activeSection === 'grammar' && (
        <GrammarView
          grammar={bundle.grammar}
          questions={bundle.questions}
          completedGrammarIds={learningState.completedGrammarIds}
          ttsRate={settings.ttsRate}
          onMarkGrammarCompleted={handleMarkGrammarCompleted}
          onRecordQuestionResult={handleRecordSingleQuestion}
        />
      )}

      {activeSection === 'pronunciation' && (
        <PronunciationView
          alphabets={bundle.alphabets}
          phonemes={bundle.phonemes}
          phonics={bundle.phonics}
          speechFlow={bundle.speechFlow}
          units={bundle.units}
          practicedPhonemeIds={learningState.practicedPhonemeIds}
          showPhoneticUs={settings.showPhoneticUs}
          ttsRate={settings.ttsRate}
          onMarkPhonemePracticed={handleMarkPhonemePracticed}
          onRecordPronunciationScore={handleRecordPronunciationScore}
          onStartPronunciationQuiz={() =>
            handleLaunchPresetQuiz({
              mode: 'topic',
              title: '语音与音标专项测试',
              moduleFilter: 'pronunciation',
            })
          }
        />
      )}

      {activeSection === 'listening' && (
        <ListeningView
          books={bundle.books}
          listenings={bundle.listenings}
          questions={bundle.questions}
          vocabulary={bundle.vocabulary}
          vocabProgress={learningState.vocabProgress}
          completedListeningIds={learningState.completedListeningIds}
          ttsRate={settings.ttsRate}
          onMarkListeningCompleted={(id) =>
            setLearningState((prev) => ({
              ...prev,
              completedListeningIds: prev.completedListeningIds.includes(id)
                ? prev.completedListeningIds
                : [...prev.completedListeningIds, id],
              studyLogs: appendStudyLog(prev, 'listening', `听力训练：${id}`, 4),
            }))
          }
          onRecordQuestionResult={handleRecordSingleQuestion}
          onAddWordToVocab={handleAddWordToVocab}
        />
      )}

      {activeSection === 'speaking' && (
        <SpeakingView
          books={bundle.books}
          speakings={bundle.speakings}
          ttsRate={settings.ttsRate}
          onRecordPronunciationScore={handleRecordPronunciationScore}
          onLogSpeakingPractice={(title) =>
            setLearningState((prev) => ({
              ...prev,
              studyLogs: appendStudyLog(prev, 'speaking', title, 3),
            }))
          }
        />
      )}

      {activeSection === 'reading' && (
        <ReadingView
          books={bundle.books}
          readings={bundle.readings}
          questions={bundle.questions}
          vocabulary={bundle.vocabulary}
          vocabProgress={learningState.vocabProgress}
          completedReadingIds={learningState.completedReadingIds}
          ttsRate={settings.ttsRate}
          onMarkReadingCompleted={(id) =>
            setLearningState((prev) => ({
              ...prev,
              completedReadingIds: prev.completedReadingIds.includes(id)
                ? prev.completedReadingIds
                : [...prev.completedReadingIds, id],
              studyLogs: appendStudyLog(prev, 'reading', `阅读精讲：${id}`, 5),
            }))
          }
          onRecordQuestionResult={handleRecordSingleQuestion}
          onAddGeneratedReadings={handleAddGeneratedReadings}
          onAddWordToVocab={handleAddWordToVocab}
        />
      )}

      {activeSection === 'writing' && (
        <WritingView
          writingPrompts={bundle.writingPrompts}
          savedWritings={learningState.savedWritings}
          onSaveWriting={(promptId, text) =>
            setLearningState((prev) => ({
              ...prev,
              savedWritings: {
                ...prev.savedWritings,
                [promptId]: { text, updatedAt: Date.now() },
              },
              studyLogs: appendStudyLog(prev, 'writing', `英语写作练习：${promptId}`, 6),
            }))
          }
        />
      )}

      {activeSection === 'quiz' && (
        <UnifiedQuizView
          questions={bundle.questions}
          readings={bundle.readings}
          listenings={bundle.listenings}
          phonemes={bundle.phonemes}
          speechFlow={bundle.speechFlow}
          ttsRate={settings.ttsRate}
          mistakes={learningState.mistakes}
          initialPreset={quizPreset}
          onCompleteQuiz={handleCompleteQuiz}
          onGoToMistakes={() => handleNavigate('mistakes')}
          onLogStudy={(title, minutes) =>
            setLearningState((prev) => ({
              ...prev,
              studyLogs: appendStudyLog(prev, 'zhongkao', title, minutes),
            }))
          }
        />
      )}

      {activeSection === 'mistakes' && (
        <MistakesView
          mistakes={learningState.mistakes}
          questions={bundle.questions}
          quizAttempts={learningState.quizAttempts}
          onMarkMastered={(mistakeId, mastered) =>
            setLearningState((prev) => ({
              ...prev,
              mistakes: prev.mistakes.map((m) =>
                m.id === mistakeId ? { ...m, mastered } : m,
              ),
            }))
          }
          onToggleFavorite={(mistakeId) =>
            setLearningState((prev) => ({
              ...prev,
              mistakes: prev.mistakes.map((m) =>
                m.id === mistakeId ? { ...m, isFavorite: !m.isFavorite } : m,
              ),
            }))
          }
          onDeleteMistake={(mistakeId) =>
            setLearningState((prev) => ({
              ...prev,
              mistakes: prev.mistakes.filter((m) => m.id !== mistakeId),
            }))
          }
          onStartMistakeQuiz={() =>
            handleLaunchPresetQuiz({
              mode: 'mistakes',
              title: '错题本专项重练',
            })
          }
          onNavigateModule={handleNavigate}
        />
      )}

      {activeSection === 'report' && (
        <ReportView
          studentName={settings.studentName}
          bundle={bundle}
          books={bundle.books}
          units={bundle.units}
          vocabulary={bundle.vocabulary}
          grammar={bundle.grammar}
          questions={bundle.questions}
          unitProgress={learningState.unitProgress}
          vocabProgress={learningState.vocabProgress}
          completedGrammarIds={learningState.completedGrammarIds}
          mistakes={learningState.mistakes}
          quizAttempts={learningState.quizAttempts}
          studyLogs={learningState.studyLogs}
          pronunciationScores={learningState.pronunciationScores ?? []}
          knowledgeMastery={learningState.knowledgeMastery ?? {}}
          onRecordKnowledgeSignal={handleRecordKnowledgeSignal}
          onLaunchAdaptiveQuiz={handleLaunchPresetQuiz}
          onNavigateModule={handleNavigate}
          onOpenUnit={handleOpenUnit}
        />
      )}

      {activeSection === 'zhongkao' && (
        <ZhongkaoView
          questions={bundle.questions}
          onNavigateModule={handleNavigate}
          onLaunchPresetQuiz={handleLaunchPresetQuiz}
        />
      )}

      {activeSection === 'ai_tutor' && (
        <AiTutorChatView
          currentBookTitle={
            bundle.books.find((b) => b.id === settings.currentBookId)?.title ?? '七年级上册'
          }
          ttsRate={settings.ttsRate}
        />
      )}

      {activeSection === 'architecture' && <SystemArchitectureHubView />}

      {activeSection === 'settings' && (
        <SettingsView
          settings={settings}
          books={bundle.books}
          learningState={learningState}
          onUpdateSettings={handleUpdateSettings}
          onRestoreBackup={handleRestoreBackup}
          onImportTextbookPayload={handleImportTextbookPayload}
          onResetAllData={handleResetAllData}
        />
      )}
    </AppShell>
  );
}
