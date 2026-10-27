import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Screen, ScreenHeader } from '@/components/ui/screen';
import { Surface } from '@/components/ui/surface';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/providers/auth-context';
import { describeError } from '@/services/api/client';

type Mode = 'signIn' | 'signUp';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MIN_PASSWORD = 8;

/**
 * Sign in, or create an account with the same two fields.
 *
 * There is nothing to recover here — no reset email, no verification link — and
 * that is honest rather than lazy: the tasks live in the phone's database, so the
 * account is only a name attached to AI requests. Losing the password costs a new
 * account, never a task.
 */
export default function LoginScreen() {
  const { signIn, signUp } = useAuth();
  const theme = useTheme();

  const [mode, setMode] = useState<Mode>('signIn');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const trimmedEmail = email.trim();
  const emailLooksRight = EMAIL_PATTERN.test(trimmedEmail);
  const canSubmit = emailLooksRight && password.length >= MIN_PASSWORD && !busy;
  const isSignIn = mode === 'signIn';

  const submit = async () => {
    if (busy) return;

    if (!emailLooksRight) {
      setError('Enter a valid email address.');
      return;
    }
    if (password.length < MIN_PASSWORD) {
      setError(`Use at least ${MIN_PASSWORD} characters for your password.`);
      return;
    }

    setBusy(true);
    setError(null);
    try {
      if (isSignIn) await signIn(trimmedEmail, password);
      else await signUp(trimmedEmail, password);
      // No navigation here on purpose: the root layout watches `status` and
      // swaps to the tabs the moment the session is saved.
    } catch (caught) {
      setError(describeError(caught));
    } finally {
      setBusy(false);
    }
  };

  const switchMode = () => {
    setMode(isSignIn ? 'signUp' : 'signIn');
    setError(null);
  };

  return (
    <Screen>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.container}>
          <ScreenHeader
            eyebrow="plans"
            title={isSignIn ? 'Welcome back' : 'Create your account'}
            subtitle="Your tasks stay on this phone. The account only signs your requests to the AI."
          />

          <Surface style={styles.card}>
            <View style={styles.field}>
              <ThemedText type="label" themeColor="textTertiary">
                Email
              </ThemedText>
              <TextInput
                value={email}
                onChangeText={(value) => {
                  setEmail(value);
                  setError(null);
                }}
                placeholder="you@example.com"
                placeholderTextColor={theme.textTertiary}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="email"
                textContentType="username"
                keyboardType="email-address"
                inputMode="email"
                returnKeyType="next"
                editable={!busy}
                style={[styles.input, { color: theme.text, backgroundColor: theme.background, borderColor: theme.border }]}
              />
            </View>

            <View style={styles.field}>
              <ThemedText type="label" themeColor="textTertiary">
                Password
              </ThemedText>
              <TextInput
                value={password}
                onChangeText={(value) => {
                  setPassword(value);
                  setError(null);
                }}
                placeholder={`At least ${MIN_PASSWORD} characters`}
                placeholderTextColor={theme.textTertiary}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete={isSignIn ? 'current-password' : 'new-password'}
                textContentType={isSignIn ? 'password' : 'newPassword'}
                secureTextEntry
                returnKeyType="go"
                editable={!busy}
                onSubmitEditing={() => void submit()}
                style={[styles.input, { color: theme.text, backgroundColor: theme.background, borderColor: theme.border }]}
              />
            </View>

            {error ? (
              <View style={styles.errorRow}>
                <Icon name="warning" size={16} tintColor={theme.danger} />
                <ThemedText type="caption" themeColor="danger" style={styles.errorText}>
                  {error}
                </ThemedText>
              </View>
            ) : null}

            <Button
              label={isSignIn ? 'Sign in' : 'Create account'}
              size="large"
              loading={busy}
              disabled={!canSubmit}
              onPress={() => void submit()}
            />
          </Surface>

          <Button
            label={isSignIn ? 'New here? Create an account' : 'I already have an account'}
            variant="ghost"
            haptic={false}
            disabled={busy}
            onPress={switchMode}
          />

          <ThemedText type="caption" themeColor="textTertiary" style={styles.footnote}>
            You stay signed in on this device, so this screen appears once.
          </ThemedText>
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: Spacing.four,
  },
  card: {
    gap: Spacing.three,
  },
  field: {
    gap: Spacing.one,
  },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.medium,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + 4,
    fontSize: 16,
    minHeight: 48,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.one,
  },
  errorText: {
    flex: 1,
  },
  footnote: {
    textAlign: 'center',
  },
});
