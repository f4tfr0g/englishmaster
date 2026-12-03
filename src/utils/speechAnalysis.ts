import type { PhonemeItem, VocabularyWord } from '../types/learning';

export interface ProsodyMarker {
  positionPct: number; // 0..100 across waveform X-axis
  word: string;
  kind: 'stress' | 'intonation';
  label: string;
  tipZh: string;
  hasDeviation: boolean;
}

export interface WaveformComparisonResult {
  referenceEnvelope: number[]; // 0..1, 64 bins
  userEnvelope: number[]; // 0..1, 64 bins
  referencePitch: number[]; // 0..1 normalized pitch curve, 64 bins
  userPitch: number[]; // 0..1 normalized pitch curve, 64 bins
  rhythmMatchPct: number;
  stressAccuracyPct: number;
  intonationNoteZh: string;
  markers: ProsodyMarker[];
}

const FUNCTION_WORDS = new Set([
  'a', 'an', 'the', 'is', 'am', 'are', 'was', 'were', 'be', 'to', 'of', 'in', 'on', 'at', 'for',
  'with', 'by', 'from', 'and', 'or', 'but', 'my', 'your', 'his', 'her', 'its', 'our', 'their',
  'i', 'you', 'he', 'she', 'it', 'we', 'they', 'do', 'does', 'did', 'can', 'will', 'would',
]);

/**
 * Generates a deterministic reference amplitude envelope and pitch contour
 * for an English sentence based on content-word stress peaks and question/statement intonation.
 */
export function generateReferenceProsody(sentenceEn: string, bins = 64): {
  envelope: number[];
  pitch: number[];
  stressedWordIndices: { bin: number; word: string }[];
  isRisingQuestion: boolean;
} {
  const cleanWords = sentenceEn
    .replace(/[^\w'\s?-]/g, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const wordCount = Math.max(1, cleanWords.length);
  const trimmed = sentenceEn.trim();
  const isQuestion = trimmed.endsWith('?');
  const isWhQuestion = /^(what|where|when|who|why|how|which)\b/i.test(trimmed);
  const isRisingQuestion = isQuestion && !isWhQuestion;

  const envelope = new Array<number>(bins).fill(0.12);
  const pitch = new Array<number>(bins).fill(0.45);
  const stressedWordIndices: { bin: number; word: string }[] = [];

  cleanWords.forEach((rawWord, idx) => {
    const clean = rawWord.replace(/[?]/g, '').toLowerCase();
    const isContent = !FUNCTION_WORDS.has(clean) && clean.length >= 3;
    const centerBin = Math.min(
      bins - 3,
      Math.max(2, Math.round(((idx + 0.5) / wordCount) * (bins - 4)) + 2),
    );
    const peakAmp = isContent ? 0.78 + ((clean.length % 3) * 0.06) : 0.36;
    const peakPitch = isContent ? 0.68 : 0.44;
    const spread = Math.max(2, Math.round(bins / (wordCount * 2.2)));

    if (isContent && stressedWordIndices.length < 4) {
      stressedWordIndices.push({ bin: centerBin, word: rawWord.replace(/[?]/g, '') });
    }

    for (let b = Math.max(0, centerBin - spread * 2); b <= Math.min(bins - 1, centerBin + spread * 2); b++) {
      const dist = Math.abs(b - centerBin) / Math.max(1, spread);
      const gauss = Math.exp(-(dist * dist) * 0.85);
      envelope[b] = Math.min(0.96, Math.max(envelope[b], 0.14 + peakAmp * gauss));
      pitch[b] = Math.min(0.92, Math.max(pitch[b], 0.35 + (peakPitch - 0.35) * gauss));
    }
  });

  // Apply sentence-final intonation contour (last 20% of bins)
  const tailStart = Math.floor(bins * 0.78);
  for (let b = tailStart; b < bins; b++) {
    const t = (b - tailStart) / Math.max(1, bins - 1 - tailStart);
    if (isRisingQuestion) {
      pitch[b] = Math.min(0.94, 0.48 + t * 0.4);
    } else {
      pitch[b] = Math.max(0.2, pitch[b] * (1 - t * 0.45));
    }
  }

  return { envelope, pitch, stressedWordIndices, isRisingQuestion };
}

/**
 * Resamples raw recorded RMS amplitude samples into 64 normalized bins and overlays
 * them against the standard reference prosody, flagging stress and intonation deviations.
 */
export function compareWaveformsAndProsody(
  sentenceEn: string,
  rawUserSamples: number[],
): WaveformComparisonResult {
  const bins = 64;
  const ref = generateReferenceProsody(sentenceEn, bins);

  // Resample user amplitude samples into 64 bins
  const userEnvelope = new Array<number>(bins).fill(0.1);
  if (rawUserSamples.length > 0) {
    const maxSample = Math.max(0.05, ...rawUserSamples);
    for (let i = 0; i < bins; i++) {
      const start = Math.floor((i / bins) * rawUserSamples.length);
      const end = Math.max(start + 1, Math.floor(((i + 1) / bins) * rawUserSamples.length));
      let sum = 0;
      for (let j = start; j < Math.min(rawUserSamples.length, end); j++) {
        sum += rawUserSamples[j];
      }
      const avg = sum / Math.max(1, Math.min(rawUserSamples.length, end) - start);
      userEnvelope[i] = Math.min(0.96, Math.max(0.08, (avg / maxSample) * 0.9));
    }
  }

  // Approximate user pitch contour smoothly from local energy slope & peak height
  const userPitch = userEnvelope.map((val, i) => {
    const prev = userEnvelope[Math.max(0, i - 1)];
    const next = userEnvelope[Math.min(bins - 1, i + 1)];
    const smooth = (prev + val * 2 + next) / 4;
    return Math.min(0.94, Math.max(0.18, 0.24 + smooth * 0.68));
  });

  // Compute rhythm correlation
  let diffSum = 0;
  for (let i = 0; i < bins; i++) {
    diffSum += Math.abs(ref.envelope[i] - userEnvelope[i]);
  }
  const rhythmMatchPct = Math.max(42, Math.min(99, Math.round((1 - diffSum / bins) * 100)));

  // Check each stressed word for stress deviation
  const markers: ProsodyMarker[] = [];
  let stressHits = 0;
  for (const sw of ref.stressedWordIndices) {
    const windowStart = Math.max(0, sw.bin - 3);
    const windowEnd = Math.min(bins - 1, sw.bin + 3);
    let userLocalMax = 0;
    for (let b = windowStart; b <= windowEnd; b++) {
      if (userEnvelope[b] > userLocalMax) userLocalMax = userEnvelope[b];
    }
    const refPeak = ref.envelope[sw.bin];
    const deviation = Math.abs(refPeak - userLocalMax) > 0.24;
    if (!deviation) stressHits += 1;

    markers.push({
      positionPct: Math.round((sw.bin / (bins - 1)) * 100),
      word: sw.word,
      kind: 'stress',
      label: deviation ? `重音偏弱: ${sw.word}` : `重音准确: ${sw.word}`,
      tipZh: deviation
        ? `关键词 "${sw.word}" 音量/重读峰值低于标准参考，建议适当提高音高并拉长重读音节。`
        : `关键词 "${sw.word}" 的重音位置与标准示范节奏吻合良好。`,
      hasDeviation: deviation,
    });
  }

  // Check sentence-final intonation deviation
  const tailUserSlope = userPitch[bins - 2] - userPitch[bins - 10];
  const expectedRising = ref.isRisingQuestion;
  const intonationDeviated = expectedRising ? tailUserSlope < 0.04 : tailUserSlope > 0.08;

  markers.push({
    positionPct: 92,
    word: expectedRising ? '句尾升调 ↗' : '句尾降调 ↘',
    kind: 'intonation',
    label: intonationDeviated
      ? expectedRising
        ? '语调偏差：句尾应上扬 ↗'
        : '语调偏差：句尾应自然下降 ↘'
      : expectedRising
        ? '句尾升调吻合 ↗'
        : '句尾降调吻合 ↘',
    tipZh: intonationDeviated
      ? expectedRising
        ? '一般疑问句句尾建议使用升调（↗），请听一遍标准示范再尝试。'
        : '陈述句或特殊疑问句句尾宜采用自然降调（↘），避免句尾上扬显得犹豫。'
      : '句尾语调走势与标准朗读基本一致！',
    hasDeviation: intonationDeviated,
  });

  const stressAccuracyPct =
    ref.stressedWordIndices.length > 0
      ? Math.round((stressHits / ref.stressedWordIndices.length) * 100)
      : rhythmMatchPct;

  const intonationNoteZh = intonationDeviated
    ? expectedRising
      ? '检测到句尾升调不够明显，建议在最后一个实词处抬高音调。'
      : '检测到句尾能量偏高，建议在句末自然收尾降调。'
    : '整体重音节奏与句尾语调表现自然，继续保持！';

  return {
    referenceEnvelope: ref.envelope,
    userEnvelope,
    referencePitch: ref.pitch,
    userPitch,
    rhythmMatchPct,
    stressAccuracyPct,
    intonationNoteZh,
    markers,
  };
}

export interface WordMatchDetail {
  word: string;
  status: 'matched' | 'close' | 'missed';
}

export interface SpeechScoreResult {
  score: number;
  matchedCount: number;
  totalCount: number;
  wordMatches: WordMatchDetail[];
  feedbackZh: string;
  tips: string[];
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

function tokenizeNormalized(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z0-9'\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Evaluates Web Speech API recognized transcript against target text (or phoneme sample word)
 * and produces a 0-100 pronunciation score, word diff, and actionable Chinese correction tips.
 */
export function evaluatePronunciationTranscript(
  targetText: string,
  spokenText: string,
  phoneme?: PhonemeItem,
): SpeechScoreResult {
  const targetTokens = tokenizeNormalized(targetText);
  const spokenTokens = tokenizeNormalized(spokenText);

  if (targetTokens.length === 0) {
    return {
      score: 0,
      matchedCount: 0,
      totalCount: 0,
      wordMatches: [],
      feedbackZh: '未检测到目标朗读文本。',
      tips: [],
    };
  }

  if (spokenTokens.length === 0) {
    return {
      score: 0,
      matchedCount: 0,
      totalCount: targetTokens.length,
      wordMatches: targetTokens.map((word) => ({ word, status: 'missed' })),
      feedbackZh: '未识别到有效语音内容，请靠近麦克风清晰朗读后重试。',
      tips: ['请保持语速平稳，吐字饱满清晰。'],
    };
  }

  const remainingSpoken = [...spokenTokens];
  let exactOrCloseScore = 0;
  let matchedCount = 0;
  const wordMatches: WordMatchDetail[] = [];

  for (const tWord of targetTokens) {
    const exactIdx = remainingSpoken.indexOf(tWord);
    if (exactIdx !== -1) {
      remainingSpoken.splice(exactIdx, 1);
      matchedCount += 1;
      exactOrCloseScore += 1;
      wordMatches.push({ word: tWord, status: 'matched' });
      continue;
    }

    // Look for close phonetic/spelling match
    let bestIdx = -1;
    let bestSim = 0;
    for (let i = 0; i < remainingSpoken.length; i++) {
      const sWord = remainingSpoken[i];
      const maxLen = Math.max(tWord.length, sWord.length);
      const sim = maxLen > 0 ? 1 - levenshtein(tWord, sWord) / maxLen : 0;
      if (sim > bestSim) {
        bestSim = sim;
        bestIdx = i;
      }
    }

    if (bestIdx !== -1 && bestSim >= 0.62) {
      remainingSpoken.splice(bestIdx, 1);
      exactOrCloseScore += bestSim * 0.8;
      wordMatches.push({ word: tWord, status: 'close' });
    } else {
      wordMatches.push({ word: tWord, status: 'missed' });
    }
  }

  // Length penalty if user spoke many extra unrelated words
  const extraWords = Math.max(0, spokenTokens.length - targetTokens.length);
  const penalty = Math.min(12, extraWords * 3);
  const rawScore = Math.round((exactOrCloseScore / targetTokens.length) * 100) - penalty;
  const score = Math.max(0, Math.min(100, rawScore));

  const missedWords = wordMatches.filter((m) => m.status === 'missed').map((m) => m.word);
  const closeWords = wordMatches.filter((m) => m.status === 'close').map((m) => m.word);

  const tips: string[] = [];
  if (missedWords.length > 0) {
    tips.push(`重点纠错词：${missedWords.slice(0, 4).join(', ')} — 建议先点击示范音频慢速跟读 2 遍。`);
  }
  if (closeWords.length > 0) {
    tips.push(`近似偏差词：${closeWords.slice(0, 4).join(', ')} — 注意元音饱满度与词尾辅音清晰收音。`);
  }
  if (phoneme) {
    tips.push(`音标 ${phoneme.symbol} 要领：${phoneme.methodZh}`);
    if (score < 90 && phoneme.commonMistakeZh) {
      tips.push(`易混音提醒：${phoneme.commonMistakeZh}`);
    }
  }
  if (tips.length === 0) {
    tips.push('发音准确清晰，可以尝试加快至常速并注意句内连读与轻重节奏！');
  }

  const feedbackZh =
    score >= 90
      ? '发音非常标准，识别匹配度极高！'
      : score >= 75
        ? '整体清晰可辨，个别词汇的重音或尾音还可以更饱满。'
        : score >= 55
          ? '基本能够识别主干内容，建议重点纠正标红词汇的元音与辅音口型。'
          : '识别匹配度偏低，建议先慢速跟读标准示范，逐词练熟后再整句朗读。';

  return {
    score,
    matchedCount,
    totalCount: targetTokens.length,
    wordMatches,
    feedbackZh,
    tips,
  };
}

const CORE_BASIC_DICT: Record<string, { ipa: string; pos: string; meaningZh: string }> = {
  hello: { ipa: '/həˈləʊ/', pos: 'interj.', meaningZh: '你好；喂' },
  hi: { ipa: '/haɪ/', pos: 'interj.', meaningZh: '嗨；你好' },
  name: { ipa: '/neɪm/', pos: 'n./v.', meaningZh: '名字；命名' },
  everyone: { ipa: '/ˈevriwʌn/', pos: 'pron.', meaningZh: '每人；人人；大家' },
  good: { ipa: '/ɡʊd/', pos: 'adj.', meaningZh: '好的；令人愉快的' },
  morning: { ipa: '/ˈmɔːnɪŋ/', pos: 'n.', meaningZh: '早晨；上午' },
  afternoon: { ipa: '/ˌɑːftəˈnuːn/', pos: 'n.', meaningZh: '下午' },
  evening: { ipa: '/ˈiːvnɪŋ/', pos: 'n.', meaningZh: '晚上；傍晚' },
  school: { ipa: '/skuːl/', pos: 'n.', meaningZh: '学校' },
  class: { ipa: '/klɑːs/', pos: 'n.', meaningZh: '班级；课' },
  teacher: { ipa: '/ˈtiːtʃə(r)/', pos: 'n.', meaningZh: '老师；教师' },
  student: { ipa: '/ˈstjuːdnt/', pos: 'n.', meaningZh: '学生' },
  friend: { ipa: '/frend/', pos: 'n.', meaningZh: '朋友' },
  family: { ipa: '/ˈfæməli/', pos: 'n.', meaningZh: '家庭；家人' },
  home: { ipa: '/həʊm/', pos: 'n./adv.', meaningZh: '家；在家' },
  time: { ipa: '/taɪm/', pos: 'n.', meaningZh: '时间；次数' },
  day: { ipa: '/deɪ/', pos: 'n.', meaningZh: '天；白天' },
  year: { ipa: '/jɪə(r)/', pos: 'n.', meaningZh: '年；岁' },
  old: { ipa: '/əʊld/', pos: 'adj.', meaningZh: '……岁的；老的；旧的' },
  new: { ipa: '/njuː/', pos: 'adj.', meaningZh: '新的' },
  like: { ipa: '/laɪk/', pos: 'v./prep.', meaningZh: '喜欢；像' },
  love: { ipa: '/lʌv/', pos: 'v./n.', meaningZh: '热爱；喜欢' },
  play: { ipa: '/pleɪ/', pos: 'v./n.', meaningZh: '玩；打（球）；演奏' },
  read: { ipa: '/riːd/', pos: 'v.', meaningZh: '阅读；读' },
  write: { ipa: '/raɪt/', pos: 'v.', meaningZh: '写；写作' },
  speak: { ipa: '/spiːk/', pos: 'v.', meaningZh: '说（某种语言）；发言' },
  listen: { ipa: '/ˈlɪsn/', pos: 'v.', meaningZh: '听；倾听' },
  book: { ipa: '/bʊk/', pos: 'n.', meaningZh: '书；书籍' },
  english: { ipa: '/ˈɪŋɡlɪʃ/', pos: 'n./adj.', meaningZh: '英语；英国的' },
  music: { ipa: '/ˈmjuːzɪk/', pos: 'n.', meaningZh: '音乐' },
  table: { ipa: '/ˈteɪbl/', pos: 'n.', meaningZh: '桌子' },
  tennis: { ipa: '/ˈtenɪs/', pos: 'n.', meaningZh: '网球' },
  free: { ipa: '/friː/', pos: 'adj.', meaningZh: '空闲的；免费的；自由的' },
  happy: { ipa: '/ˈhæpi/', pos: 'adj.', meaningZh: '开心的；幸福的' },
  help: { ipa: '/help/', pos: 'v./n.', meaningZh: '帮助' },
  make: { ipa: '/meɪk/', pos: 'v.', meaningZh: '制造；使；交（朋友）' },
  meet: { ipa: '/miːt/', pos: 'v.', meaningZh: '遇见；结识' },
  nice: { ipa: '/naɪs/', pos: 'adj.', meaningZh: '令人愉快的；友好的' },
  thank: { ipa: '/θæŋk/', pos: 'v.', meaningZh: '感谢' },
  please: { ipa: '/pliːz/', pos: 'interj.', meaningZh: '请' },
  from: { ipa: '/frɒm/', pos: 'prep.', meaningZh: '从……来；来自' },
  with: { ipa: '/wɪð/', pos: 'prep.', meaningZh: '和……一起；带有' },
  about: { ipa: '/əˈbaʊt/', pos: 'prep.', meaningZh: '关于；大约' },
  after: { ipa: '/ˈɑːftə(r)/', pos: 'prep./conj.', meaningZh: '在……之后' },
  before: { ipa: '/bɪˈfɔː(r)/', pos: 'prep./conj.', meaningZh: '在……之前' },
  because: { ipa: '/bɪˈkɒz/', pos: 'conj.', meaningZh: '因为' },
  think: { ipa: '/θɪŋk/', pos: 'v.', meaningZh: '认为；思考' },
  know: { ipa: '/nəʊ/', pos: 'v.', meaningZh: '知道；了解' },
  learn: { ipa: '/lɜːn/', pos: 'v.', meaningZh: '学习；学会' },
  study: { ipa: '/ˈstʌdi/', pos: 'v./n.', meaningZh: '学习；研究' },
  work: { ipa: '/wɜːk/', pos: 'v./n.', meaningZh: '工作；起作用' },
  live: { ipa: '/lɪv/', pos: 'v.', meaningZh: '居住；生活' },
  city: { ipa: '/ˈsɪti/', pos: 'n.', meaningZh: '城市' },
  world: { ipa: '/wɜːld/', pos: 'n.', meaningZh: '世界' },
  water: { ipa: '/ˈwɔːtə(r)/', pos: 'n./v.', meaningZh: '水；浇水' },
  food: { ipa: '/fuːd/', pos: 'n.', meaningZh: '食物' },
  animal: { ipa: '/ˈænɪml/', pos: 'n.', meaningZh: '动物' },
  science: { ipa: '/ˈsaɪəns/', pos: 'n.', meaningZh: '科学' },
  nature: { ipa: '/ˈneɪtʃə(r)/', pos: 'n.', meaningZh: '自然；大自然' },
  people: { ipa: '/ˈpiːpl/', pos: 'n.', meaningZh: '人；人们' },
  child: { ipa: '/tʃaɪld/', pos: 'n.', meaningZh: '儿童；孩子' },
  children: { ipa: '/ˈtʃɪldrən/', pos: 'n.', meaningZh: '孩子们（child 复数）' },
  great: { ipa: '/ɡreɪt/', pos: 'adj.', meaningZh: '极好的；伟大的' },
  important: { ipa: '/ɪmˈpɔːtnt/', pos: 'adj.', meaningZh: '重要的' },
  interesting: { ipa: '/ˈɪntrəstɪŋ/', pos: 'adj.', meaningZh: '有趣的' },
  useful: { ipa: '/ˈjuːsfl/', pos: 'adj.', meaningZh: '有用的' },
  better: { ipa: '/ˈbetə(r)/', pos: 'adj./adv.', meaningZh: '更好的（good/well 比较级）' },
  thirteen: { ipa: '/ˌθɜːˈtiːn/', pos: 'num.', meaningZh: '十三' },
  fourteen: { ipa: '/ˌfɔːˈtiːn/', pos: 'num.', meaningZh: '十四' },
  fifteen: { ipa: '/ˌfɪfˈtiːn/', pos: 'num.', meaningZh: '十五' },
  favourite: { ipa: '/ˈfeɪvərɪt/', pos: 'adj./n.', meaningZh: '最喜欢的（人或物）' },
  favorite: { ipa: '/ˈfeɪvərɪt/', pos: 'adj./n.', meaningZh: '最喜欢的（美式拼写）' },
  share: { ipa: '/ʃeə(r)/', pos: 'v.', meaningZh: '分享；合用' },
  now: { ipa: '/naʊ/', pos: 'adv.', meaningZh: '现在；目前' },
  today: { ipa: '/təˈdeɪ/', pos: 'adv./n.', meaningZh: '今天' },
  very: { ipa: '/ˈveri/', pos: 'adv.', meaningZh: '非常；很' },
  many: { ipa: '/ˈmeni/', pos: 'det./pron.', meaningZh: '许多的（接可数名词复数）' },
  much: { ipa: '/mʌtʃ/', pos: 'det./adv.', meaningZh: '许多；非常' },
  can: { ipa: '/kæn/', pos: 'modal v.', meaningZh: '能；可以' },
  will: { ipa: '/wɪl/', pos: 'modal v.', meaningZh: '将要；会' },
  should: { ipa: '/ʃʊd/', pos: 'modal v.', meaningZh: '应该' },
  have: { ipa: '/hæv/', pos: 'v.', meaningZh: '有；吃；进行' },
  has: { ipa: '/hæz/', pos: 'v.', meaningZh: '有（have 第三人称单数）' },
  am: { ipa: '/æm/', pos: 'v.', meaningZh: '是（be 动词第一人称单数）' },
  is: { ipa: '/ɪz/', pos: 'v.', meaningZh: '是（be 动词第三人称单数）' },
  are: { ipa: '/ɑː(r)/', pos: 'v.', meaningZh: '是（be 动词复数/第二人称）' },
};

/**
 * Looks up a clicked English word inside the curriculum vocabulary bank (plus primary-school core words),
 * handling common morphological inflections (-s, -es, -ies, -ed, -ied, -ing).
 */
export function lookupWordInVocabulary(
  rawWord: string,
  vocabulary: VocabularyWord[],
): VocabularyWord | null {
  const clean = rawWord
    .toLowerCase()
    .replace(/^[^a-z]+|[^a-z]+$/gi, '')
    .trim();
  if (!clean || clean.length < 2) return null;

  const candidates = new Set<string>([clean]);
  if (clean.endsWith('ies') && clean.length > 4) candidates.add(`${clean.slice(0, -3)}y`);
  if (clean.endsWith('es') && clean.length > 3) candidates.add(clean.slice(0, -2));
  if (clean.endsWith('s') && clean.length > 3) candidates.add(clean.slice(0, -1));
  if (clean.endsWith('ied') && clean.length > 4) candidates.add(`${clean.slice(0, -3)}y`);
  if (clean.endsWith('ed') && clean.length > 3) {
    candidates.add(clean.slice(0, -2));
    candidates.add(clean.slice(0, -1));
  }
  if (clean.endsWith('ing') && clean.length > 5) {
    const base = clean.slice(0, -3);
    candidates.add(base);
    candidates.add(`${base}e`);
    if (base.length >= 2 && base[base.length - 1] === base[base.length - 2]) {
      candidates.add(base.slice(0, -1));
    }
  }

  for (const cand of candidates) {
    const exact = vocabulary.find((v) => v.word.trim().toLowerCase() === cand);
    if (exact) return exact;
  }

  // Fallback to primary-school high-frequency core English words
  for (const cand of candidates) {
    const basic = CORE_BASIC_DICT[cand];
    if (basic) {
      return {
        id: `basic-${cand}`,
        word: cand,
        ipa: basic.ipa,
        pos: basic.pos,
        meaningZh: basic.meaningZh,
        bookId: '7a',
        unitId: 'primary-core',
        unitLabel: '小学核心高频词',
        topic: '基础高频词',
        exampleEn: '',
        exampleZh: '',
        source: '教材目录信息',
      };
    }
  }

  return null;
}
