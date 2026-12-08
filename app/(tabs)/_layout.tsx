import { Tabs, useRouter } from 'expo-router';
import { Building2, ClipboardList, House, Menu, Plus } from 'lucide-react-native';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ar } from '@/src/i18n/ar';
import { palette } from '@/src/theme';

export default function TabLayout() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const centerX = width / 2;
  const notchRadius = 36;
  const notchDepth = 36;
  const notchPath = [
    `M0 0 H${centerX - notchRadius}`,
    `C${centerX - notchRadius} ${notchDepth * 0.5523} ${centerX - notchRadius * 0.5523} ${notchDepth} ${centerX} ${notchDepth}`,
    `C${centerX + notchRadius * 0.5523} ${notchDepth} ${centerX + notchRadius} ${notchDepth * 0.5523} ${centerX + notchRadius} 0`,
    `H${width} V78 H0 Z`,
  ].join(' ');
  const barTopBorder = `M0 0 H${centerX - notchRadius} M${centerX + notchRadius} 0 H${width}`;

  return (
    <View style={styles.container}>
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: palette.primary,
          tabBarInactiveTintColor: palette.muted,
          tabBarLabelStyle: { fontFamily: 'Cairo_600SemiBold', fontSize: 10, marginTop: 1 },
          tabBarStyle: { ...styles.tabBar, bottom: insets.bottom },
          tabBarBackground: () => (
            <Svg
              pointerEvents="none"
              width={width}
              height={78}
              viewBox={`0 0 ${width} 78`}
              style={StyleSheet.absoluteFill}
            >
              <Path d={notchPath} fill="#FFFFFF" />
              <Path d={barTopBorder} fill="none" stroke="#E8EAE5" strokeWidth={StyleSheet.hairlineWidth} />
            </Svg>
          ),
          tabBarHideOnKeyboard: true,
        }}
      >
        <Tabs.Screen name="index" options={{ title: ar.home, tabBarIcon: ({ color }) => <House size={21} color={color} /> }} />
        <Tabs.Screen name="bookings" options={{ title: ar.bookings, tabBarIcon: ({ color }) => <ClipboardList size={21} color={color} /> }} />
        <Tabs.Screen
          name="new"
          options={{
            title: '',
            tabBarLabel: () => null,
            tabBarAccessibilityLabel: 'إضافة حجز جديد',
            tabBarButton: (props) => (
              <Pressable
                accessibilityRole="button"
                accessibilityState={props.accessibilityState}
                accessibilityLabel={props.accessibilityLabel ?? 'إضافة حجز جديد'}
                onLongPress={props.onLongPress}
                onPress={() => router.push('/booking/new')}
                style={props.style}
                testID={props.testID}
              >
                {props.children}
              </Pressable>
            ),
            tabBarIcon: () => (
              <View style={styles.addButton}>
                <Plus size={27} color="#FFFFFF" strokeWidth={2.5} />
              </View>
            ),
          }}
        />
        <Tabs.Screen name="hotels" options={{ title: ar.hotels, tabBarIcon: ({ color }) => <Building2 size={21} color={color} /> }} />
        <Tabs.Screen name="more" options={{ title: ar.more, tabBarIcon: ({ color }) => <Menu size={21} color={color} /> }} />
      </Tabs>
      <View pointerEvents="none" style={[styles.systemBarBackground, { height: insets.bottom }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: palette.background },
  systemBarBackground: { position: 'absolute', bottom: 0, left: 0, right: 0, backgroundColor: palette.background },
  tabBar: {
    position: 'absolute',
    height: 78,
    backgroundColor: 'transparent',
    borderTopWidth: 0,
    paddingTop: 8,
    paddingBottom: 12,
    elevation: 0,
    overflow: 'visible',
  },
  addButton: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: palette.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -23,
    transform: [{ translateY: -14 }],
  },
});
