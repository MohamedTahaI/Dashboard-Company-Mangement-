import { Link, Stack } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/src/components/ui';
import { palette, space } from '@/src/theme';

export default function NotFoundScreen() {
  return (
    <>
      <Stack.Screen options={{ title: 'الصفحة غير موجودة' }} />
      <View style={styles.container}>
        <AppText size={22} weight="bold">هذه الصفحة غير موجودة.</AppText>

        <Link href="/(tabs)" style={styles.link}>
          <AppText color={palette.primary} weight="semi">العودة إلى الرئيسية</AppText>
        </Link>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.lg, backgroundColor: palette.background, gap: 12 },
  link: { marginTop: 10, paddingVertical: 13, paddingHorizontal: 20, backgroundColor: palette.mintSoft, borderRadius: 999 },
});
