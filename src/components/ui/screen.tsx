import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View, type ViewProps } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Icon } from '@/components/ui/icon';
import { BottomTabInset, MaxContentWidth, Radius, Shadow, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/**
 * Shared page frame: safe-area aware, capped to a readable width on tablets and
 * web, and padded so content never hides behind the native tab bar or the
 * floating capture button.
 */
export const CAPTURE_FAB_SIZE = 52;

/** Distance from the bottom of the window to the bottom edge of the capture button. */
export function captureFabOffset(insetBottom: number): number {
  return insetBottom + BottomTabInset + Spacing.two;
}

export function Screen({
  children,
  scroll = true,
  contentContainerStyle,
  reserveFabSpace = false,
}: {
  children: ReactNode;
  scroll?: boolean;
  contentContainerStyle?: ViewProps['style'];
  /** Reserve room so the last row is never hidden under the capture button. */
  reserveFabSpace?: boolean;
}) {
  const insets = useSafeAreaInsets();

  const standardBottom = insets.bottom + BottomTabInset + Spacing.five;
  const fabClearance = reserveFabSpace
    ? captureFabOffset(insets.bottom) + CAPTURE_FAB_SIZE + Spacing.three
    : 0;

  const padding = {
    paddingTop: insets.top + Spacing.three,
    paddingBottom: Math.max(standardBottom, fabClearance),
  };

  if (!scroll) {
    return <ThemedView style={[styles.fill, padding]}>{children}</ThemedView>;
  }

  return (
    <ScrollView
      style={styles.fill}
      contentContainerStyle={[styles.content, padding, contentContainerStyle]}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}>
      {children}
    </ScrollView>
  );
}

export function ScreenHeader({
  eyebrow,
  title,
  subtitle,
  right,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  right?: ReactNode;
}) {
  return (
    <View style={styles.header}>
      <View style={styles.headerText}>
        {eyebrow ? (
          <ThemedText type="label" themeColor="textTertiary">
            {eyebrow}
          </ThemedText>
        ) : null}
        <ThemedText type="title">{title}</ThemedText>
        {subtitle ? (
          <ThemedText type="small" themeColor="textSecondary">
            {subtitle}
          </ThemedText>
        ) : null}
      </View>
      {right}
    </View>
  );
}

/** Staggered entrance for list items, so a refresh feels alive but never busy. */
export function AnimatedListItem({ index, children }: { index: number; children: ReactNode }) {
  return (
    <Animated.View entering={FadeInDown.duration(260).delay(Math.min(index, 8) * 32)}>{children}</Animated.View>
  );
}

/**
 * The capture button. It is the primary action in the whole app, so it is the
 * only floating element on screen.
 *
 * The button lives inside a full-width absolute host instead of being absolute
 * itself: an absolutely positioned pill sizes from its content in a way that can
 * clip a long label, while a normal-flow pill inside a centring host always fits.
 */
export function CaptureFab({ label = 'Say or type' }: { label?: string }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  return (
    <View pointerEvents="box-none" style={[styles.fabHost, { bottom: captureFabOffset(insets.bottom) }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Add a reminder — ${label}`}
        onPress={() => router.push('/capture')}
        style={({ pressed }) => [
          styles.fab,
          { backgroundColor: theme.accent },
          Shadow,
          pressed && styles.fabPressed,
        ]}>
        <Icon name="plus" size={18} tintColor={theme.accentText} weight="bold" />
        <ThemedText type="smallBold" numberOfLines={1} style={{ color: theme.accentText }}>
          {label}
        </ThemedText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
  content: {
    flexDirection: 'column',
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: Spacing.three,
    gap: Spacing.four,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.three,
  },
  headerText: {
    flex: 1,
    gap: Spacing.half,
  },
  fabHost: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
  },
  fab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.four,
    height: CAPTURE_FAB_SIZE,
    borderRadius: Radius.pill,
    maxWidth: '100%',
  },
  fabPressed: {
    opacity: 0.9,
    transform: [{ scale: 0.98 }],
  },
});
