import * as Haptics from 'expo-haptics';
import { ActivityIndicator, Pressable, StyleSheet, View, type PressableProps, type ViewStyle } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Icon, type IconName } from '@/components/ui/icon';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export type ButtonProps = Omit<PressableProps, 'children' | 'style'> & {
  label: string;
  variant?: ButtonVariant;
  icon?: IconName;
  loading?: boolean;
  size?: 'regular' | 'large';
  style?: ViewStyle;
  /** Set false for inline controls where a vibration would be intrusive. */
  haptic?: boolean;
};

export function Button({
  label,
  variant = 'primary',
  icon,
  loading = false,
  size = 'regular',
  style,
  disabled,
  haptic = true,
  onPress,
  ...rest
}: ButtonProps) {
  const theme = useTheme();
  const palette = resolvePalette(variant, theme);
  const isDisabled = disabled === true || loading;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      onPress={(event) => {
        if (haptic) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        onPress?.(event);
      }}
      style={({ pressed }) => [
        styles.base,
        size === 'large' && styles.large,
        { backgroundColor: palette.background, borderColor: palette.border },
        pressed && !isDisabled && styles.pressed,
        isDisabled && styles.disabled,
        style,
      ]}
      {...rest}>
      {loading ? (
        <ActivityIndicator size="small" color={palette.text} />
      ) : (
        <View style={styles.content}>
          {icon ? <Icon name={icon} size={size === 'large' ? 20 : 17} tintColor={palette.text} /> : null}
          <ThemedText type={size === 'large' ? 'default' : 'smallBold'} style={[styles.label, { color: palette.text }]}>
            {label}
          </ThemedText>
        </View>
      )}
    </Pressable>
  );
}

export type IconButtonProps = Omit<PressableProps, 'children' | 'style'> & {
  name: IconName;
  size?: number;
  tintColor?: string;
  /** `filled` gets a tinted circular background. */
  appeareance?: 'plain' | 'tinted' | 'filled';
  style?: ViewStyle;
};

export function IconButton({
  name,
  size = 20,
  tintColor,
  appeareance = 'plain',
  style,
  onPress,
  disabled,
  ...rest
}: IconButtonProps) {
  const theme = useTheme();
  const background =
    appeareance === 'filled' ? theme.accentSoft : appeareance === 'tinted' ? theme.backgroundElement : 'transparent';

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled === true }}
      disabled={disabled}
      hitSlop={8}
      onPress={(event) => {
        void Haptics.selectionAsync();
        onPress?.(event);
      }}
      style={({ pressed }) => [
        styles.iconButton,
        { backgroundColor: background },
        pressed && styles.pressed,
        disabled === true && styles.disabled,
        style,
      ]}
      {...rest}>
      <Icon name={name} size={size} tintColor={tintColor ?? theme.textSecondary} />
    </Pressable>
  );
}

function resolvePalette(variant: ButtonVariant, theme: ReturnType<typeof useTheme>) {
  switch (variant) {
    case 'secondary':
      return { background: theme.backgroundElement, text: theme.text, border: 'transparent' };
    case 'ghost':
      return { background: 'transparent', text: theme.accent, border: 'transparent' };
    case 'danger':
      return { background: theme.dangerSoft, text: theme.danger, border: 'transparent' };
    case 'primary':
    default:
      return { background: theme.accent, text: theme.accentText, border: 'transparent' };
  }
}

const styles = StyleSheet.create({
  base: {
    borderRadius: Radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two + 2,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
  },
  large: {
    paddingVertical: Spacing.three - 2,
    minHeight: 54,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  label: {
    letterSpacing: 0.1,
  },
  pressed: {
    opacity: 0.82,
    transform: [{ scale: 0.985 }],
  },
  disabled: {
    opacity: 0.45,
  },
  iconButton: {
    width: 38,
    height: 38,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
