import { useCallback, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Archive, Building2, ChevronRight, CreditCard, Pencil } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, SurfaceCard, pageStyles } from '@/src/components/ui';
import { archiveHotel, BookingRow, getHotel, HotelRow, getPaymentMethods, listHotelBookings, listHotelPayments, recordHotelPayment, restoreHotel } from '@/src/data/repository';
import { formatDate, parseDate } from '@/src/domain/dates';
import { formatEgp, parseEgp } from '@/src/domain/money';
import { palette, radius, space } from '@/src/theme';

function todayText(): string {
  const date = new Date();
  return `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`;
}

export default function HotelDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [hotel, setHotel] = useState<HotelRow | null>(null);
  const [bookings, setBookings] = useState<BookingRow[]>([]);
  const [payments, setPayments] = useState<{ id: string; amount: number; pay_date: string; method: string }[]>([]);
  const [amount, setAmount] = useState('');
  const [paymentMethods, setPaymentMethods] = useState<string[]>([]);
  const [paymentMethod, setPaymentMethod] = useState('');
  const [paymentDate, setPaymentDate] = useState(todayText);
  const [showRemittance, setShowRemittance] = useState(false);

  const load = useCallback(async () => {
    try {
      const [hotelRow, bookingRows, paymentRows, methods] = await Promise.all([getHotel(id), listHotelBookings(id), listHotelPayments(id), getPaymentMethods()]);
      setHotel(hotelRow);
      setBookings(bookingRows);
      setPayments(paymentRows);
      setPaymentMethods(methods);
      setPaymentMethod((current) => methods.includes(current) ? current : methods[0] ?? '');
    } catch (error) {
      Alert.alert('تعذر تحميل الفندق', error instanceof Error ? error.message : 'حاول مرة أخرى.');
    }
  }, [id]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const savePayment = async () => {
    const value = parseEgp(amount);
    if (value === null) {
      Alert.alert('مبلغ غير صحيح', 'أدخل مبلغاً صحيحاً.');
      return;
    }
    const isoDate = parseDate(paymentDate);
    if (!isoDate) {
      Alert.alert('تاريخ غير صحيح', 'أدخل تاريخ التحويل بصيغة يوم/شهر/سنة.');
      return;
    }
    try {
      await recordHotelPayment(id, value, paymentMethod, isoDate);
      setAmount('');
      setShowRemittance(false);
      await load();
    } catch (error) {
      Alert.alert('تعذر تسجيل التحويل', error instanceof Error ? error.message : 'حاول مرة أخرى.');
    }
  };

  if (!hotel) return <View style={[pageStyles.page, styles.center, { paddingTop: insets.top }]}><AppText color={palette.muted}>جارٍ تحميل تفاصيل الفندق...</AppText></View>;

  return (
    <View style={[pageStyles.page, { paddingTop: Math.max(insets.top, space.md) }]}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <Pressable onPress={() => router.back()} style={styles.back}><ChevronRight size={22} color={palette.text} /></Pressable>
          <View style={styles.hotelIcon}><Building2 size={21} color={palette.primary} /></View>
          <View style={{ flex: 1 }}><AppText size={20} weight="bold">{hotel.name}</AppText><AppText size={12} color={palette.muted}>{hotel.city}</AppText></View>
          <Pressable accessibilityRole="button" accessibilityLabel="تعديل الفندق" onPress={() => router.push(`/hotel/new?id=${hotel.id}`)} style={styles.iconButton}>
            <Pencil size={17} color={palette.primary} />
          </Pressable>
          {hotel.archived ? (
            <Pressable accessibilityRole="button" accessibilityLabel="إعادة تفعيل الفندق" onPress={() => {
              void restoreHotel(id).then(load).catch((error: unknown) => Alert.alert('تعذر استعادة الفندق', error instanceof Error ? error.message : 'حاول مرة أخرى.'));
            }} style={styles.iconButton}>
              <Archive size={17} color={palette.primary} />
            </Pressable>
          ) : (
            <Pressable accessibilityRole="button" accessibilityLabel="أرشفة الفندق" onPress={() => {
              Alert.alert('أرشفة الفندق', 'سيختفي من خيارات الحجوزات الجديدة، مع الاحتفاظ بسجلاته الحالية.', [
                { text: 'إلغاء', style: 'cancel' },
                { text: 'أرشفة', style: 'destructive', onPress: () => { void archiveHotel(id).then(() => router.back()).catch((error: unknown) => Alert.alert('تعذر أرشفة الفندق', error instanceof Error ? error.message : 'حاول مرة أخرى.')); } },
              ]);
            }} style={styles.iconButton}>
              <Archive size={17} color={palette.negative} />
            </Pressable>
          )}
        </View>
        <View style={styles.balanceCard}>
          <AppText size={13} color="#D8E9DF">الرصيد الحالي</AppText>
          <AppText size={27} weight="bold" color="#FFFFFF" style={styles.money}>{formatEgp(Math.abs(hotel.balance))}</AppText>
          <AppText size={12} color={hotel.balance < 0 ? palette.mint : '#F3C3B9'}>{hotel.balance < 0 ? 'مستحق لنا من الفندق' : 'مستحق للفندق'}</AppText>
        </View>
        <View style={styles.metrics}>
          <SurfaceCard style={styles.metric}><AppText size={11} color={palette.muted}>الحجوزات</AppText><AppText size={18} weight="bold">{hotel.booking_count}</AppText></SurfaceCard>
          <SurfaceCard style={styles.metric}><AppText size={11} color={palette.muted}>إجمالي المبيعات</AppText><AppText size={13} weight="bold" style={styles.money}>{formatEgp(hotel.sales)}</AppText></SurfaceCard>
          <SurfaceCard style={styles.metric}><AppText size={11} color={palette.muted}>التحويلات</AppText><AppText size={13} weight="bold" style={styles.money}>{formatEgp(hotel.remitted)}</AppText></SurfaceCard>
        </View>
        <Pressable onPress={() => setShowRemittance((value) => !value)} style={styles.action}>
          <CreditCard size={18} color="#FFFFFF" /><AppText color="#FFFFFF" weight="bold">تسجيل تحويل للفندق</AppText>
        </Pressable>
        {showRemittance ? (
          <SurfaceCard style={styles.form}>
            <AppText weight="semi">مبلغ التحويل</AppText>
            <TextInput value={amount} onChangeText={setAmount} placeholder="0.00" keyboardType="decimal-pad" style={pageStyles.input} />
            <AppText weight="semi">تاريخ التحويل</AppText>
            <TextInput value={paymentDate} onChangeText={setPaymentDate} placeholder="يوم/شهر/سنة" style={pageStyles.input} />
            <AppText weight="semi">طريقة الدفع</AppText>
            <View style={styles.methodList}>
              {paymentMethods.map((method) => (
                <Pressable key={method} onPress={() => setPaymentMethod(method)} style={[styles.methodChip, paymentMethod === method && styles.methodSelected]}>
                  <AppText size={11} weight="semi" color={paymentMethod === method ? '#FFFFFF' : palette.text}>{method}</AppText>
                </Pressable>
              ))}
            </View>
            <Pressable onPress={() => void savePayment()} style={styles.confirm}><AppText color="#FFFFFF" weight="bold">حفظ التحويل</AppText></Pressable>
          </SurfaceCard>
        ) : null}
        <View>
          <AppText size={18} weight="bold" style={{ marginBottom: 8 }}>التحويلات المسجلة</AppText>
          {payments.length ? (
            <SurfaceCard style={styles.paymentList}>
              {payments.slice(0, 5).map((payment) => (
                <View key={payment.id} style={styles.paymentRow}>
                  <View style={{ flex: 1 }}><AppText size={12} weight="semi">{payment.method}</AppText><AppText size={10} color={palette.muted}>{formatDate(payment.pay_date)}</AppText></View>
                  <AppText size={13} weight="bold" style={styles.money}>{formatEgp(payment.amount)}</AppText>
                </View>
              ))}
            </SurfaceCard>
          ) : <SurfaceCard><AppText size={13} color={palette.muted}>لا توجد تحويلات مسجلة.</AppText></SurfaceCard>}
        </View>
        <View>
          <AppText size={18} weight="bold" style={{ marginBottom: 8 }}>حجوزات الفندق</AppText>
          {bookings.length ? bookings.map((booking) => (
            <Pressable key={booking.id} onPress={() => router.push(`/booking/${booking.id}`)} style={styles.booking}>
              <View style={styles.bookingCopy}><AppText weight="semi">{booking.client_name}</AppText><AppText size={11} color={palette.muted}>{formatDate(booking.arrival_date)}</AppText></View>
              <View style={{ alignItems: 'flex-end' }}><AppText size={13} weight="bold" style={styles.money}>{formatEgp(booking.total_price)}</AppText><AppText size={11} color={booking.balance > 0 ? palette.negative : palette.positive}>{booking.balance > 0 ? 'متبقي على العميل' : 'مسدد'}</AppText></View>
            </Pressable>
          )) : <SurfaceCard><AppText size={13} color={palette.muted}>لا توجد حجوزات مسجلة لهذا الفندق.</AppText></SurfaceCard>}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.md, paddingBottom: 40, gap: space.md },
  center: { alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  back: { width: 42, height: 42, borderRadius: 15, backgroundColor: palette.surface, alignItems: 'center', justifyContent: 'center' },
  iconButton: { width: 36, height: 36, borderRadius: 13, backgroundColor: palette.surface, alignItems: 'center', justifyContent: 'center' },
  hotelIcon: { width: 44, height: 44, borderRadius: 15, backgroundColor: palette.mintSoft, alignItems: 'center', justifyContent: 'center' },
  balanceCard: { backgroundColor: palette.forest, borderRadius: radius.card, padding: 20, gap: 3 },
  money: { writingDirection: 'ltr', textAlign: 'right', fontVariant: ['tabular-nums'] },
  metrics: { flexDirection: 'row', gap: 8 },
  metric: { flex: 1, minHeight: 83, justifyContent: 'space-between', padding: 11 },
  action: { minHeight: 54, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: palette.primary, borderRadius: radius.pill },
  form: { gap: 8 },
  methodList: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  methodChip: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 11, borderRadius: radius.pill, backgroundColor: palette.background, borderWidth: 1, borderColor: palette.border },
  methodSelected: { backgroundColor: palette.primary, borderColor: palette.primary },
  confirm: { minHeight: 47, borderRadius: radius.pill, backgroundColor: palette.forest, alignItems: 'center', justifyContent: 'center' },
  booking: { minHeight: 66, flexDirection: 'row', alignItems: 'center', backgroundColor: palette.surface, borderRadius: 16, paddingHorizontal: 13, marginBottom: 8 },
  bookingCopy: { flex: 1, gap: 1 },
  paymentList: { paddingVertical: 5 },
  paymentRow: { minHeight: 55, flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: palette.border },
});
