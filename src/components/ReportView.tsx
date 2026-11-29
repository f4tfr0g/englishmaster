import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  CurriculumUnit,
  MistakeRecord,
  PronunciationScoreRecord,
  QuizAttemptRecord,
  StudySessionLog,
  TextbookVolume,
  UnitProgressState,
  VocabProgressRecord,
  VocabularyWord,
} from '../types/learning';
import { computeBookCompletionStats } from '../utils/curriculumData';
import { summarizeVocabularyStats } from '../utils/spacedRepetition';
import { buildLast7DaysStudyData, computeStreakDays, type DailyStudyPoint } from '../utils/storage';
import { PronunciationTrendD3 } from './PronunciationTrendD3';

interface ReportViewProps {
  studentName?: string;
  books: TextbookVolume[];
  units: CurriculumUnit[];
  vocabulary: VocabularyWord[];
  unitProgress: Record<string, UnitProgressState>;
  vocabProgress: Record<string, VocabProgressRecord>;
  mistakes: MistakeRecord[];
  quizAttempts: QuizAttemptRecord[];
  studyLogs: StudySessionLog[];
  pronunciationScores?: PronunciationScoreRecord[];
}

export const ReportView: React.FC<ReportViewProps> = ({
  studentName = '初中同学',
  books,
  units,
  vocabulary,
  unitProgress,
  vocabProgress,
  mistakes,
  quizAttempts,
  studyLogs,
  pronunciationScores = [],
}) => {
  const accuracyChartRef = useRef<HTMLCanvasElement | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const vocabStats = summarizeVocabularyStats(vocabulary, vocabProgress);
  const totalMinutes = studyLogs.reduce((acc, l) => acc + l.minutes, 0);
  const streakDays = useMemo(() => computeStreakDays(studyLogs), [studyLogs]);
  const last7DaysData = useMemo(() => buildLast7DaysStudyData(studyLogs), [studyLogs]);
  const last7DaysTotalMinutes = useMemo(
    () => last7DaysData.reduce((sum, d) => sum + d.minutes, 0),
    [last7DaysData],
  );
  const last7DaysActiveCount = useMemo(
    () => last7DaysData.filter((d) => d.minutes > 0).length,
    [last7DaysData],
  );
  const avgAccuracy =
    quizAttempts.length > 0
      ? Math.round(
          quizAttempts.reduce(
            (acc, a) => acc + (a.totalCount > 0 ? (a.correctCount / a.totalCount) * 100 : 0),
            0,
          ) / quizAttempts.length,
        )
      : 0;

  const avgPronScore =
    pronunciationScores.length > 0
      ? Math.round(
          pronunciationScores.reduce((acc, s) => acc + s.score, 0) / pronunciationScores.length,
        )
      : 0;

  const hasAnyData =
    studyLogs.length > 0 ||
    quizAttempts.length > 0 ||
    pronunciationScores.length > 0 ||
    Object.keys(vocabProgress).length > 0 ||
    Object.keys(unitProgress).length > 0;

  // Draw Canvas accuracy chart from real quiz attempts
  useEffect(() => {
    const accCanvas = accuracyChartRef.current;
    if (accCanvas) {
      const ctx = accCanvas.getContext('2d');
      if (ctx) {
        const { width, height } = accCanvas;
        ctx.clearRect(0, 0, width, height);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);

        const recent = [...quizAttempts].slice(0, 8).reverse();
        if (recent.length === 0) {
          ctx.fillStyle = '#64748B';
          ctx.font = '13px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('暂无测验记录，完成一次测验后将绘制真实正确率趋势', width / 2, height / 2);
          return;
        }

        const padLeft = 42;
        const padBottom = 30;
        const chartW = width - padLeft - 24;
        const chartH = height - padBottom - 20;

        ctx.strokeStyle = '#E2E8F0';
        ctx.beginPath();
        ctx.moveTo(padLeft, 20);
        ctx.lineTo(padLeft, 20 + chartH);
        ctx.lineTo(padLeft + chartW, 20 + chartH);
        ctx.stroke();

        ctx.strokeStyle = '#059669';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        recent.forEach((att, idx) => {
          const pct = att.totalCount > 0 ? (att.correctCount / att.totalCount) * 100 : 0;
          const x =
            recent.length === 1
              ? padLeft + chartW / 2
              : padLeft + (idx / (recent.length - 1)) * chartW;
          const y = 20 + chartH - (pct / 100) * (chartH - 10);
          if (idx === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();

        recent.forEach((att, idx) => {
          const pct = Math.round(att.totalCount > 0 ? (att.correctCount / att.totalCount) * 100 : 0);
          const x =
            recent.length === 1
              ? padLeft + chartW / 2
              : padLeft + (idx / (recent.length - 1)) * chartW;
          const y = 20 + chartH - (pct / 100) * (chartH - 10);
          ctx.fillStyle = '#059669';
          ctx.beginPath();
          ctx.arc(x, y, 4.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#0F172A';
          ctx.font = '11px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(`${pct}%`, x, y - 9);
          ctx.fillStyle = '#64748B';
          ctx.fillText(`#${idx + 1}`, x, height - 10);
        });
      }
    }
  }, [quizAttempts]);

  /**
   * Renders a clean, high-resolution summary card PNG via offscreen HTML5 Canvas
   * so parents/students can save or share the progress report without external dependencies.
   */
  const handleExportPng = () => {
    const canvas = document.createElement('canvas');
    const W = 1200;
    const H = 900;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Background
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(0, 0, W, H);

    // Header Banner
    const grad = ctx.createLinearGradient(0, 0, W, 140);
    grad.addColorStop(0, '#1D4ED8');
    grad.addColorStop(1, '#4338CA');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, 140);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 34px "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText('初中英语智能学习系统 · 个人学习进度报告', 48, 68);
    ctx.fillStyle = '#DBEAFE';
    ctx.font = '18px "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
    const dateStr = new Date().toLocaleDateString('zh-CN');
    ctx.fillText(`学习者：${studentName}   |   导出日期：${dateStr}   |   当前连续打卡：${streakDays} 天`, 48, 108);

    // 4 KPI cards
    const kpis = [
      { label: '累计学习时长', val: `${Math.round(totalMinutes)} 分钟`, color: '#1D4ED8' },
      { label: '已掌握词汇', val: `${vocabStats.masteredCount} / ${vocabStats.totalWords}`, color: '#059669' },
      { label: '测验平均正确率', val: quizAttempts.length > 0 ? `${avgAccuracy}%` : '暂无', color: '#4F46E5' },
      { label: '口语发音平均分', val: pronunciationScores.length > 0 ? `${avgPronScore} 分` : '暂无', color: '#D97706' },
    ];
    kpis.forEach((k, idx) => {
      const x = 48 + idx * 282;
      const y = 172;
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(x, y, 260, 118, 14);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#64748B';
      ctx.font = '16px "Segoe UI", "PingFang SC", sans-serif';
      ctx.fillText(k.label, x + 22, y + 40);
      ctx.fillStyle = k.color;
      ctx.font = 'bold 30px "Segoe UI", sans-serif';
      ctx.fillText(k.val, x + 22, y + 88);
    });

    // 7-day study bar chart block
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#E2E8F0';
    ctx.beginPath();
    ctx.roundRect(48, 318, 540, 260, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 20px "Segoe UI", "PingFang SC", sans-serif';
    ctx.fillText(`近 7 日学习时长（共 ${last7DaysTotalMinutes} 分钟）`, 72, 358);

    const maxMin = Math.max(15, ...last7DaysData.map((d) => d.minutes));
    last7DaysData.forEach((day, idx) => {
      const bx = 84 + idx * 68;
      const barMaxH = 140;
      const bh = Math.max(6, (day.minutes / maxMin) * barMaxH);
      const by = 528 - bh;
      ctx.fillStyle = day.minutes > 0 ? '#2563EB' : '#CBD5E1';
      ctx.fillRect(bx, by, 34, bh);

      ctx.fillStyle = '#334155';
      ctx.font = '13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${day.minutes}m`, bx + 17, by - 8);
      ctx.fillStyle = '#64748B';
      ctx.fillText(day.label, bx + 17, 552);
    });
    ctx.textAlign = 'left';

    // 6-book progress block
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#E2E8F0';
    ctx.beginPath();
    ctx.roundRect(612, 318, 540, 260, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 20px "Segoe UI", "PingFang SC", sans-serif';
    ctx.fillText('六册教材单元进度', 636, 358);

    books.slice(0, 6).forEach((book, idx) => {
      const st = computeBookCompletionStats(book.id, units, unitProgress);
      const rowY = 394 + idx * 30;
      ctx.fillStyle = '#334155';
      ctx.font = '14px "Segoe UI", "PingFang SC", sans-serif';
      ctx.fillText(book.shortTitle, 636, rowY);

      ctx.fillStyle = '#E2E8F0';
      ctx.fillRect(740, rowY - 12, 300, 12);
      ctx.fillStyle = '#2563EB';
      ctx.fillRect(740, rowY - 12, (st.percent / 100) * 300, 12);

      ctx.fillStyle = '#475569';
      ctx.font = '13px sans-serif';
      ctx.fillText(`${st.completed}/${st.total} (${st.percent}%)`, 1052, rowY);
    });

    // Pronunciation & Mistake Summary Footer Card
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#E2E8F0';
    ctx.beginPath();
    ctx.roundRect(48, 606, 1104, 240, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 20px "Segoe UI", "PingFang SC", sans-serif';
    ctx.fillText('口语发音评测与错题掌握概况', 72, 646);

    ctx.fillStyle = '#475569';
    ctx.font = '16px "Segoe UI", "PingFang SC", sans-serif';
    const activeMistakesCount = mistakes.filter((m) => !m.mastered).length;
    ctx.fillText(
      `• 累计错题：${mistakes.length} 题（待订正 ${activeMistakesCount} 题，已掌握 ${mistakes.length - activeMistakesCount} 题）`,
      72,
      692,
    );
    ctx.fillText(
      `• 单词复习状态：已掌握 ${vocabStats.masteredCount} 词 · 学习中 ${vocabStats.learningCount} 词 · 到期复习 ${vocabStats.dueReviewCount} 词`,
      72,
      728,
    );
    ctx.fillText(
      `• 口语/音标语音评测记录：共 ${pronunciationScores.length} 次${
        pronunciationScores.length > 0 ? `，平均准确度 ${avgPronScore} 分` : ''
      }`,
      72,
      764,
    );
    ctx.fillStyle = '#94A3B8';
    ctx.font = '14px "Segoe UI", "PingFang SC", sans-serif';
    ctx.fillText('家长可留存此学习报告图或点击系统内「导出 / 打印 PDF」获取完整版图表报告。', 72, 816);

    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `英语学习进度报告-${new Date().toISOString().slice(0, 10)}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setExportNotice('已生成并下载高清学习报告图片 (PNG)！');
    window.setTimeout(() => setExportNotice(null), 4000);
  };

  const handlePrintPdf = () => {
    setExportNotice('已调起打印窗口，在“目标打印机”中选择“另存为 PDF”即可保存完整 PDF 报告。');
    window.print();
  };

  return (
    <div id="learning-report-printable" className="space-y-6">
      {/* Report Export Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900">
            {studentName} · 个人英语学习进度报告
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            支持一键导出高清 PNG 报告图片或打印另存为 PDF，方便家长查阅与阶段留存
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <button
            type="button"
            data-testid="export-report-png-btn"
            onClick={handleExportPng}
            className="px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium flex items-center gap-1.5"
          >
            <Download className="w-4 h-4" />
            <span>导出图片 (PNG)</span>
          </button>
          <button
            type="button"
            data-testid="export-report-pdf-btn"
            onClick={handlePrintPdf}
            className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium flex items-center gap-1.5"
          >
            <Printer className="w-4 h-4" />
            <span>导出 / 打印 PDF</span>
          </button>
        </div>
      </div>

      {exportNotice && (
        <div
          data-testid="report-export-notice"
          className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2.5 print:hidden"
        >
          {exportNotice}
        </div>
      )}

      {!hasAnyData && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 text-sm text-slate-600">
          当前学习统计为空状态：系统严格展示你的真实学习数据，不预设虚假成绩。完成单词记忆、教材单元任务、口语评测或随堂测验后，此处将自动生成趋势图表。
        </div>
      )}

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">累计学习时长</div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {Math.round(totalMinutes)} 分钟
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">已掌握词汇</div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {vocabStats.masteredCount} / {vocabStats.totalWords}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">测验平均正确率</div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {quizAttempts.length > 0 ? `${avgAccuracy}%` : '—'}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">累计错题数</div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {mistakes.length} 题
          </div>
        </div>
      </div>

      {/* D3 Pronunciation Accuracy Trend Analysis */}
      <PronunciationTrendD3 scores={pronunciationScores} />

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-base font-semibold text-slate-900">
              近 7 日每日学习时长趋势
            </h3>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              近 7 日共 {last7DaysTotalMinutes} 分钟 · 活跃 {last7DaysActiveCount}/7 天
            </span>
          </div>
          <div
            data-testid="study-minutes-chart"
            className="w-full h-56 min-w-0 border border-slate-100 rounded-lg p-2 bg-white"
          >
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={last7DaysData}
                margin={{ top: 14, right: 16, left: -8, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#475569', fontSize: 12 }}
                  axisLine={{ stroke: '#CBD5E1' }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: '#64748B', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(value: number) => `${value}m`}
                  domain={[0, (dataMax: number) => Math.max(10, Math.ceil((dataMax + 5) / 5) * 5)]}
                />
                <Tooltip
                  cursor={{ stroke: '#CBD5E1', strokeDasharray: '4 4' }}
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const point = payload[0].payload as DailyStudyPoint;
                    return (
                      <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-sm text-xs">
                        <div className="font-medium text-slate-900">
                          {point.dateKey} ({point.shortLabel})
                        </div>
                        <div className="mt-1 font-mono tabular-nums text-blue-600 font-semibold">
                          学习时长：{point.minutes} 分钟
                        </div>
                        <div className="text-slate-500 tabular-nums">
                          学习记录：{point.sessions} 次
                        </div>
                      </div>
                    );
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="minutes"
                  name="学习时长 (分钟)"
                  stroke="#2563EB"
                  strokeWidth={2.5}
                  dot={{ r: 4, fill: '#2563EB', stroke: '#FFFFFF', strokeWidth: 2 }}
                  activeDot={{ r: 6, fill: '#1D4ED8', stroke: '#FFFFFF', strokeWidth: 2 }}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h3 className="font-display text-base font-semibold text-slate-900">
            练习测验正确率变化曲线
          </h3>
          <canvas
            ref={accuracyChartRef}
            width={520}
            height={220}
            data-testid="accuracy-trend-chart"
            className="w-full h-56 block border border-slate-100 rounded-lg"
          />
        </div>
      </div>

      {/* 6-Book Completion Progress */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <h3 className="font-display text-base font-semibold text-slate-900">六册教材学习进度明细</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {books.map((book) => {
            const st = computeBookCompletionStats(book.id, units, unitProgress);
            return (
              <div key={book.id} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-800">{book.title}</span>
                  <span className="font-mono tabular-nums text-slate-500">
                    已完成 {st.completed}/{st.total} ({st.percent}%)
                  </span>
                </div>
                <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div className="h-full bg-blue-600 rounded-full" style={{ width: `${st.percent}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
