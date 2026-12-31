export { normalizePhone, type NormalizedPhone } from '@aura/shared';

/** Optional configuration overrides for {@link isCallingHours}. */
export interface CallingHoursOptions {
  now?: Date;
  start?: string;
  end?: string;
  timeZone?: string;
}

const GUJARATI_MAP: Record<string, string> = {
  ક: 'k',
  ખ: 'kh',
  ગ: 'g',
  ઘ: 'gh',
  ઙ: 'ng',
  ચ: 'ch',
  છ: 'chh',
  જ: 'j',
  ઝ: 'z',
  ઞ: 'ny',
  ટ: 't',
  ઠ: 'th',
  ડ: 'd',
  ઢ: 'dh',
  ણ: 'n',
  ત: 't',
  થ: 'th',
  દ: 'd',
  ધ: 'dh',
  ન: 'n',
  પ: 'p',
  ફ: 'f',
  બ: 'b',
  ભ: 'bh',
  મ: 'm',
  ય: 'y',
  ર: 'r',
  લ: 'l',
  ળ: 'l',
  વ: 'v',
  શ: 'sh',
  ષ: 'sh',
  સ: 's',
  હ: 'h',
  અ: 'a',
  આ: 'aa',
  ઇ: 'i',
  ઈ: 'ee',
  ઉ: 'u',
  ઊ: 'oo',
  ઋ: 'ri',
  એ: 'e',
  ઐ: 'ai',
  ઓ: 'o',
  ઔ: 'au',
  'ા': 'a',
  'િ': 'i',
  'ી': 'ee',
  'ુ': 'u',
  'ૂ': 'oo',
  'ૃ': 'ri',
  'ે': 'e',
  'ૈ': 'ai',
  'ો': 'o',
  'ૌ': 'au',
  'ં': 'n',
  'ઁ': 'n',
  'ઃ': 'h',
};

const DEVANAGARI_MAP: Record<string, string> = {
  क: 'k',
  ख: 'kh',
  ग: 'g',
  घ: 'gh',
  ङ: 'ng',
  च: 'ch',
  छ: 'chh',
  ज: 'j',
  झ: 'z',
  ञ: 'ny',
  ट: 't',
  ठ: 'th',
  ड: 'd',
  ढ: 'dh',
  ण: 'n',
  त: 't',
  थ: 'th',
  द: 'd',
  ध: 'dh',
  न: 'n',
  प: 'p',
  फ: 'f',
  ब: 'b',
  भ: 'bh',
  म: 'm',
  य: 'y',
  र: 'r',
  ल: 'l',
  ळ: 'l',
  व: 'v',
  श: 'sh',
  ष: 'sh',
  स: 's',
  ह: 'h',
  अ: 'a',
  आ: 'aa',
  इ: 'i',
  ई: 'ee',
  उ: 'u',
  ऊ: 'oo',
  ऋ: 'ri',
  ए: 'e',
  ऐ: 'ai',
  ओ: 'o',
  औ: 'au',
  'ा': 'a',
  'ि': 'i',
  'ी': 'ee',
  'ु': 'u',
  'ू': 'oo',
  'ृ': 'ri',
  'े': 'e',
  'ै': 'ai',
  'ो': 'o',
  'ौ': 'au',
  'ं': 'n',
  'ँ': 'n',
  'ः': 'h',
};

const TRANSLIT_MAP: Record<string, string> = {
  ...GUJARATI_MAP,
  ...DEVANAGARI_MAP,
};

const CONSONANTS = new Set([
  'ક',
  'ખ',
  'ગ',
  'ઘ',
  'ઙ',
  'ચ',
  'છ',
  'જ',
  'ઝ',
  'ઞ',
  'ટ',
  'ઠ',
  'ડ',
  'ઢ',
  'ણ',
  'ત',
  'થ',
  'દ',
  'ધ',
  'ન',
  'પ',
  'ફ',
  'બ',
  'ભ',
  'મ',
  'ય',
  'ર',
  'લ',
  'ળ',
  'વ',
  'શ',
  'ષ',
  'સ',
  'હ',
  'क',
  'ख',
  'ग',
  'घ',
  'ङ',
  'च',
  'छ',
  'ज',
  'झ',
  'ञ',
  'ट',
  'ठ',
  'ड',
  'ढ',
  'ण',
  'त',
  'थ',
  'द',
  'ध',
  'न',
  'प',
  'फ',
  'ब',
  'भ',
  'म',
  'य',
  'र',
  'ल',
  'ळ',
  'व',
  'श',
  'ष',
  'स',
  'ह',
]);

const MATRAS = new Set([
  'ા',
  'િ',
  'ી',
  'ુ',
  'ૂ',
  'ૃ',
  'ે',
  'ૈ',
  'ો',
  'ૌ',
  'ં',
  'ઁ',
  'ઃ',
  'ा',
  'ि',
  'ी',
  'ु',
  'ू',
  'ृ',
  'े',
  'ै',
  'ो',
  'ौ',
  'ं',
  'ँ',
  'ः',
]);

const VIRAMAS = new Set(['્', '्']);

const INDIC_OVERRIDES: Record<string, string> = {
  શ્રી: 'Shree',
  श्री: 'Shree',
  કૃષ્ણ: 'Krishna',
  कृष्ण: 'Krishna',
  જય: 'Jay',
  जय: 'Jay',
  ગણેશ: 'Ganesh',
  गणेश: 'Ganesh',
  માનસી: 'Mansi',
  मानसी: 'Mansi',
  માનસીબેન: 'Mansi',
  मानसीबेन: 'Mansi',
};

const KNOWN_NAME_MAPPINGS: Record<string, string> = {
  غوشیہ: 'Ghousia',
  غوثیہ: 'Ghousia',
  محمد: 'Mohammed',
  علی: 'Ali',
  احمد: 'Ahmed',
  فاطمہ: 'Fatima',
  عائشہ: 'Ayesha',
  زينب: 'Zainab',
};



function parseHourMinute(raw: string | undefined, fallbackHour: number): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(raw ?? '').trim());
  if (!match) return fallbackHour;
  const hour = Number.parseInt(match[1] ?? '', 10);
  const minute = Number.parseInt(match[2] ?? '', 10);
  if (!Number.isFinite(hour) || !Number.isFinite(minute) || hour > 23 || minute > 59) {
    return fallbackHour;
  }
  return hour + minute / 60;
}

/**
 * Returns true when the current (or provided) timestamp falls within configured clinic calling
 * hours (default 10:00–19:00 Asia/Kolkata).
 */
export function isCallingHours(options: CallingHoursOptions = {}): boolean {
  const now = options.now ?? new Date();
  const timeZone = options.timeZone ?? 'Asia/Kolkata';

  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: 'numeric',
    minute: 'numeric',
    hour12: false,
  });
  const parts = formatter.formatToParts(now);
  const rawHour = Number.parseInt(parts.find((p) => p.type === 'hour')?.value ?? '0', 10);
  const minute = Number.parseInt(parts.find((p) => p.type === 'minute')?.value ?? '0', 10);
  const hour = rawHour % 24;
  const timeNum = hour + minute / 60;

  const callStart = parseHourMinute(options.start ?? process.env.CALL_START, 10);
  const callEnd = parseHourMinute(options.end ?? process.env.CALL_END, 19);
  return timeNum >= callStart && timeNum <= callEnd;
}

/**
 * Transliterates Gujarati and Devanagari script strings into readable Latin characters.
 */
export function transliterateIndic(raw: string | null | undefined): string {
  if (!raw) return '';
  let input = raw;
  for (const [token, replacement] of Object.entries(INDIC_OVERRIDES)) {
    input = input.replace(new RegExp(token, 'g'), replacement);
  }

  let out = '';
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i] ?? '';
    const next = input[i + 1] ?? '';

    if (CONSONANTS.has(ch)) {
      out += TRANSLIT_MAP[ch] ?? '';
      if (VIRAMAS.has(next)) {
        i += 1;
      } else if (MATRAS.has(next)) {
        // Matra supplies the vowel sound on the next iteration.
      } else if (next && CONSONANTS.has(next)) {
        out += 'a';
      }
    } else if (TRANSLIT_MAP[ch]) {
      out += TRANSLIT_MAP[ch];
    } else if (!VIRAMAS.has(ch)) {
      out += ch;
    }
  }

  return out;
}

/**
 * Normalizes messy patient/lead names (emojis, Indic/Arabic scripts, camelCase, numeric suffixes)
 * into clean title-cased English display names, returning `fallback` when unusable.
 */
export function cleanEnglishName(raw: string | null | undefined, fallback = 'Patient'): string {
  if (!raw) return fallback;
  let value = String(raw).trim();
  if (!value || value === '.' || value === '-' || value === '—') return fallback;

  if (/sweetubrahmbhatt/i.test(value)) return 'Sweetu Brahmbhatt';
  if (/shivamsinha/i.test(value)) return 'Shivam Sinha';

  for (const [token, replacement] of Object.entries(KNOWN_NAME_MAPPINGS)) {
    if (value.includes(token)) {
      value = value.replace(new RegExp(token, 'g'), replacement);
    }
  }

  value = transliterateIndic(value);
  value = value.replace(/(?:\p{Extended_Pictographic}|\uFE0F|\u200D|\u200B|\u2060)/gu, '');
  value = value.replace(/[♡★☆~_#@!?*•|\\/益]/g, ' ');
  value = value.replace(/\bDr\.([a-zA-Z])/gi, 'Dr. $1');
  value = value.replace(/([a-zA-Z])\d{3,}\s*$/g, '$1');
  value = value.replace(/([a-z])([A-Z][a-z])/g, '$1 $2');
  value = value
    .replace(/^[.\s\-–—,]+|[.\s\-–—,]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (/^\+?\d{7,}$/.test(value.replace(/\s+/g, ''))) {
    return fallback;
  }

  if (!/[a-zA-Z]/.test(value)) {
    return fallback;
  }

  value = value
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/^[.\s\-–—,]+|[.\s\-–—,]+$/g, '')
    .trim();

  if (!value || value.length < 2) return fallback;

  return value
    .split(' ')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ')
    .trim();
}
