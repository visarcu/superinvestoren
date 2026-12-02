import { useEffect } from 'react';
import { Stack, router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import * as Notifications from 'expo-notifications';
import { supabase } from '../lib/auth';
import { registerForPushNotifications } from '../lib/pushNotifications';
import { initErrorReporting, setErrorUser } from '../lib/errorReporting';
import ErrorBoundary from '../components/ErrorBoundary';
import { theme } from '../lib/theme';
import '../global.css';

// Muss vor dem ersten Render laufen, damit auch früh auftretende Fehler
// erfasst werden.
initErrorReporting();

// Startbild stehen lassen, bis die Schriften da sind. Sonst springt der Text
// beim ersten Bild von der Systemschrift auf Instrument Sans um.
SplashScreen.preventAutoHideAsync().catch(() => {});

// Kopfzeile der Unterseiten: gleiche Fläche wie die Seite, Titel in Instrument Sans
const stackHeader = {
  headerShown: true,
  headerStyle: { backgroundColor: theme.bg.base },
  headerShadowVisible: false,
  headerTintColor: theme.text.primary,
  headerTitleStyle: { fontFamily: theme.family.display, fontSize: 16, color: theme.text.primary },
  headerBackTitle: '',
  headerBackButtonDisplayMode: 'minimal' as const,
};

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    'InstrumentSans-Medium': require('../assets/fonts/InstrumentSans-Medium.ttf'),
    'InstrumentSans-SemiBold': require('../assets/fonts/InstrumentSans-SemiBold.ttf'),
    'InstrumentSans-Bold': require('../assets/fonts/InstrumentSans-Bold.ttf'),
    'JetBrainsMono-Regular': require('../assets/fonts/JetBrainsMono-Regular.ttf'),
    'JetBrainsMono-Medium': require('../assets/fonts/JetBrainsMono-Medium.ttf'),
    'JetBrainsMono-SemiBold': require('../assets/fonts/JetBrainsMono-SemiBold.ttf'),
    'JetBrainsMono-Bold': require('../assets/fonts/JetBrainsMono-Bold.ttf'),
  });

  // Ein Ladefehler der Schriften darf die App nicht blockieren: dann greift
  // die Systemschrift.
  const ready = fontsLoaded || !!fontError;

  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);

  useEffect(() => {
    // Register for push notifications once user is authenticated
    supabase.auth.getSession().then(({ data }) => {
      setErrorUser(data.session?.user.id ?? null);
      if (data.session) {
        registerForPushNotifications();
      }
    });

    // Re-register after login
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      setErrorUser(session?.user.id ?? null);
      if (event === 'SIGNED_IN') {
        registerForPushNotifications();
      }
    });

    // Deep link: navigate when user taps a notification
    const notifSub = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data as any;
      if (data?.screen === 'stock' && data?.ticker) {
        const tab = data?.tab ? `?tab=${data.tab}` : '';
        router.push(`/stock/${data.ticker}${tab}`);
      } else if (data?.screen === 'investor' && data?.slug) {
        router.push(`/investor/${data.slug}`);
      } else if (data?.screen === 'portfolio') {
        router.push('/(tabs)/portfolio');
      }
    });

    return () => {
      subscription.unsubscribe();
      notifSub.remove();
    };
  }, []);

  if (!ready) return null;

  return (
    <ErrorBoundary>
      <StatusBar style="light" backgroundColor={theme.bg.base} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.bg.base } }}>
        <Stack.Screen name="(auth)/login" />
        <Stack.Screen name="(auth)/signup" />
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="stock/[ticker]" options={stackHeader} />
        <Stack.Screen name="investor/[slug]" options={stackHeader} />
        <Stack.Screen name="notification-settings" options={stackHeader} />
        <Stack.Screen name="add-transaction" options={{ ...stackHeader, title: 'Transaktion hinzufügen' }} />
        <Stack.Screen name="depots/index" options={{ ...stackHeader, title: 'Meine Depots' }} />
        <Stack.Screen name="depots/neu" options={{ ...stackHeader, title: 'Neues Depot' }} />
        <Stack.Screen name="depots/[id]/edit" options={{ ...stackHeader, title: 'Depot bearbeiten' }} />
      </Stack>
    </ErrorBoundary>
  );
}
