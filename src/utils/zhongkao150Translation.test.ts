import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseZhongkao150Markdown } from './zhongkao150Parser.ts';
import {
  alignParagraphTranslations,
  extractPassageParagraphTexts,
  formatTranslationToggleLabel,
} from './zhongkao150Translation.ts';

const QUESTIONS_PATH = path.resolve(
  process.cwd(),
  'public/assets/aistudio/2027____________150______b3268b13.md',
);

describe('zhongkao150Translation helpers', () => {
  const dataset = parseZhongkao150Markdown(fs.readFileSync(QUESTIONS_PATH, 'utf8'));

  it('extracts ordered non-empty paragraph texts for every passage type', () => {
    const cloze = dataset.passages.find((p) => p.id === 'zk150-t1-a')!;
    const reading = dataset.passages.find((p) => p.id === 'zk150-t1-c')!;
    const taskReading = dataset.passages.find((p) => p.id === 'zk150-t1-e')!;
    const shortFill = dataset.passages.find((p) => p.id === 'zk150-t1-f')!;

    for (const passage of [cloze, reading, taskReading, shortFill]) {
      const paras = extractPassageParagraphTexts(passage);
      assert.ok(paras.length >= 1, `Expected paragraphs for ${passage.id}`);
      assert.ok(paras.every((t) => t.length > 0));
    }
  });

  it('aligns raw translations to exact paragraph count cleanly', () => {
    const paras = ['Para 1.', 'Para 2.', 'Para 3.'];
    assert.deepEqual(alignParagraphTranslations(paras, ['第一段。', ' 第二段。 ']), [
      '第一段。',
      '第二段。',
      '',
    ]);
    assert.deepEqual(
      alignParagraphTranslations(paras, ['第一段。', '第二段。', '第三段。', '多余段']),
      ['第一段。', '第二段。', '第三段。'],
    );
  });

  it('formats toggle button labels consistently for hidden, shown, and loading states', () => {
    assert.equal(formatTranslationToggleLabel(false, false), '查看参考译文');
    assert.equal(formatTranslationToggleLabel(true, false), '隐藏参考译文');
    assert.equal(formatTranslationToggleLabel(false, true), '正在生成译文...');
    assert.equal(formatTranslationToggleLabel(true, true), '正在生成译文...');
  });
});
