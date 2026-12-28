export const APP_LANGUAGES = [
  {
    code: 'en-IN',
    label: 'English (India)',
    nativeLabel: 'English',
    promptName: 'English',
    speechLang: 'en-IN',
    dictateCode: 'en-IN',
  },
  {
    code: 'hi-IN',
    label: 'Hindi',
    nativeLabel: 'हिन्दी',
    promptName: 'Hindi (हिन्दी)',
    speechLang: 'hi-IN',
    dictateCode: 'hi-IN',
  },
  {
    code: 'ta-IN',
    label: 'Tamil',
    nativeLabel: 'தமிழ்',
    promptName: 'Tamil (தமிழ்)',
    speechLang: 'ta-IN',
    dictateCode: 'ta-IN',
  },
  {
    code: 'te-IN',
    label: 'Telugu',
    nativeLabel: 'తెలుగు',
    promptName: 'Telugu (తెలుగు)',
    speechLang: 'te-IN',
    dictateCode: 'te-IN',
  },
  {
    code: 'kn-IN',
    label: 'Kannada',
    nativeLabel: 'ಕನ್ನಡ',
    promptName: 'Kannada (ಕನ್ನಡ)',
    speechLang: 'kn-IN',
    dictateCode: 'kn-IN',
  },
  {
    code: 'ml-IN',
    label: 'Malayalam',
    nativeLabel: 'മലയാളം',
    promptName: 'Malayalam (മലയാളം)',
    speechLang: 'ml-IN',
    dictateCode: 'ml-IN',
  },
  {
    code: 'mr-IN',
    label: 'Marathi',
    nativeLabel: 'मराठी',
    promptName: 'Marathi (मराठी)',
    speechLang: 'mr-IN',
    dictateCode: 'mr-IN',
  },
  {
    code: 'bn-IN',
    label: 'Bengali',
    nativeLabel: 'বাংলা',
    promptName: 'Bengali (বাংলা)',
    speechLang: 'bn-IN',
    dictateCode: 'bn-IN',
  },
  {
    code: 'gu-IN',
    label: 'Gujarati',
    nativeLabel: 'ગુજરાતી',
    promptName: 'Gujarati (ગુજરાતી)',
    speechLang: 'gu-IN',
    dictateCode: 'gu-IN',
  },
  {
    code: 'pa-IN',
    label: 'Punjabi',
    nativeLabel: 'ਪੰਜਾਬੀ',
    promptName: 'Punjabi (ਪੰਜਾਬੀ)',
    speechLang: 'pa-IN',
    dictateCode: 'pa-IN',
  },
  {
    code: 'od-IN',
    label: 'Odia',
    nativeLabel: 'ଓଡ଼ିଆ',
    promptName: 'Odia (ଓଡ଼ିଆ)',
    speechLang: 'or-IN',
    dictateCode: 'or-IN',
  },
] as const;

export type AppLanguageCode = (typeof APP_LANGUAGES)[number]['code'];

export const APP_LANGUAGE_CODES = new Set<string>(APP_LANGUAGES.map((l) => l.code));

export function normalizeAppLanguage(raw?: unknown): AppLanguageCode {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed === 'or-IN') return 'od-IN';
    if (APP_LANGUAGE_CODES.has(trimmed)) {
      return trimmed as AppLanguageCode;
    }
  }
  return 'en-IN';
}

export function getLanguageMeta(code?: unknown) {
  const normalized = normalizeAppLanguage(code);
  return APP_LANGUAGES.find((l) => l.code === normalized) ?? APP_LANGUAGES[0];
}
