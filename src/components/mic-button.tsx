import * as Haptics from 'expo-haptics';
import { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { Icon } from '@/components/ui/icon';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

const PULSE_DURATION_MS = 1900;

/**
 * The microphone, and the only control the app really needs.
 *
 * While recording, two rings breathe outwards from the button. The animation
 * lives on the UI thread through reanimated, so it never stutters while the JS
 * thread is busy uploading the previous recording.
 */
export function MicButton({
  recording,
  busy,
  onPress,
  size = 168,
  disabled = false,
}: {
  recording: boolean;
  busy?: boolean;
  onPress: () => void;
  size?: number;
  disabled?: boolean;
}) {
  const theme = useTheme();
  const progress = useSharedValue(0);

  useEffect(() => {
    if (recording) {
      progress.value = 0;
      progress.value = withRepeat(
        withTiming(1, { duration: PULSE_DURATION_MS, easing: Easing.out(Easing.ease) }),
        -1,
        false,
      );
      return;
    }

    cancelAnimation(progress);
    progress.value = 0;
  }, [recording, progress]);

  const outerRing = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.15, 1], [0, 0.5, 0], 'clamp'),
    transform: [{ scale: interpolate(progress.value, [0, 1], [1, 1.55]) }],
  }));

  // The second ring trails the first by roughly a third of the cycle.
  const innerRing = useAnimatedStyle(() => {
    const shifted = progress.value < 0.66 ? progress.value + 0.34 : progress.value - 0.66;

    return {
      opacity: interpolate(shifted, [0, 0.15, 1], [0, 0.4, 0], 'clamp'),
      transform: [{ scale: interpolate(shifted, [0, 1], [1, 1.45]) }],
    };
  });

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={recording ? 'Stop recording' : 'Start recording'}
      accessibilityState={{ disabled, busy: busy === true }}
      disabled={disabled}
      onPress={() => {
        void Haptics.impactAsync(recording ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Heavy);
        onPress();
      }}
      style={styles.wrapper}>
      {recording ? (
        <>
          <Animated.View
            style={[styles.ring, { width: size, height: size, backgroundColor: theme.danger }, outerRing]}
          />
          <Animated.View
            style={[styles.ring, { width: size, height: size, backgroundColor: theme.danger }, innerRing]}
          />
        </>
      ) : null}

      <View
        style={[
          styles.button,
          {
            width: size,
            height: size,
            backgroundColor: recording ? theme.danger : theme.accent,
          },
          disabled && styles.disabled,
        ]}>
        <Icon
          name={recording ? 'stop' : 'mic'}
          size={size * 0.28}
          tintColor={recording ? '#FFFFFF' : theme.accentText}
        />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  ring: {
    position: 'absolute',
    borderRadius: Radius.pill,
  },
  button: {
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    margin: Spacing.one,
  },
  disabled: {
    opacity: 0.5,
  },
});
