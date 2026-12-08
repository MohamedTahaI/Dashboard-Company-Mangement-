import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Archive, ChevronLeft, FileBarChart2, Handshake, Settings2, ShieldCheck } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, SurfaceCard, pageStyles } from '@/src/components/ui';
import { getSettings } from '@/src/data/repository';
import { palette, radius, space, type } from '@/src/theme';

const links = [
  { title: 'المصادر والعمولات', subtitle: 'المندوبون والوسطاء ومستحقاتهم', route: '/sources', icon: Handshake, tone: palette.mintSoft },
  { title: 'التقارير', subtitle: 'ملخص الإيرادات والتكاليف والأرباح', route: '/reports', icon: FileBarChart2, tone: '#F8F0DE' },
  { title: 'الإعدادات', subtitle: 'أساس الحساب وطرق الدفع والنسخ الاحتياطي', route: '/settings', icon: Settings2, tone: '#E8EDF4' },
] as const;

export default function MoreScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [agencyName, setAgencyName] = useState('');
  useEffect(() => {
    void getSettings()
      .then((settings) => {
        if (typeof settings.agency_name === 'string') setAgencyName(settings.agency_name);
      })
      .catch((error: unknown) => {
        setAgencyName(error instanceof Error ? 'تعذر تحميل بيانات المكتب' : '');
      });
  }, []);
  return (
    <View style={[pageStyles.page, { paddingTop: Math.max(insets.top, space.md) }]}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.header}><AppText size={type.title} weight="bold">المزيد</AppText><AppText size={type.caption} color={palette.muted}>إدارة تفاصيل عملك</AppText></View>
        <SurfaceCard style={styles.profile}>
          <View style={styles.logo}><Archive size={23} color="#FFFFFF" /></View>
          <View style={{ flex: 1 }}><AppText size={18} weight="bold">{agencyName || 'إدارة الحجوزات'}</AppText><AppText size={12} color={palette.muted}>إدارة حجوزاتك بكل بساطة</AppText></View>
          <View style={styles.privacy}><ShieldCheck size={15} color={palette.positive} /><AppText size={10} color={palette.positive} weight="semi">بياناتك على جهازك</AppText></View>
        </SurfaceCard>
        <View style={styles.group}>
          {links.map(({ title, subtitle, route, icon: Icon, tone }) => (
            <Pressable key={route} onPress={() => router.push(route)} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
              <View style={[styles.icon, { backgroundColor: tone }]}><Icon size={20} color={palette.primary} /></View>
              <View style={styles.copy}><AppText weight="semi">{title}</AppText><AppText size={11} color={palette.muted}>{subtitle}</AppText></View>
              <ChevronLeft size={18} color={palette.muted} />
            </Pressable>
          ))}
        </View>
        <AppText size={11} color={palette.muted} style={styles.note}>يعمل التطبيق دون اتصال. تُحفظ البيانات محلياً على هذا الجهاز.</AppText>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.md, paddingBottom: 120, gap: space.md },
  header: { gap: 1, marginBottom: 4 },
  profile: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  logo: { width: 48, height: 48, borderRadius: 16, backgroundColor: palette.forest, alignItems: 'center', justifyContent: 'center' },
  privacy: { backgroundColor: palette.mintSoft, borderRadius: radius.pill, flexDirection: 'row', gap: 4, alignItems: 'center', paddingHorizontal: 9, paddingVertical: 6 },
  group: { backgroundColor: palette.surface, borderRadius: radius.card, paddingHorizontal: 14 },
  row: { minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: 11, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: palette.border },
  icon: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, gap: 2 },
  note: { textAlign: 'center', marginTop: space.sm, lineHeight: 20 },
  pressed: { opacity: 0.78 },
});
