import { Tabs, router } from 'expo-router';
import { useEffect, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../../lib/auth';
import { theme } from '../../lib/theme';

type IconName = keyof typeof Ionicons.glyphMap;

function tabIcon(active: IconName, inactive: IconName) {
  return ({ color, focused }: { color: string; focused: boolean }) => (
    <View style={t.iconWrap}>
      {/* Schmaler Strich über dem aktiven Reiter statt Farbe */}
      <View style={[t.marker, focused && t.markerOn]} />
      <Ionicons name={focused ? active : inactive} size={22} color={color} />
    </View>
  );
}

export default function TabsLayout() {
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (!data.session) { router.replace('/(auth)/login'); return; }
      setChecked(true);
    });
  }, []);

  if (!checked) return null;

  return (
    <View style={{ flex: 1, backgroundColor: theme.bg.base }}>
      <Tabs
        screenOptions={{
          headerShown: false,
          sceneStyle: { backgroundColor: theme.bg.base },
          tabBarStyle: {
            backgroundColor: theme.bg.base,
            borderTopColor: theme.border.default,
            borderTopWidth: StyleSheet.hairlineWidth,
            elevation: 0,
          },
          tabBarHideOnKeyboard: true,
          tabBarActiveTintColor: theme.text.primary,
          tabBarInactiveTintColor: theme.text.muted,
          tabBarLabelStyle: { fontFamily: theme.family.displayMedium, fontSize: 10.5, marginTop: 1, letterSpacing: 0 },
        }}
      >
        <Tabs.Screen name="index" options={{ title: 'Start', tabBarIcon: tabIcon('home', 'home-outline') }} />
        <Tabs.Screen name="news" options={{ title: 'News', tabBarIcon: tabIcon('newspaper', 'newspaper-outline') }} />
        <Tabs.Screen name="portfolio" options={{ title: 'Depot', tabBarIcon: tabIcon('pie-chart', 'pie-chart-outline') }} />
        <Tabs.Screen name="investors" options={{ title: 'Investoren', tabBarIcon: tabIcon('people', 'people-outline') }} />
        {/* Ohne eigenen Reiter, erreichbar über das Seitenmenü */}
        <Tabs.Screen name="watchlist" options={{ href: null }} />
        <Tabs.Screen name="screener" options={{ href: null }} />
        <Tabs.Screen name="ai" options={{ href: null }} />
        <Tabs.Screen name="profile" options={{ href: null }} />
        <Tabs.Screen name="calendar" options={{ href: null }} />
      </Tabs>
    </View>
  );
}

const t = StyleSheet.create({
  iconWrap: { alignItems: 'center', justifyContent: 'center', paddingTop: 4 },
  marker: { position: 'absolute', top: -5, width: 18, height: 2, borderRadius: 1, backgroundColor: 'transparent' },
  markerOn: { backgroundColor: theme.text.primary },
});
