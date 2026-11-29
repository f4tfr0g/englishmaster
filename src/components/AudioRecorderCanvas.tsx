import React, { useEffect, useRef, useState } from 'react';
import { Activity, AlertTriangle, CheckCircle2, Mic, Play, RotateCcw, Square, Trash2, Volume2 } from 'lucide-react';
import { speakEnglishText } from '../utils/audioSpeech';
import {
  compareWaveformsAndProsody,
  generateReferenceProsody,
  type WaveformComparisonResult,
} from '../utils/speechAnalysis';

interface AudioRecorderCanvasProps {
  sentenceEn: string;
  sentenceZh: string;
  ttsRate: number;
  onPracticeDone?: () => void;
}

export const AudioRecorderCanvas: React.FC<AudioRecorderCanvasProps> = ({
  sentenceEn,
  sentenceZh,
  ttsRate,
  onPracticeDone,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const rmsSamplesRef = useRef<number[]>([]);

  const [isRecording, setIsRecording] = useState(false);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [durationSec, setDurationSec] = useState(0);
  const [comparison, setComparison] = useState<WaveformComparisonResult | null>(null);

  const drawReferenceGuide = (targetText: string) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { width, height } = canvas;
    const ref = generateReferenceProsody(targetText, 64);

    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(0, 0, width, height);

    // Subtle horizontal gridlines
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, height / 2);
    ctx.lineTo(width, height / 2);
    ctx.stroke();

    // Reference amplitude envelope (mirrored soft blue wave)
    const stepX = width / (ref.envelope.length - 1);
    ctx.fillStyle = 'rgba(59, 130, 246, 0.14)';
    ctx.beginPath();
    ctx.moveTo(0, height / 2);
    ref.envelope.forEach((amp, i) => {
      const x = i * stepX;
      const y = height / 2 - amp * (height * 0.36);
      ctx.lineTo(x, y);
    });
    for (let i = ref.envelope.length - 1; i >= 0; i--) {
      const x = i * stepX;
      const y = height / 2 + ref.envelope[i] * (height * 0.36);
      ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();

    // Reference pitch contour line (blue dashed)
    ctx.strokeStyle = '#2563EB';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ref.pitch.forEach((p, i) => {
      const x = i * stepX;
      const y = height - 16 - p * (height - 32);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.setLineDash([]);

    // Stress peak markers on reference
    ctx.font = '600 10px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ref.stressedWordIndices.forEach((sw) => {
      const x = sw.bin * stepX;
      const y = height / 2 - ref.envelope[sw.bin] * (height * 0.36) - 6;
      ctx.fillStyle = '#1D4ED8';
      ctx.beginPath();
      ctx.arc(x, y + 6, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillText(sw.word, Math.min(width - 28, Math.max(28, x)), Math.max(12, y - 2));
    });
  };

  const drawOverlayComparison = (result: WaveformComparisonResult) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { width, height } = canvas;
    const bins = result.referenceEnvelope.length;
    const stepX = width / (bins - 1);

    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(0, 0, width, height);

    // Center baseline
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, height / 2);
    ctx.lineTo(width, height / 2);
    ctx.stroke();

    // 1. Standard Reference Envelope (Soft Blue)
    ctx.fillStyle = 'rgba(37, 99, 235, 0.16)';
    ctx.beginPath();
    ctx.moveTo(0, height / 2);
    result.referenceEnvelope.forEach((amp, i) => {
      ctx.lineTo(i * stepX, height / 2 - amp * (height * 0.36));
    });
    for (let i = bins - 1; i >= 0; i--) {
      ctx.lineTo(i * stepX, height / 2 + result.referenceEnvelope[i] * (height * 0.36));
    }
    ctx.closePath();
    ctx.fill();

    // 2. User Recorded Envelope (Soft Orange Overlay)
    ctx.fillStyle = 'rgba(249, 115, 22, 0.20)';
    ctx.beginPath();
    ctx.moveTo(0, height / 2);
    result.userEnvelope.forEach((amp, i) => {
      ctx.lineTo(i * stepX, height / 2 - amp * (height * 0.36));
    });
    for (let i = bins - 1; i >= 0; i--) {
      ctx.lineTo(i * stepX, height / 2 + result.userEnvelope[i] * (height * 0.36));
    }
    ctx.closePath();
    ctx.fill();

    // 3. Standard Pitch Contour (Blue Dashed)
    ctx.strokeStyle = '#2563EB';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 3]);
    ctx.beginPath();
    result.referencePitch.forEach((p, i) => {
      const x = i * stepX;
      const y = height - 18 - p * (height - 36);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.setLineDash([]);

    // 4. User Pitch Contour (Orange Solid)
    ctx.strokeStyle = '#EA580C';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    result.userPitch.forEach((p, i) => {
      const x = i * stepX;
      const y = height - 18 - p * (height - 36);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // 5. Stress (top) & Intonation (bottom-right) Deviation Pins — separated vertically so labels never overlap
    ctx.font = '600 10px "Segoe UI", sans-serif';
    result.markers.forEach((marker) => {
      const x = Math.min(width - 42, Math.max(42, (marker.positionPct / 100) * width));
      const color = marker.hasDeviation ? '#DC2626' : '#059669';

      if (marker.kind === 'intonation') {
        // Draw intonation arrow indicator cleanly at the bottom-right
        ctx.strokeStyle = marker.hasDeviation ? 'rgba(220,38,38,0.5)' : 'rgba(5,150,105,0.45)';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.moveTo(x, height / 2);
        ctx.lineTo(x, height - 18);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, height - 20, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.textAlign = 'right';
        ctx.fillText(marker.word, width - 8, height - 6);
        ctx.textAlign = 'center';
      } else {
        // Draw stress pins along the top
        ctx.strokeStyle = marker.hasDeviation ? 'rgba(220,38,38,0.45)' : 'rgba(5,150,105,0.35)';
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.moveTo(x, 20);
        ctx.lineTo(x, height - 20);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, 18, 3.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.textAlign = 'center';
        ctx.fillText(marker.word, x, 11);
      }
    });
  };

  useEffect(() => {
    setComparison(null);
    drawReferenceGuide(sentenceEn);
  }, [sentenceEn]);

  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        audioCtxRef.current.close().catch(() => {});
      }
      if (recordedUrl) URL.revokeObjectURL(recordedUrl);
    };
  }, []);

  useEffect(() => {
    if (!isRecording) return;
    const timer = window.setInterval(() => {
      setDurationSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isRecording]);

  const runDemoOverlayPreview = () => {
    // Generates an illustrative sample user waveform against the current sentence's reference
    // so students without a microphone can inspect how stress & intonation deviations are highlighted.
    const ref = generateReferenceProsody(sentenceEn, 64);
    const sampleUser = ref.envelope.map((val, idx) => {
      const wobble = Math.sin(idx * 0.45) * 0.14;
      const damp = idx > 48 ? 0.72 : 0.92;
      return Math.max(0.08, Math.min(0.95, val * damp + wobble));
    });
    const res = compareWaveformsAndProsody(sentenceEn, sampleUser);
    setComparison(res);
    drawOverlayComparison(res);
  };

  const startRecording = async () => {
    setStatusError(null);
    setComparison(null);
    rmsSamplesRef.current = [];

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setStatusError(
        '当前浏览器或运行环境不支持麦克风录音（需 HTTPS 或 localhost 安全上下文）。你可以点击“载入波形叠加示范”查看标准与重音/语调叠加对比效果。',
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      chunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        if (recordedUrl) URL.revokeObjectURL(recordedUrl);
        const url = URL.createObjectURL(blob);
        setRecordedUrl(url);
        stream.getTracks().forEach((t) => t.stop());
        if (rafRef.current) cancelAnimationFrame(rafRef.current);

        // Run waveform overlay & prosody comparison
        const res = compareWaveformsAndProsody(sentenceEn, rmsSamplesRef.current);
        setComparison(res);
        drawOverlayComparison(res);

        if (onPracticeDone) onPracticeDone();
      };

      // Setup Web Audio API waveform visualization + RMS energy sampling
      const AudioContextCtor =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioContextCtor) {
        const audioCtx = new AudioContextCtor();
        audioCtxRef.current = audioCtx;
        const source = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        const bufferLen = analyser.frequencyBinCount;
        const dataArray = new Uint8Array(bufferLen);

        const renderFrame = () => {
          const canvas = canvasRef.current;
          if (!canvas) return;
          const ctx = canvas.getContext('2d');
          if (!ctx) return;

          analyser.getByteTimeDomainData(dataArray);
          let sumSq = 0;
          for (let i = 0; i < bufferLen; i++) {
            const norm = (dataArray[i] - 128) / 128;
            sumSq += norm * norm;
          }
          const rms = Math.sqrt(sumSq / bufferLen);
          rmsSamplesRef.current.push(rms);

          const { width, height } = canvas;
          ctx.fillStyle = '#F8FAFC';
          ctx.fillRect(0, 0, width, height);
          ctx.lineWidth = 2;
          ctx.strokeStyle = '#EA580C';
          ctx.beginPath();

          const sliceWidth = width / bufferLen;
          let x = 0;
          for (let i = 0; i < bufferLen; i++) {
            const v = dataArray[i] / 128.0;
            const y = (v * height) / 2;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
            x += sliceWidth;
          }
          ctx.lineTo(width, height / 2);
          ctx.stroke();
          rafRef.current = requestAnimationFrame(renderFrame);
        };
        rafRef.current = requestAnimationFrame(renderFrame);
      }

      setDurationSec(0);
      recorder.start();
      setIsRecording(true);
    } catch {
      setStatusError(
        '未能获取麦克风权限或设备未连接麦克风。你可在地址栏允许权限，或点击“波形叠加对比演示”查看重音与语调对比视图。',
      );
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  };

  const deleteRecording = () => {
    if (recordedUrl) URL.revokeObjectURL(recordedUrl);
    setRecordedUrl(null);
    setDurationSec(0);
    setComparison(null);
    drawReferenceGuide(sentenceEn);
  };

  return (
    <div className="border border-slate-200 rounded-xl bg-white p-5 space-y-4">
      <div className="space-y-1">
        <div className="text-xs text-slate-500">
          波形叠加与重音/语调对比 · 录音结束后自动叠加标准参考波形，标注重音位置与句尾语调偏差
        </div>
        <div className="text-lg font-semibold text-slate-900">{sentenceEn}</div>
        <div className="text-sm text-slate-600">{sentenceZh}</div>
      </div>

      {/* Reference Audio Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => speakEnglishText(sentenceEn, ttsRate)}
            className="px-3.5 py-2 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg flex items-center gap-1.5"
          >
            <Volume2 className="w-4 h-4" />
            <span>常速示范播放</span>
          </button>
          <button
            type="button"
            onClick={() => speakEnglishText(sentenceEn, 0.7)}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg flex items-center gap-1.5"
          >
            <Volume2 className="w-4 h-4" />
            <span>慢速跟读 (0.7x)</span>
          </button>
        </div>

        {/* Waveform Legend */}
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1">
            <span className="w-3 h-0.5 bg-blue-600 inline-block" /> 标准波形/语调
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-3 h-0.5 bg-orange-600 inline-block" /> 我的录音波形
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-red-600 inline-block" /> 偏差标记
          </span>
        </div>
      </div>

      {/* Dual Overlay Canvas Waveform */}
      <div className="border border-slate-200 rounded-lg overflow-hidden bg-slate-50">
        <canvas
          ref={canvasRef}
          width={680}
          height={132}
          data-testid="recording-waveform-canvas"
          className="w-full h-32 block"
        />
      </div>

      {statusError && (
        <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">
          {statusError}
        </div>
      )}

      {/* Prosody Comparison Result Panel */}
      {comparison && (
        <div
          data-testid="waveform-prosody-panel"
          className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
              <Activity className="w-4 h-4 text-blue-600" />
              <span>波形叠加与重音/语调诊断</span>
            </div>
            <div className="flex items-center gap-3 text-xs">
              <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-800 font-semibold">
                节奏吻合度 {comparison.rhythmMatchPct}%
              </span>
              <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-semibold">
                重音准确度 {comparison.stressAccuracyPct}%
              </span>
            </div>
          </div>

          <p className="text-xs text-slate-700 leading-relaxed">{comparison.intonationNoteZh}</p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {comparison.markers.map((marker, idx) => (
              <div
                key={`${marker.word}-${idx}`}
                className={`p-2.5 rounded-lg border text-xs flex items-start gap-2 ${
                  marker.hasDeviation
                    ? 'bg-red-50/70 border-red-200 text-red-900'
                    : 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                }`}
              >
                {marker.hasDeviation ? (
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                )}
                <div>
                  <div className="font-semibold">{marker.label}</div>
                  <div className="text-[11px] opacity-90 mt-0.5">{marker.tipZh}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Recording Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {!isRecording ? (
            <button
              type="button"
              onClick={startRecording}
              className="px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg flex items-center gap-1.5"
            >
              <Mic className="w-4 h-4" />
              <span>{recordedUrl ? '重新录音对比' : '开始录音并叠加对比'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={stopRecording}
              className="px-4 py-2 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg flex items-center gap-1.5"
            >
              <Square className="w-3.5 h-3.5" />
              <span>停止录音并分析 ({durationSec}s)</span>
            </button>
          )}

          {!isRecording && !comparison && (
            <button
              type="button"
              data-testid="waveform-demo-compare-btn"
              onClick={runDemoOverlayPreview}
              className="px-3.5 py-2 text-xs font-medium text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg flex items-center gap-1.5"
            >
              <Activity className="w-3.5 h-3.5" />
              <span>波形叠加对比演示</span>
            </button>
          )}

          {recordedUrl && (
            <>
              <button
                type="button"
                onClick={() => {
                  const audio = new Audio(recordedUrl);
                  audio.play().catch(() => {});
                }}
                className="px-3.5 py-2 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded-lg flex items-center gap-1.5"
              >
                <Play className="w-3.5 h-3.5" />
                <span>回放我的录音</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  speakEnglishText(sentenceEn, ttsRate);
                  window.setTimeout(() => {
                    const audio = new Audio(recordedUrl);
                    audio.play().catch(() => {});
                  }, 1800);
                }}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>标准音与自录对比</span>
              </button>
              <button
                type="button"
                onClick={deleteRecording}
                aria-label="删除录音"
                className="p-2 text-slate-500 hover:text-red-600 rounded-lg"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </>
          )}
        </div>

        <span className="text-[11px] text-slate-500">
          支持录音波形与重音/语调轮廓可视化叠加分析
        </span>
      </div>
    </div>
  );
};
