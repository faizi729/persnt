import { StyleSheet, View } from 'react-native';
import Animated, { FadeOutUp, SlideInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Icon, type IconName } from '@/components/ui/icon';
import { Radius, Shadow, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useApp } from '@/providers/app-context';
import type { BannerTone } from '@/providers/app-context';

const TONE_ICON: Record<BannerTone, IconName> = {
  info: 'idea',
  success: 'checkFilled',
  warning: 'warning',
  danger: 'warning',
};

/**
 * One banner at a time, floating above the tab bar. It is the only place the app
 * speaks to the user, which is what keeps the rest of the UI quiet.
 */
export function BannerHost() {
  const { banner } = useApp();
  const insets = useSafeAreaInsets();
  const theme = useTheme();

  if (!banner) return null;

  const tone = {
    info: { background: theme.card, accent: theme.accent },
    success: { background: theme.successSoft, accent: theme.success },
    warning: { background: theme.warningSoft, accent: theme.warning },
    danger: { background: theme.dangerSoft, accent: theme.danger },
  }[banner.tone];

  return (
    <View pointerEvents="box-none" style={[styles.host, { top: insets.top + Spacing.two }]}>
      <Animated.View
        entering={SlideInDown.springify().damping(18)}
        exiting={FadeOutUp.duration(180)}
        style={[styles.banner, { backgroundColor: tone.background, borderColor: theme.border }, Shadow]}>
        <Icon name={TONE_ICON[banner.tone]} size={17} tintColor={tone.accent} />
        <ThemedText type="small" style={styles.text} numberOfLines={3}>
          {banner.message}
        </ThemedText>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    left: Spacing.three,
    right: Spacing.three,
    zIndex: 40,
    alignItems: 'center',
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.large,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + 2,
    maxWidth: 460,
  },
  text: {
    flexShrink: 1,
  },
});
