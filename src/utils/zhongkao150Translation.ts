import type { Zhongkao150Passage } from './zhongkao150Parser';

const TRANSLATION_CACHE_KEY = 'zk150_passage_translations_v1';
const MAX_CACHED_PASSAGES = 60;

/**
 * Extract ordered paragraph texts from a Zhongkao 150 passage so that
 * paragraph-level Chinese translations map 1-to-1 with rendered English paragraphs.
 */
export function extractPassageParagraphTexts(passage: Zhongkao150Passage): string[] {
  return passage.blocks
    .filter((block) => block.kind === 'paragraph' && Boolean(block.text?.trim()))
    .map((block) => (block.text ?? '').trim());
}

/**
 * Align raw AI-returned paragraph translations to match the exact paragraph count.
 */
export function alignParagraphTranslations(
  paragraphs: string[],
  rawTranslations: unknown,
): string[] {
  const list = Array.isArray(rawTranslations)
    ? rawTranslations.map((item) => String(item ?? '').trim())
    : [];

  return paragraphs.map((_, idx) => list[idx] ?? '');
}

/**
 * Format the toggle button label placed next to "朗读全文".
 */
export function formatTranslationToggleLabel(
  showTranslation: boolean,
  isLoading: boolean,
): string {
  if (isLoading) return '正在生成译文...';
  return showTranslation ? '隐藏参考译文' : '查看参考译文';
}

interface TranslationCacheStore {
  order: string[];
  entries: Record<string, string[]>;
}

function readTranslationStore(): TranslationCacheStore {
  if (typeof window === 'undefined') {
    return { order: [], entries: {} };
  }
  try {
    const raw = window.localStorage.getItem(TRANSLATION_CACHE_KEY);
    if (!raw) return { order: [], entries: {} };
    const parsed = JSON.parse(raw) as Partial<TranslationCacheStore>;
    return {
      order: Array.isArray(parsed.order) ? parsed.order.map(String) : [],
      entries:
        parsed.entries && typeof parsed.entries === 'object' ? parsed.entries : {},
    };
  } catch {
    return { order: [], entries: {} };
  }
}

export function loadCachedPassageTranslation(
  passageId: string,
  expectedParagraphCount: number,
): string[] | null {
  const store = readTranslationStore();
  const cached = store.entries[passageId];
  if (
    !Array.isArray(cached) ||
    cached.length !== expectedParagraphCount ||
    cached.every((line) => !line.trim())
  ) {
    return null;
  }
  return cached;
}

export function saveCachedPassageTranslation(
  passageId: string,
  translations: string[],
): void {
  if (typeof window === 'undefined' || translations.length === 0) return;
  try {
    const store = readTranslationStore();
    const nextOrder = [
      ...store.order.filter((id) => id !== passageId),
      passageId,
    ];
    const nextEntries: Record<string, string[]> = {
      ...store.entries,
      [passageId]: translations,
    };

    while (nextOrder.length > MAX_CACHED_PASSAGES) {
      const oldest = nextOrder.shift();
      if (oldest) {
        delete nextEntries[oldest];
      }
    }

    window.localStorage.setItem(
      TRANSLATION_CACHE_KEY,
      JSON.stringify({ order: nextOrder, entries: nextEntries }),
    );
  } catch {
    // Ignore localStorage quota failures
  }
}
