import { useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useLocalSearchParams, Stack, router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import ErrorState from '../components/ErrorState';
import { LoadingBlock } from '../components/ui/QuarterMark';
import { IconButton, EmptyState } from '../components/ui/Controls';
import { theme, type } from '../lib/theme';

/** "https://www.reuters.com/markets/…" wird zu "reuters.com" */
function hostOf(url: string): string {
  const m = url.match(/^https?:\/\/(?:www\.)?([^/?#]+)/i);
  return m ? m[1].toLowerCase() : '';
}

export default function NewsArticleScreen() {
  const { url, title } = useLocalSearchParams<{ url: string; title?: string }>();
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<Error | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  // Nur Web-Adressen laden. Der Parameter kommt aus der Navigation und könnte
  // über einen Link von außen auch etwas anderes enthalten.
  const articleUrl = typeof url === 'string' && /^https?:\/\//i.test(url) ? url : null;
  const host = articleUrl ? hostOf(articleUrl) : '';

  function goBack() {
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)/news');
  }

  return (
    <SafeAreaView style={s.container} edges={['top', 'bottom']}>
      {/* Eigene Kopfzeile: die Seite ist im Stack ohne native Kopfzeile angemeldet */}
      <Stack.Screen options={{ headerShown: false }} />

      <View style={s.bar}>
        <IconButton icon="chevron-back" label="Zurück" onPress={goBack} />
        <View style={s.barText}>
          <Text style={s.barTitle} numberOfLines={1}>{title || 'Artikel'}</Text>
          {host ? <Text style={s.barHost} numberOfLines={1}>{host}</Text> : null}
        </View>
      </View>

      <View style={s.body}>
        {!articleUrl ? (
          <EmptyState
            title="Artikel nicht gefunden"
            text="Zu dieser Meldung fehlt die Adresse des Artikels."
            action="Zurück"
            onAction={goBack}
          />
        ) : failure ? (
          <ErrorState
            error={failure}
            onRetry={() => { setFailure(null); setLoading(true); setReloadKey(k => k + 1); }}
          />
        ) : (
          <>
            <WebView
              // expo-router dekodiert Query-Parameter bereits; ein zweites
              // decodeURIComponent zerlegt URLs mit literalem % oder +.
              key={reloadKey}
              source={{ uri: articleUrl }}
              // Weiterleitungen melden ein vorzeitiges Ende: jede neue Navigation
              // zeigt die Ladeanzeige wieder, bis die Seite wirklich steht.
              onLoadStart={() => setLoading(true)}
              onLoadEnd={() => setLoading(false)}
              onError={e => { setLoading(false); setFailure(new Error(e.nativeEvent.description || 'Artikel konnte nicht geladen werden')); }}
              onHttpError={e => { setLoading(false); setFailure(new Error(`HTTP ${e.nativeEvent.statusCode}`)); }}
              style={s.webview}
              allowsBackForwardNavigationGestures
              startInLoadingState={false}
            />
            {loading ? (
              <View style={s.loader}>
                <LoadingBlock label="Artikel wird geladen" />
              </View>
            ) : null}
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.bg.base },

  bar: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    paddingHorizontal: theme.space.lg, paddingTop: theme.space.sm, paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.border.default,
  },
  barText: { flex: 1, minWidth: 0, gap: 2 },
  barTitle: { ...type.h3 },
  barHost: { ...type.meta },

  body: { flex: 1 },
  webview: { flex: 1, backgroundColor: theme.bg.base },
  loader: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.bg.base },
});
