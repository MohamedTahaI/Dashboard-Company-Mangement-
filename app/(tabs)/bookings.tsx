import { useCallback, useEffect, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { CalendarDays, Search, SlidersHorizontal, UserRound } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, PrimaryButton, SurfaceCard, pageStyles } from '@/src/components/ui';
import { BookingRow, HotelRow, listBookings, listHotels } from '@/src/data/repository';
import { formatEgp } from '@/src/domain/money';
import { ar } from '@/src/i18n/ar';
import { palette, radius, space, type } from '@/src/theme';

type StatusFilter = 'all' | BookingRow['status'];
const statusOptions: { key: StatusFilter; label: string }[] = [
  { key: 'all', label: 'الكل' },
  { key: 'confirmed', label: 'مؤكد' },
  { key: 'completed', label: 'مكتمل' },
  { key: 'cancelled', label: 'ملغي' },
];

export default function BookingsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [rows, setRows] = useState<BookingRow[]>([]);
  const [hotels, setHotels] = useState<HotelRow[]>([]);
  const [status, setStatus] = useState<StatusFilter>('all');
  const [archivedOnly, setArchivedOnly] = useState(false);
  const [selectedHotel, setSelectedHotel] = useState('');
  const [currentMonthOnly, setCurrentMonthOnly] = useState(false);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search), 250);
    return () => clearTimeout(timer);
  }, [search]);

  useFocusEffect(useCallback(() => {
    let active = true;
    setLoading(true);
    setError(null);
    const now = new Date();
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    void Promise.all([
      listBookings(query, {
        status: status === 'all' ? undefined : status,
        archived: archivedOnly,
        hotelId: selectedHotel || undefined,
        month: currentMonthOnly ? month : undefined,
        page,
      }),
      listHotels(),
    ])
      .then(([result, hotelRows]) => {
        if (active) {
          setRows(result);
          setHotels(hotelRows);
        }
      })
      .catch((caught: unknown) => { if (active) setError(caught instanceof Error ? caught.message : ar.loadingError); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [query, status, archivedOnly, selectedHotel, currentMonthOnly, page]));

  const selectStatus = (nextStatus: StatusFilter) => {
    if (status === nextStatus && page === 0) return;
    setRows([]);
    setLoading(true);
    setStatus(nextStatus);
    setPage(0);
  };

  const selectHotel = (hotelId: string) => {
    if (selectedHotel === hotelId && page === 0) return;
    setRows([]);
    setLoading(true);
    setSelectedHotel(hotelId);
    setPage(0);
  };

  return (
    <View style={[pageStyles.page, { paddingTop: Math.max(insets.top, space.md) }]}>
      <View style={styles.heading}>
        <View><AppText size={type.title} weight="bold">{ar.bookings}</AppText><AppText size={type.caption} color={palette.muted}>تابع حجوزات العملاء ومدفوعاتهم</AppText></View>
        <View style={styles.countBadge}><AppText size={12} color={palette.primary} weight="bold">{rows.length}</AppText></View>
      </View>
      <View style={styles.searchBox}>
        <Search size={19} color={palette.muted} />
        <TextInput value={search} onChangeText={(value) => { setSearch(value); setPage(0); }} placeholder={ar.search} placeholderTextColor={palette.muted} style={styles.searchInput} returnKeyType="search" />
        <View style={styles.filterButton}><SlidersHorizontal size={17} color={palette.primary} /></View>
      </View>
      <ScrollView horizontal style={styles.chipScroll} showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {statusOptions.map((item) => (
          <Pressable key={item.key} onPress={() => selectStatus(item.key)} style={[styles.chip, status === item.key && styles.chipSelected]}>
            <AppText size={11} weight="semi" color={status === item.key ? '#FFFFFF' : palette.text}>{item.label}</AppText>
          </Pressable>
        ))}
        <Pressable onPress={() => { setRows([]); setLoading(true); setArchivedOnly((value) => !value); setPage(0); }} style={[styles.chip, archivedOnly && styles.chipSelected]}>
          <AppText size={11} weight="semi" color={archivedOnly ? '#FFFFFF' : palette.text}>{archivedOnly ? 'المؤرشفة' : 'الأرشيف'}</AppText>
        </Pressable>
        <Pressable onPress={() => { setRows([]); setLoading(true); setCurrentMonthOnly((value) => !value); setPage(0); }} style={[styles.chip, currentMonthOnly && styles.chipSelected]}>
          <CalendarDays size={13} color={currentMonthOnly ? '#FFFFFF' : palette.primary} />
          <AppText size={11} weight="semi" color={currentMonthOnly ? '#FFFFFF' : palette.text}>هذا الشهر</AppText>
        </Pressable>
      </ScrollView>
      {hotels.length > 0 ? (
        <ScrollView horizontal style={styles.chipScroll} showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          <Pressable onPress={() => selectHotel('')} style={[styles.hotelChip, !selectedHotel && styles.hotelChipSelected]}><AppText size={11} color={!selectedHotel ? '#FFFFFF' : palette.text}>كل الفنادق</AppText></Pressable>
          {hotels.map((hotel) => (
            <Pressable key={hotel.id} onPress={() => selectHotel(hotel.id)} style={[styles.hotelChip, selectedHotel === hotel.id && styles.hotelChipSelected]}>
              <AppText size={11} color={selectedHotel === hotel.id ? '#FFFFFF' : palette.text}>{hotel.name}</AppText>
            </Pressable>
          ))}
        </ScrollView>
      ) : undefined}
      {error ? <AppText color={palette.negative}>{ar.loadingError}: {error}</AppText> : null}
      <FlatList
          data={rows}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
          ListFooterComponent={rows.length >= 50 || page > 0 ? (
            <View style={styles.pagination}>
              {page > 0 ? <Pressable onPress={() => setPage((value) => Math.max(0, value - 1))} style={styles.pageButton}><AppText size={12} color={palette.primary} weight="semi">السابق</AppText></Pressable> : <View />}
              {rows.length === 50 ? <Pressable onPress={() => setPage((value) => value + 1)} style={styles.pageButton}><AppText size={12} color={palette.primary} weight="semi">المزيد</AppText></Pressable> : <View />}
            </View>
          ) : undefined}
          ListEmptyComponent={loading ? (
            <ActivityIndicator color={palette.primary} style={{ marginTop: 40 }} />
          ) : search ? (
            <SurfaceCard style={styles.empty}>
              <AppText weight="semi">{ar.noResults}</AppText>
              <AppText color={palette.muted} size={type.caption}>جرّب البحث باسم أو رقم مختلف.</AppText>
            </SurfaceCard>
          ) : (
            <SurfaceCard style={styles.empty}>
              <AppText weight="semi">{archivedOnly ? 'لا توجد حجوزات مؤرشفة' : ar.emptyTitle}</AppText>
              <AppText color={palette.muted} size={type.caption}>{archivedOnly ? 'ستظهر الحجوزات المؤرشفة هنا.' : ar.emptyDescription}</AppText>
              {!archivedOnly ? <PrimaryButton title={ar.addFirstBooking} onPress={() => router.push('/booking/new')} style={styles.emptyAction} /> : null}
            </SurfaceCard>
          )}
          renderItem={({ item }) => (
            <Pressable onPress={() => router.push(`/booking/${item.id}`)} style={({ pressed }) => [styles.bookingCard, pressed && styles.pressed]}>
              <View style={styles.bookingHeader}>
                <View style={styles.avatar}><UserRound size={18} color={palette.primary} /></View>
                <View style={styles.bookingCopy}>
                  <AppText weight="bold">{item.client_name}</AppText>
                  <AppText size={12} color={palette.muted}>{item.hotel_name} · الوصول {item.arrival_date}</AppText>
                </View>
                <View style={[styles.statusPill, (item.status === 'cancelled' || item.archived === 1) && styles.cancelledPill]}>
                  <AppText size={10} weight="semi" color={(item.status === 'cancelled' || item.archived === 1) ? palette.negative : palette.positive}>
                    {item.archived === 1 ? 'مؤرشف' : item.status === 'cancelled' ? 'ملغي' : item.status === 'completed' ? 'مكتمل' : 'مؤكد'}
                  </AppText>
                </View>
              </View>
              <View style={styles.bookingFooter}>
                <View><AppText size={11} color={palette.muted}>{ar.total}</AppText><AppText size={13} weight="semi" style={styles.money}>{formatEgp(item.total_price)}</AppText></View>
                <View><AppText size={11} color={palette.muted}>{ar.paid}</AppText><AppText size={13} weight="semi" style={styles.money}>{formatEgp(item.paid)}</AppText></View>
                <View style={{ alignItems: 'flex-end' }}><AppText size={11} color={palette.muted}>{ar.balance}</AppText><AppText size={13} weight="bold" color={item.balance > 0 ? palette.negative : palette.positive} style={styles.money}>{formatEgp(item.balance)}</AppText></View>
              </View>
            </Pressable>
          )}
        />
    </View>
  );
}

const styles = StyleSheet.create({
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.md, marginBottom: space.md },
  countBadge: { backgroundColor: palette.mintSoft, borderRadius: radius.pill, paddingHorizontal: 13, paddingVertical: 6 },
  searchBox: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 9, backgroundColor: palette.surface, borderRadius: radius.input, marginHorizontal: space.md, paddingHorizontal: 14, borderWidth: 1, borderColor: palette.border },
  searchInput: { flex: 1, fontFamily: 'Cairo_400Regular', fontSize: 14, textAlign: 'right', color: palette.text, paddingVertical: 8 },
  filterButton: { width: 36, height: 36, borderRadius: 12, backgroundColor: palette.mintSoft, alignItems: 'center', justifyContent: 'center' },
  chipScroll: { height: 52, flexGrow: 0, flexShrink: 0 },
  chips: { paddingHorizontal: space.md, gap: 7, paddingVertical: 9, alignItems: 'center' },
  chip: { minHeight: 34, borderRadius: radius.pill, backgroundColor: palette.surface, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 },
  chipSelected: { backgroundColor: palette.primary },
  hotelChip: { minHeight: 31, borderRadius: radius.pill, backgroundColor: palette.mintSoft, paddingHorizontal: 12, justifyContent: 'center' },
  hotelChipSelected: { backgroundColor: palette.forest },
  list: { padding: space.md, paddingBottom: 110, gap: 11 },
  bookingCard: { backgroundColor: palette.surface, borderRadius: radius.card, padding: 14, minHeight: 136, justifyContent: 'space-between', shadowColor: '#14231D', shadowOpacity: 0.035, shadowRadius: 11, elevation: 1 },
  bookingHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  avatar: { width: 40, height: 40, borderRadius: 14, backgroundColor: palette.mintSoft, alignItems: 'center', justifyContent: 'center' },
  bookingCopy: { flex: 1, gap: 2 },
  statusPill: { backgroundColor: palette.mintSoft, borderRadius: radius.pill, paddingHorizontal: 9, paddingVertical: 5 },
  cancelledPill: { backgroundColor: '#F9E9E5' },
  bookingFooter: { flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.border, paddingTop: 9, marginTop: 9 },
  money: { writingDirection: 'ltr', textAlign: 'right', fontVariant: ['tabular-nums'] },
  empty: { alignItems: 'center', paddingVertical: space.xl, gap: 5 },
  emptyAction: { marginTop: 10, alignSelf: 'stretch' },
  pressed: { opacity: 0.85, transform: [{ scale: 0.99 }] },
  pagination: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 10 },
  pageButton: { minHeight: 40, minWidth: 75, borderRadius: radius.pill, backgroundColor: palette.mintSoft, alignItems: 'center', justifyContent: 'center' },
});
