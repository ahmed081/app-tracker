// What the user chose: language, theme, store, noise filter, the chart and time
// window of each store's part, and when they last visited. Persisted in the
// browser by preferencesSaga.
import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { isStore, STORES, type Store } from '@/domain/stores';

export type Language = 'en' | 'ar';
export type Theme = 'system' | 'light' | 'dark';
export const WINDOWS = ['1h', '24h', '7d', '30d'] as const;
export type TimeWindow = (typeof WINDOWS)[number];

/** Remembered separately for each store (Milestone 11: the two parts are independent). */
export interface PartPreferences {
  /** Chart shown on the overview, e.g. "ph/7006/top-free". */
  chartKey: string | null;
  window: TimeWindow;
}

export interface PreferencesState {
  language: Language;
  theme: Theme;
  /** The part last visited: where "/" goes. */
  store: Store;
  parts: Record<Store, PartPreferences>;
  /** Hide moves smaller than this many places (0 = show all). */
  minPlaces: number;
  /** When the previous visit started (for "since your last visit"). */
  previousVisitAt: string | null;
}

export const STORAGE_KEY = 'app-tracker:preferences';

const DEFAULT_PART: PartPreferences = { chartKey: null, window: '24h' };

function detectLanguage(): Language {
  return typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('ar') ? 'ar' : 'en';
}

function readPart(saved: Partial<PartPreferences> | undefined): PartPreferences {
  return {
    chartKey: typeof saved?.chartKey === 'string' ? saved.chartKey : null,
    window: WINDOWS.includes(saved?.window as TimeWindow) ? (saved!.window as TimeWindow) : DEFAULT_PART.window,
  };
}

export function loadPreferences(now: Date = new Date()): PreferencesState {
  const defaults: PreferencesState = {
    language: detectLanguage(), theme: 'system', store: 'apple',
    parts: { apple: { ...DEFAULT_PART }, play: { ...DEFAULT_PART } }, minPlaces: 0, previousVisitAt: null,
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const saved = JSON.parse(raw) as Partial<PreferencesState> & {
      lastVisitAt?: string; chartKey?: string; window?: string;
    };
    // Saved before the two parts: the chart and window were the App Store's.
    const parts: Partial<Record<Store, Partial<PartPreferences>>> = saved.parts
      ?? { apple: { chartKey: saved.chartKey, window: saved.window as TimeWindow } };
    return {
      language: saved.language === 'ar' || saved.language === 'en' ? saved.language : defaults.language,
      theme: saved.theme === 'light' || saved.theme === 'dark' ? saved.theme : 'system',
      store: isStore(saved.store) ? saved.store : 'apple',
      parts: Object.fromEntries(STORES.map((s) => [s, readPart(parts[s])])) as Record<Store, PartPreferences>,
      minPlaces: typeof saved.minPlaces === 'number' && saved.minPlaces >= 0 ? saved.minPlaces : 0,
      // A visit that started less than 30 minutes ago is the same visit.
      previousVisitAt: saved.lastVisitAt && now.getTime() - Date.parse(saved.lastVisitAt) > 30 * 60_000
        ? saved.lastVisitAt
        : (saved.previousVisitAt ?? null),
    };
  } catch {
    return defaults;   // storage unavailable (private mode, blocked): use defaults
  }
}

const preferencesSlice = createSlice({
  name: 'preferences',
  initialState: loadPreferences,
  reducers: {
    languageChanged(state, action: PayloadAction<Language>) {
      state.language = action.payload;
    },
    themeChanged(state, action: PayloadAction<Theme>) {
      state.theme = action.payload;
    },
    /** The user is now in this store's part (kept in step with the URL). */
    storeChanged(state, action: PayloadAction<Store>) {
      state.store = action.payload;
    },
    windowChanged(state, action: PayloadAction<{ store: Store; window: TimeWindow }>) {
      state.parts[action.payload.store].window = action.payload.window;
    },
    minPlacesChanged(state, action: PayloadAction<number>) {
      state.minPlaces = Math.max(0, Math.min(50, Math.round(action.payload)));
    },
    chartSelected(state, action: PayloadAction<{ store: Store; chartKey: string }>) {
      state.parts[action.payload.store].chartKey = action.payload.chartKey;
    },
  },
});

export const preferencesActions = preferencesSlice.actions;
export default preferencesSlice.reducer;
