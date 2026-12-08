import { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Building2, MapPin, Plus } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, SurfaceCard, pageStyles } from '@/src/components/ui';
import { HotelRow, listHotels } from '@/src/data/repository';
import { formatEgp } from '@/src/domain/money';
import { palette, radius, space, type } from '@/src/theme';

export default function HotelsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [hotels, setHotels] = useState<HotelRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [includeArchived, setIncludeArchived] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try { setHotels(await listHotels(includeArchived)); }
    catch (caught) { setError(caught instanceof Error ? caught.message : 'تعذر تحميل الفنادق.'); }
    finally { setLoading(false); }
  }, [includeArchived]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  return (
    <View style={[pageStyles.page, { paddingTop: Math.max(insets.top, space.md) }]}>
      <View style={styles.heading}>
        <View style={{ flex: 1 }}><AppText size={type.title} weight="bold">الفنادق</AppText><AppText size={type.caption} color={palette.muted}>متابعة الحسابات والتحويلات</AppText></View>
        <View style={styles.count}><AppText color={palette.primary} weight="bold">{hotels.length}</AppText></View>
        <Pressable onPress={() => setIncludeArchived((value) => !value)} style={styles.archiveToggle}>
          <AppText size={10} color={palette.primary} weight="semi">{includeArchived ? 'إخفاء المؤرشف' : 'المؤرشفة'}</AppText>
        </Pressable>
        <Pressable onPress={() => router.push('/hotel/new')} style={styles.addButton} accessibilityRole="button" accessibilityLabel="إضافة فندق"><Plus size={19} color="#FFFFFF" /></Pressable>
      </View>
      {error ? <AppText color={palette.negative} style={{ marginHorizontal: space.md }}>{error}</AppText> : null}
      {loading ? <ActivityIndicator color={palette.primary} style={{ marginTop: 40 }} /> : (
        <FlatList
          data={hotels}
          keyExtractor={(hotel) => hotel.id}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={<SurfaceCard style={styles.empty}><AppText weight="semi">لا توجد فنادق بعد</AppText><AppText color={palette.muted}>أنشئ فندقاً للبدء بإدارة الحجوزات.</AppText></SurfaceCard>}
          renderItem={({ item }) => (
            <Pressable onPress={() => router.push(`/hotels/${item.id}`)} style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
              <View style={styles.row}>
                <View style={styles.icon}><Building2 size={20} color={palette.primary} /></View>
                <View style={styles.copy}><AppText weight="bold">{item.name}</AppText><View style={styles.city}><MapPin size={12} color={palette.muted} /><AppText size={12} color={palette.muted}>{item.city || 'المدينة غير محددة'}</AppText></View></View>
                {item.archived ? <View style={styles.archivedPill}><AppText size={9} color={palette.negative} weight="semi">مؤرشف</AppText></View> : null}
                <View style={styles.balance}><AppText size={10} color={palette.muted}>الرصيد</AppText><AppText size={14} weight="bold" color={item.balance < 0 ? palette.positive : palette.text} style={styles.money}>{formatEgp(Math.abs(item.balance))}</AppText></View>
              </View>
              <View style={styles.divider} />
              <View style={styles.footer}>
                <AppText size={12} color={palette.muted}>{item.booking_count} حجوزات</AppText>
                <AppText size={12} color={palette.muted}>مبيعات {formatEgp(item.sales)}</AppText>
                <AppText size={12} color={item.balance < 0 ? palette.positive : palette.negative} weight="semi">{item.balance < 0 ? 'مستحق لنا' : 'مستحق للفندق'}</AppText>
              </View>
            </Pressable>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.md, marginBottom: space.md },
  count: { width: 36, height: 36, borderRadius: 13, backgroundColor: palette.mintSoft, alignItems: 'center', justifyContent: 'center' },
  archiveToggle: { minHeight: 34, justifyContent: 'center', paddingHorizontal: 9, backgroundColor: palette.mintSoft, borderRadius: radius.pill },
  addButton: { width: 40, height: 40, borderRadius: 14, backgroundColor: palette.primary, alignItems: 'center', justifyContent: 'center' },
  list: { padding: space.md, paddingBottom: 110, gap: 12 },
  card: { backgroundColor: palette.surface, borderRadius: radius.card, padding: 16, shadowColor: '#14231D', shadowOpacity: 0.04, shadowRadius: 12, elevation: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  icon: { width: 46, height: 46, borderRadius: 16, backgroundColor: palette.mintSoft, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, gap: 3 },
  archivedPill: { paddingHorizontal: 8, paddingVertical: 5, borderRadius: radius.pill, backgroundColor: '#F9E9E5' },
  city: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  balance: { alignItems: 'flex-end' },
  money: { writingDirection: 'ltr', textAlign: 'right', fontVariant: ['tabular-nums'] },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: palette.border, marginVertical: 12 },
  footer: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  empty: { alignItems: 'center', gap: 5, paddingVertical: space.xl },
  pressed: { opacity: 0.86, transform: [{ scale: 0.99 }] },
});
