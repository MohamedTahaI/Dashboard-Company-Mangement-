import { Cairo_400Regular, Cairo_600SemiBold, Cairo_700Bold, useFonts } from '@expo-google-fonts/cairo';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState } from 'react';
import { I18nManager, Text, useColorScheme, View } from 'react-native';
import 'react-native-reanimated';

import { initializeDatabase } from '@/src/data/database';
import { palette } from '@/src/theme';

export { ErrorBoundary } from 'expo-router';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Cairo_400Regular,
    Cairo_600SemiBold,
    Cairo_700Bold,
  });
  const colorScheme = useColorScheme();
  const [databaseReady, setDatabaseReady] = useState(false);
  const [databaseError, setDatabaseError] = useState<string | null>(null);

  useEffect(() => {
    I18nManager.allowRTL(true);
    if (!I18nManager.isRTL) I18nManager.forceRTL(true);
  }, []);

  useEffect(() => {
    if (fontError) throw fontError;
  }, [fontError]);

  useEffect(() => {
    void initializeDatabase()
      .then(async () => {
        setDatabaseReady(true);
        await SplashScreen.hideAsync();
      })
      .catch(async (error: unknown) => {
        setDatabaseError(error instanceof Error ? error.message : 'تعذر فتح قاعدة البيانات.');
        await SplashScreen.hideAsync();
      });
  }, []);

  if (!fontsLoaded) return null;
  if (databaseError) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: palette.background }}>
        <Text style={{ color: palette.negative, textAlign: 'center' }}>تعذر تهيئة التطبيق: {databaseError}</Text>
      </View>
    );
  }
  if (!databaseReady) return null;

  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <View style={{ flex: 1, backgroundColor: palette.background }}>
        <Stack screenOptions={{ contentStyle: { backgroundColor: palette.background } }}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="booking/new" options={{ presentation: 'modal', headerShown: false }} />
          <Stack.Screen name="booking/[id]" options={{ headerShown: false }} />
          <Stack.Screen name="hotel/new" options={{ presentation: 'modal', headerShown: false }} />
          <Stack.Screen name="hotels/[id]" options={{ headerShown: false }} />
          <Stack.Screen name="sources" options={{ headerShown: false }} />
          <Stack.Screen name="reports" options={{ headerShown: false }} />
          <Stack.Screen name="settings" options={{ headerShown: false }} />
        </Stack>
      </View>
    </ThemeProvider>
  );
}
