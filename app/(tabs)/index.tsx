import { useCallback, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowDownLeft, ArrowUpLeft, Bell, Building2, CalendarDays, ChevronLeft, ChevronRight, CircleDollarSign, ClipboardList, WalletCards } from 'lucide-react-native';

import { AppText, EmptyState, SectionHeading, SurfaceCard } from '@/src/components/ui';
import { formatEgp } from '@/src/domain/money';
import { shiftMonth } from '@/src/domain/dates';
import { ar } from '@/src/i18n/ar';
import { DashboardSummary, getDashboardSummary } from '@/src/data/repository';
import { palette, radius, space, type } from '@/src/theme';

const monthNames = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const currentMonthKey = (): string => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};
const monthLabel = (month: string): string => {
  const [year, value] = month.split('-');
  return `${monthNames[Number(value) - 1]} ${year}`;
};

function MetricTile({ title, amount, icon, tone, count }: {
  title: string;
  amount: number;
  icon: React.ReactNode;
  tone?: string;
  count?: boolean;
}) {
  return (
    <SurfaceCard style={styles.metricTile}>
      <View style={[styles.metricIcon, { backgroundColor: tone ?? palette.mintSoft }]}>{icon}</View>
      <AppText size={type.caption} color={palette.muted}>{title}</AppText>
      <AppText size={16} weight="bold" style={count ? undefined : styles.money}>{count ? amount : formatEgp(amount)}</AppText>
    </SurfaceCard>
  );
}

export default function DashboardScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [month, setMonth] = useState(currentMonthKey);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      setSummary(await getDashboardSummary(month));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : ar.loadingError);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [month]);

  const refreshToCurrentMonth = useCallback(() => {
    const currentMonth = currentMonthKey();
    if (month === currentMonth) {
      void load(true);
      return;
    }
    setRefreshing(true);
    setMonth(currentMonth);
  }, [load, month]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  return (
    <View style={[styles.screen, { paddingTop: Math.max(insets.top, space.md) }]}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refreshToCurrentMonth} tintColor={palette.primary} />}
      >
        <View style={styles.topBar}>
          <View style={styles.brandMark}><Building2 size={20} color="#FFFFFF" /></View>
          <View style={styles.brandCopy}>
            <AppText size={19} weight="bold">{ar.appName}</AppText>
            <AppText size={11} color={palette.muted}>{ar.subtitle}</AppText>
          </View>
          <View style={styles.offlineChip}><View style={styles.onlineDot} /><AppText size={10} color={palette.primary} weight="semi">دون اتصال</AppText></View>
          <Pressable accessibilityRole="button" accessibilityLabel="الإشعارات" style={styles.iconButton}>
            <Bell size={20} color={palette.text} />
          </Pressable>
        </View>

        <View style={styles.monthSwitcher}>
          <Pressable onPress={() => setMonth((value) => shiftMonth(value, -1))} style={styles.monthArrow} accessibilityLabel="الشهر السابق">
            <ChevronRight size={19} color={palette.text} />
          </Pressable>
          <View style={styles.monthCurrent}>
            <CalendarDays size={17} color={palette.primary} />
            <AppText weight="semi">{monthLabel(month)}</AppText>
          </View>
          <Pressable onPress={() => setMonth((value) => shiftMonth(value, 1))} style={styles.monthArrow} accessibilityLabel="الشهر التالي">
            <ChevronLeft size={19} color={palette.text} />
          </Pressable>
        </View>

        {loading && !summary ? (
          <View style={styles.loader}><ActivityIndicator color={palette.primary} /><AppText color={palette.muted}>جارٍ تحميل الملخص...</AppText></View>
        ) : null}
        {error ? (
          <SurfaceCard style={styles.errorCard}>
            <AppText color={palette.negative}>{ar.loadingError}: {error}</AppText>
            <Pressable onPress={() => void load()}><AppText color={palette.primary} weight="bold">{ar.tryAgain}</AppText></Pressable>
          </SurfaceCard>
        ) : null}

        {summary ? (
          <>
            <View style={styles.heroCard}>
              <View style={styles.heroTop}>
                <View style={styles.heroBadge}><CircleDollarSign size={17} color={palette.mint} /><AppText size={12} color={palette.mint} weight="semi">ملخص الشهر</AppText></View>
                <View style={styles.heroGlyph}><ArrowUpLeft size={24} color={palette.mint} /></View>
              </View>
              <AppText size={14} color="#D9E7DE">صافي الربح · {summary.revenueBasis === 'invoiced' ? 'حسب الحجوزات' : 'حسب التحصيل'}</AppText>
              <AppText size={32} color="#FFFFFF" weight="bold" style={styles.heroMoney}>{formatEgp(summary.profit)}</AppText>
              <View style={styles.heroFooter}>
                <View><AppText size={11} color="#C4D7CA">إجمالي الإيرادات</AppText><AppText size={14} color="#FFFFFF" weight="semi">{formatEgp(summary.revenue)}</AppText></View>
                <View style={styles.heroDivider} />
                <View><AppText size={11} color="#C4D7CA">عدد الحجوزات</AppText><AppText size={14} color="#FFFFFF" weight="semi">{summary.bookingCount}</AppText></View>
                <View style={styles.growthPill}><ArrowDownLeft size={12} color="#D8F2E0" /><AppText size={10} color="#D8F2E0" weight="semi">{monthLabel(month)}</AppText></View>
              </View>
            </View>

            {summary.bookingCount === 0 ? (
              <SurfaceCard style={styles.emptyCard}>
                <EmptyState title={ar.emptyTitle} description={ar.emptyDescription} action={ar.addFirstBooking} onAction={() => router.push('/booking/new')} />
              </SurfaceCard>
            ) : null}

            <View style={styles.metricsGrid}>
              <MetricTile title={ar.revenue} amount={summary.revenue} icon={<CircleDollarSign size={18} color={palette.primary} />} />
              <MetricTile title={ar.collected} amount={summary.collected} icon={<WalletCards size={18} color={palette.primary} />} />
              <MetricTile title={ar.outstanding} amount={summary.outstanding} icon={<ArrowDownLeft size={18} color={palette.negative} />} tone="#F9E9E5" />
              <MetricTile title={ar.hotelPayments} amount={summary.hotelPayments} icon={<Building2 size={18} color={palette.primary} />} />
              <MetricTile title={ar.hotelBalance} amount={summary.hotelBalance} icon={<Building2 size={18} color={palette.negative} />} tone="#F9E9E5" />
              <MetricTile title={ar.commissions} amount={summary.commissionDue} icon={<CircleDollarSign size={18} color={palette.gold} />} tone="#F8F0DE" />
              <MetricTile title={ar.bookingsCount} amount={summary.bookingCount} icon={<ClipboardList size={18} color={palette.primary} />} count />
            </View>

            <View>
              <SectionHeading title={ar.topHotels} action="عرض الكل" onAction={() => router.push('/(tabs)/hotels')} />
              {summary.hotels.length > 0 ? (
                <View style={styles.listGroup}>
                  {summary.hotels.slice(0, 3).map((hotel, index) => (
                    <Pressable key={hotel.id} onPress={() => router.push(`/hotels/${hotel.id}`)} style={styles.hotelRow}>
                      <View style={[styles.hotelIcon, index === 0 && styles.hotelIconHighlighted]}><Building2 size={17} color={index === 0 ? '#FFFFFF' : palette.primary} /></View>
                      <View style={styles.rowCopy}><AppText weight="semi">{hotel.name}</AppText><AppText size={11} color={palette.muted}>{hotel.city || '—'} · {hotel.booking_count} حجوزات</AppText></View>
                      <AppText weight="bold" color={hotel.balance < 0 ? palette.positive : palette.text} style={styles.money}>{formatEgp(Math.abs(hotel.balance))}</AppText>
                    </Pressable>
                  ))}
                </View>
              ) : (
                <SurfaceCard><AppText color={palette.muted}>ستظهر حسابات الفنادق هنا بعد إضافة الحجوزات.</AppText></SurfaceCard>
              )}
            </View>

            <View>
              <SectionHeading title={ar.recentBookings} action={ar.seeAll} onAction={() => router.push('/(tabs)/bookings')} />
              {summary.recentBookings.length > 0 ? (
                <View style={styles.listGroup}>
                  {summary.recentBookings.map((booking) => (
                    <Pressable key={booking.id} onPress={() => router.push(`/booking/${booking.id}`)} style={styles.bookingRow}>
                      <View style={styles.avatar}><AppText color={palette.primary} weight="bold">{booking.client_name.slice(0, 1)}</AppText></View>
                      <View style={styles.rowCopy}><AppText weight="semi">{booking.client_name}</AppText><AppText size={11} color={palette.muted}>{booking.hotel_name} · {booking.arrival_date}</AppText></View>
                      <View style={styles.bookingTotal}><AppText size={14} weight="bold" style={styles.money}>{formatEgp(booking.total_price)}</AppText><AppText size={10} color={booking.balance > 0 ? palette.negative : palette.positive}>{booking.balance > 0 ? `متبقي ${formatEgp(booking.balance)}` : 'مكتمل'}</AppText></View>
                    </Pressable>
                  ))}
                </View>
              ) : null}
            </View>
            <View style={{ height: 24 }} />
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.background },
  content: { paddingHorizontal: space.md, paddingBottom: 108, gap: space.md },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 2 },
  brandMark: { width: 42, height: 42, borderRadius: 15, backgroundColor: palette.forest, alignItems: 'center', justifyContent: 'center' },
  brandCopy: { flex: 1 },
  offlineChip: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: palette.mintSoft, paddingHorizontal: 10, paddingVertical: 7, borderRadius: radius.pill },
  onlineDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: palette.positive },
  iconButton: { width: 40, height: 40, borderRadius: 20, backgroundColor: palette.surface, alignItems: 'center', justifyContent: 'center' },
  monthSwitcher: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 2 },
  monthArrow: { width: 42, height: 42, borderRadius: 15, backgroundColor: palette.surface, alignItems: 'center', justifyContent: 'center' },
  monthCurrent: { flexDirection: 'row', gap: 8, alignItems: 'center', paddingHorizontal: 14, paddingVertical: 10, borderRadius: radius.pill, backgroundColor: palette.mintSoft },
  loader: { minHeight: 180, alignItems: 'center', justifyContent: 'center', gap: 12 },
  errorCard: { gap: 10, borderWidth: 1, borderColor: '#F1D2CA' },
  heroCard: { minHeight: 202, backgroundColor: palette.forest, borderRadius: radius.card, padding: 21, gap: 8, overflow: 'hidden' },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 3 },
  heroBadge: { flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: 'rgba(255,255,255,0.1)', paddingVertical: 7, paddingHorizontal: 11, borderRadius: radius.pill },
  heroGlyph: { width: 41, height: 41, borderRadius: 15, backgroundColor: 'rgba(181,227,197,0.13)', alignItems: 'center', justifyContent: 'center' },
  heroMoney: { lineHeight: 42, writingDirection: 'ltr', textAlign: 'right', fontVariant: ['tabular-nums'] },
  heroFooter: { flexDirection: 'row', alignItems: 'center', gap: 13, marginTop: 'auto', paddingTop: 7 },
  heroDivider: { width: 1, height: 30, backgroundColor: 'rgba(255,255,255,0.2)' },
  growthPill: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: 'rgba(181,227,197,0.15)', paddingHorizontal: 9, paddingVertical: 5, borderRadius: radius.pill, marginInlineStart: 'auto' },
  emptyCard: { padding: 5, borderColor: '#DDEBE1', borderWidth: 1 },
  metricsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  metricTile: { width: '48%', minHeight: 129, justifyContent: 'space-between', padding: 14 },
  metricIcon: { width: 34, height: 34, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginBottom: 7 },
  money: { writingDirection: 'ltr', textAlign: 'right', fontVariant: ['tabular-nums'] },
  listGroup: { backgroundColor: palette.surface, borderRadius: radius.card, paddingHorizontal: 14, shadowColor: '#14231D', shadowOpacity: 0.04, shadowRadius: 12, elevation: 1 },
  hotelRow: { minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: palette.border },
  hotelIcon: { width: 36, height: 36, borderRadius: 13, backgroundColor: palette.mintSoft, alignItems: 'center', justifyContent: 'center' },
  hotelIconHighlighted: { backgroundColor: palette.primary },
  rowCopy: { flex: 1, gap: 1 },
  bookingRow: { minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: palette.border },
  avatar: { width: 38, height: 38, borderRadius: 19, backgroundColor: palette.mintSoft, alignItems: 'center', justifyContent: 'center' },
  bookingTotal: { alignItems: 'flex-end', gap: 1 },
});
