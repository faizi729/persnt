/**
 * Below are the colors that are used in the app. The colors are defined in the light and dark mode.
 * There are many other ways to style your app. For example, [Nativewind](https://www.nativewind.dev/), [Tamagui](https://tamagui.dev/), [unistyles](https://unistyl.es/), etc.
 */

import '@/global.css';

import { Platform } from 'react-native';

export const Colors = {
  light: {
    text: '#0B0D12',
    textSecondary: '#5C6373',
    textTertiary: '#8A91A0',
    background: '#F6F7FB',
    card: '#FFFFFF',
    backgroundElement: '#F0F1F6',
    backgroundSelected: '#E3E5EE',
    border: '#E4E6EF',
    rail: '#DCDFEA',
    accent: '#5B4DF5',
    accentSoft: '#ECE9FF',
    accentText: '#FFFFFF',
    success: '#0C9B62',
    successSoft: '#E2F6EC',
    warning: '#B26A00',
    warningSoft: '#FFF2DE',
    danger: '#D33B3B',
    dangerSoft: '#FDEAEA',
    overlay: 'rgba(11, 13, 18, 0.45)',
    shadow: '#101322',
  },
  dark: {
    text: '#F6F7FB',
    textSecondary: '#A2A8B8',
    textTertiary: '#767D8E',
    background: '#08090D',
    card: '#12141A',
    backgroundElement: '#171A21',
    backgroundSelected: '#242833',
    border: '#23272F',
    rail: '#2C3140',
    accent: '#8F84FF',
    accentSoft: '#1E1B3D',
    accentText: '#0B0D12',
    success: '#3ED39C',
    successSoft: '#0F2A22',
    warning: '#F0B24A',
    warningSoft: '#2C2313',
    danger: '#FF7070',
    dangerSoft: '#2E1717',
    overlay: 'rgba(0, 0, 0, 0.62)',
    shadow: '#000000',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export type Theme = (typeof Colors)['light'];

/** Category accents stay readable on both light and dark surfaces. */
export const CategoryColors = {
  work: '#5B4DF5',
  family: '#E2622C',
  friends: '#C43B8F',
  health: '#0C9B62',
  money: '#B7791F',
  home: '#3B82C4',
  study: '#7A4DD6',
  travel: '#0E9BA8',
  other: '#7A8296',
} as const;

export const Fonts = Platform.select({
  ios: {
    /** iOS `UIFontDescriptorSystemDesignDefault` */
    sans: 'system-ui',
    /** iOS `UIFontDescriptorSystemDesignSerif` */
    serif: 'ui-serif',
    /** iOS `UIFontDescriptorSystemDesignRounded` */
    rounded: 'ui-rounded',
    /** iOS `UIFontDescriptorSystemDesignMonospaced` */
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const Radius = {
  small: 10,
  medium: 14,
  large: 20,
  xlarge: 28,
  pill: 999,
} as const;

export const Shadow = Platform.select({
  ios: {
    shadowColor: '#0B0D12',
    shadowOpacity: 0.08,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
  },
  android: {
    elevation: 2,
  },
  default: {},
});

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
