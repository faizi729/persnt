import { StyleSheet, View, type ViewProps } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { categoryMeta } from '@/constants/categories';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { TaskCategory } from '@/types';

/**
 * The category is a label only — never a filter, never a priority. Keeping it
 * small is what stops the list looking like a project-management tool.
 */
export function CategoryChip({ category, compact = false }: { category: TaskCategory; compact?: boolean }) {
  const meta = categoryMeta(category);

  return (
    <View style={[styles.categoryChip, compact && styles.categoryChipCompact]}>
      <View style={[styles.dot, { backgroundColor: meta.color }]} />
      <ThemedText type="caption" style={{ color: meta.color }}>
        {meta.label}
      </ThemedText>
    </View>
  );
}

export function Pill({
  children,
  tone = 'neutral',
  style,
}: {
  children: string;
  tone?: 'neutral' | 'accent' | 'success' | 'warning' | 'danger';
  style?: ViewProps['style'];
}) {
  const theme = useTheme();

  const palette = {
    neutral: { background: theme.backgroundElement, color: theme.textSecondary },
    accent: { background: theme.accentSoft, color: theme.accent },
    success: { background: theme.successSoft, color: theme.success },
    warning: { background: theme.warningSoft, color: theme.warning },
    danger: { background: theme.dangerSoft, color: theme.danger },
  }[tone];

  return (
    <View style={[styles.pill, { backgroundColor: palette.background }, style]}>
      <ThemedText type="caption" style={{ color: palette.color }}>
        {children}
      </ThemedText>
    </View>
  );
}

export function CountBadge({ value }: { value: number }) {
  const theme = useTheme();
  if (value <= 0) return null;

  return (
    <View style={[styles.badge, { backgroundColor: theme.accent }]}>
      <ThemedText type="caption" style={{ color: theme.accentText }}>
        {value > 99 ? '99+' : String(value)}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  categoryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one + 2,
  },
  categoryChipCompact: {
    gap: Spacing.one,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: Radius.pill,
  },
  pill: {
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.half + 1,
    borderRadius: Radius.pill,
    alignSelf: 'flex-start',
  },
  badge: {
    minWidth: 20,
    height: 20,
    paddingHorizontal: Spacing.one,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
