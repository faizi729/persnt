import { StyleSheet, View, type ViewProps } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Radius, Shadow, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export type SurfaceProps = ViewProps & {
  /** `flat` has no shadow, for grouped rows inside another card. */
  variant?: 'card' | 'flat' | 'accent';
  padded?: boolean;
};

/** The single card primitive. Everything in plans is built from these. */
export function Surface({ variant = 'card', padded = true, style, ...rest }: SurfaceProps) {
  const theme = useTheme();

  return (
    <View
      style={[
        styles.base,
        { borderColor: theme.border },
        variant === 'card' && { backgroundColor: theme.card, ...Shadow },
        variant === 'flat' && { backgroundColor: theme.backgroundElement },
        variant === 'accent' && { backgroundColor: theme.accentSoft, borderColor: theme.accentSoft },
        padded && styles.padded,
        style,
      ]}
      {...rest}
    />
  );
}

export function Divider({ inset = 0 }: { inset?: number }) {
  const theme = useTheme();
  return <View style={[styles.divider, { backgroundColor: theme.border, marginLeft: inset }]} />;
}

/** Small uppercase heading with an optional count on the right. */
export function SectionHeader({
  title,
  meta,
  style,
  tone = 'default',
}: {
  title: string;
  meta?: string | number;
  style?: ViewProps['style'];
  /** `warning` is used for the "Earlier" bucket so overdue work reads as urgent. */
  tone?: 'default' | 'warning';
}) {
  const color = tone === 'warning' ? 'warning' : 'textTertiary';

  return (
    <View style={[styles.sectionHeader, style]}>
      <ThemedText type="label" themeColor={color}>
        {title}
      </ThemedText>
      {meta !== undefined ? (
        <ThemedText type="caption" themeColor={color}>
          {meta}
        </ThemedText>
      ) : null}
    </View>
  );
}

/** Thin rounded progress bar: the visual for "1/3 done". */
export function ProgressBar({ value, color }: { value: number; color: string }) {
  const theme = useTheme();
  const clamped = Math.max(0, Math.min(1, value));

  return (
    <View style={[styles.progressTrack, { backgroundColor: theme.rail }]}>
      <View style={[styles.progressFill, { backgroundColor: color, width: `${clamped * 100}%` }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  base: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.large,
  },
  padded: {
    padding: Spacing.three,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.one,
    paddingBottom: Spacing.two,
  },
  progressTrack: {
    height: 4,
    borderRadius: Radius.pill,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: Radius.pill,
  },
});
