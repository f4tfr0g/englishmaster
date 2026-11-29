import React, { useState } from 'react';
import { BookMarked, Brain, ClipboardCheck, FileText, Headphones, PenTool } from 'lucide-react';
import type { NavSectionId, QuizQuestion } from '../types/learning';
import type { QuizLaunchPreset } from './UnifiedQuizView';

interface ZhongkaoViewProps {
  questions: QuizQuestion[];
  onNavigateModule: (section: NavSectionId) => void;
  onLaunchPresetQuiz: (preset: QuizLaunchPreset) => void;
}

export const ZhongkaoView: React.FC<ZhongkaoViewProps> = ({
  questions,
  onNavigateModule,
  onLaunchPresetQuiz,
}) => {
  const [mockCount, setMockCount] = useState(10);
  const [mockMinutes, setMockMinutes] = useState(15);
  const [mockScope, setMockScope] = useState<'all' | 'zhongkao_grammar'>('all');

  const handleStartMock = () => {
    const pool =
      mockScope === 'zhongkao_grammar'
        ? questions.filter((q) => q.module === 'zhongkao' || q.module === 'grammar')
        : questions;
    const pickedIds = pool.slice(0, Math.min(mockCount, pool.length)).map((q) => q.id);

    onLaunchPresetQuiz({
      mode: 'mock',
      title: `可配置中考模拟训练 (${pickedIds.length}题 · ${mockMinutes}分钟)`,
      questionIds: pickedIds,
      timeLimitMin: mockMinutes,
    });
  };

  const tracks = [
    {
      title: '词汇专项突破',
      icon: BookMarked,
      points: ['高频词汇与词形变化', '易混词与固定搭配辨析', '间隔复习巩固记忆'],
      actionLabel: '去单词中心',
      onClick: () => onNavigateModule('vocabulary'),
    },
    {
      title: '语法专题总复习',
      icon: Brain,
      points: ['六大核心时态对比', '被动语态与非谓语动词', '宾语从句、定语从句与状语从句'],
      actionLabel: '去语法中心',
      onClick: () => onNavigateModule('grammar'),
    },
    {
      title: '听力专项训练',
      icon: Headphones,
      points: ['数字、时间与地点抓取', '对话主旨与人物态度判断', '关键词预测训练'],
      actionLabel: '去听力中心',
      onClick: () => onNavigateModule('listening'),
    },
    {
      title: '阅读与语篇专题',
      icon: FileText,
      points: ['细节理解与推理判断', '长难句结构切分分析', '科普与记叙文精读'],
      actionLabel: '去阅读中心',
      onClick: () => onNavigateModule('reading'),
    },
    {
      title: '书面表达专项',
      icon: PenTool,
      points: ['环保/校园/成长高频话题', '连接词与开头结尾模版', '拼写与主谓一致自检'],
      actionLabel: '去写作中心',
      onClick: () => onNavigateModule('writing'),
    },
  ];

  return (
    <div className="space-y-6">
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-2">
        <div className="text-xs text-slate-500">七至九年级综合知识整合 · 系统原创模拟训练</div>
        <h2 className="font-display text-2xl font-bold text-slate-900">中考英语专项复习中心</h2>
        <p className="text-sm text-slate-600 max-w-3xl">
          围绕词汇、语法、听力、阅读与写作五大能力分项复习。各地中考卷面分值与考试时长有所差异，下方模拟考试支持自定义题量与时长（所有示范试题均标注为系统原创，不冒充特定地区真题）。
        </p>
      </section>

      {/* 5 Review Tracks */}
      <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {tracks.map((tr) => {
          const Icon = tr.icon;
          return (
            <div
              key={tr.title}
              className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
            >
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-slate-900 font-display font-semibold text-base">
                  <Icon className="w-4 h-4 text-blue-600" />
                  <span>{tr.title}</span>
                </div>
                <ul className="text-xs text-slate-600 space-y-1 list-disc pl-4">
                  {tr.points.map((pt) => (
                    <li key={pt}>{pt}</li>
                  ))}
                </ul>
              </div>
              <button
                type="button"
                onClick={tr.onClick}
                className="w-full py-2 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors"
              >
                {tr.actionLabel}
              </button>
            </div>
          );
        })}
      </section>

      {/* Configurable Mock Exam */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div>
          <h3 className="font-display text-lg font-semibold text-slate-900">可配置综合模拟考试</h3>
          <p className="text-xs text-slate-500 mt-1">
            根据你的复习进度自由配置抽题范围、题目数量与限时分钟数，交卷后自动判分并同步错题本。
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <label className="block text-xs text-slate-600 space-y-1.5">
            <span>组卷范围</span>
            <select
              value={mockScope}
              onChange={(e) => setMockScope(e.target.value as 'all' | 'zhongkao_grammar')}
              className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white text-slate-900"
            >
              <option value="all">全模块综合组卷 ({questions.length} 题可选)</option>
              <option value="zhongkao_grammar">语法与中考综合专项</option>
            </select>
          </label>

          <label className="block text-xs text-slate-600 space-y-1.5">
            <span>题目数量 (题)</span>
            <input
              type="number"
              min={3}
              max={Math.max(3, questions.length)}
              value={mockCount}
              onChange={(e) => setMockCount(Number(e.target.value) || 5)}
              className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm font-mono tabular-nums bg-white text-slate-900"
            />
          </label>

          <label className="block text-xs text-slate-600 space-y-1.5">
            <span>考试限时 (分钟)</span>
            <input
              type="number"
              min={3}
              max={120}
              value={mockMinutes}
              onChange={(e) => setMockMinutes(Number(e.target.value) || 15)}
              className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm font-mono tabular-nums bg-white text-slate-900"
            />
          </label>
        </div>

        <button
          type="button"
          onClick={handleStartMock}
          className="px-5 py-2.5 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg inline-flex items-center gap-2"
        >
          <ClipboardCheck className="w-4 h-4" />
          <span>生成试卷并开始模拟考试</span>
        </button>
      </section>
    </div>
  );
};
