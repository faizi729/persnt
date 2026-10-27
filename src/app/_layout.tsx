import { DarkTheme, DefaultTheme, Stack, ThemeProvider, router, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { useColorScheme, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { BannerHost } from '@/components/ui/banner-host';
import { useTheme } from '@/hooks/use-theme';
import { AppProvider } from '@/providers/app-provider';
import { useApp } from '@/providers/app-context';
import { AuthProvider } from '@/providers/auth-provider';
import { useAuth } from '@/providers/auth-context';

SplashScreen.preventAutoHideAsync().catch(() => undefined);

export default function RootLayout() {
  return (
    <AuthProvider>
      <AppProvider>
        <RootNavigator />
      </AppProvider>
    </AuthProvider>
  );
}

function RootNavigator() {
  const colorScheme = useColorScheme();
  const theme = useTheme();
  const { ready, bootError, settings, notificationIntent, clearNotificationIntent, showBanner } = useApp();
  const { status } = useAuth();
  const segments = useSegments();

  // Nothing is shown until the database is open *and* we know whether someone is
  // signed in, so the user never sees the tabs flash before the sign-in screen.
  const booted = ready && status !== 'loading';
  const onLoginScreen = segments[0] === 'login';

  useEffect(() => {
    if (!booted) return;
    SplashScreen.hideAsync().catch(() => undefined);
  }, [booted]);

  useEffect(() => {
    if (bootError) showBanner(bootError, 'danger');
  }, [bootError, showBanner]);

  // The one navigation rule in the app: no session means the sign-in screen.
  useEffect(() => {
    if (status === 'loading') return;

    if (status === 'signedOut' && !onLoginScreen) router.replace('/login');
    else if (status === 'signedIn' && onLoginScreen) router.replace('/(tabs)');
  }, [status, onLoginScreen]);

  // First run: ask for the three permissions the product depends on.
  useEffect(() => {
    if (!booted || status !== 'signedIn' || settings.onboardingComplete) return;
    router.push('/onboarding');
  }, [booted, status, settings.onboardingComplete]);

  // A tapped notification or an action button can ask for a specific task.
  useEffect(() => {
    if (!booted || status !== 'signedIn' || !notificationIntent) return;

    if (notificationIntent.taskId) router.push(`/task/${notificationIntent.taskId}`);
    else router.push('/(tabs)/updates');

    clearNotificationIntent();
  }, [booted, status, notificationIntent, clearNotificationIntent]);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      {/* Without this provider `useSafeAreaInsets()` resolves to 0 and every
          screen draws under the status bar. */}
      <SafeAreaProvider>
        <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
          <StatusBar style={colorScheme === 'dark' ? 'light' : 'dark'} />
          <View style={{ flex: 1, backgroundColor: theme.background }}>
            <Stack
              screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: theme.background },
              }}>
              <Stack.Screen name="(tabs)" />
              <Stack.Screen name="login" options={{ animation: 'fade' }} />
              <Stack.Screen name="capture" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
              <Stack.Screen name="task/[id]" options={{ animation: 'slide_from_right' }} />
              <Stack.Screen name="onboarding" options={{ presentation: 'modal', animation: 'fade' }} />
            </Stack>
            <BannerHost />
          </View>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
