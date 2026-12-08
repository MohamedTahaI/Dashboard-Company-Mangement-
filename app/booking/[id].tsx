import { useCallback, useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Archive, ChevronRight, CreditCard, Pencil, RotateCcw, UserRound } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, PrimaryButton, SurfaceCard, pageStyles } from '@/src/components/ui';
import { archiveBooking, BookingRow, changeBookingStatus, getBooking, getBookingPayments, getPaymentMethods, recordClientPayment } from '@/src/data/repository';
import { formatDate, parseDate } from '@/src/domain/dates';
import { parseEgp, formatEgp } from '@/src/domain/money';
import { palette, radius, space } from '@/src/theme';

type PaymentRow = { id: string; amount: number; pay_date: string; method: string };

function todayText(): string {
  const date = new Date();
  return `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`;
}

function showMessage(title: string, message: string): void {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined') window.alert(`${title}\n\n${message}`);
    return;
  }
  Alert.alert(title, message);
}

function confirmAction(
  title: string,
  message: string,
  confirmLabel: string,
  destructive: boolean,
  onConfirm: () => void,
): void {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.confirm(`${title}\n\n${message}`)) onConfirm();
    return;
  }
  Alert.alert(title, message, [
    { text: 'رجوع', style: 'cancel' },
    { text: confirmLabel, style: destructive ? 'destructive' : 'default', onPress: onConfirm },
  ]);
}

export default function BookingDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [booking, setBooking] = useState<BookingRow | null>(null);
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [amount, setAmount] = useState('');
  const [paymentMethods, setPaymentMethods] = useState<string[]>([]);
  const [paymentMethod, setPaymentMethod] = useState('');
  const [paymentDate, setPaymentDate] = useState(todayText);
  const [showPayment, setShowPayment] = useState(false);

  const load = useCallback(async () => {
    try {
      const [bookingRow, paymentRows, methods] = await Promise.all([getBooking(id), getBookingPayments(id), getPaymentMethods()]);
      setBooking(bookingRow);
      setPayments(paymentRows);
      setPaymentMethods(methods);
      setPaymentMethod((current) => methods.includes(current) ? current : methods[0] ?? '');
    } catch (error) {
      showMessage('تعذر تحميل الحجز', error instanceof Error ? error.message : 'حاول مرة أخرى.');
    }
  }, [id]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const submitPayment = async () => {
    const parsedAmount = parseEgp(amount);
    if (parsedAmount === null) {
      showMessage('مبلغ غير صحيح', 'أدخل مبلغاً صحيحاً.');
      return;
    }
    const isoDate = parseDate(paymentDate);
    if (!isoDate) {
      showMessage('تاريخ غير صحيح', 'أدخل تاريخ الدفعة بصيغة يوم/شهر/سنة.');
      return;
    }
    try {
      await recordClientPayment(id, parsedAmount, paymentMethod, isoDate);
      setAmount('');
      setShowPayment(false);
      await load();
    } catch (error) {
      showMessage('تعذر تسجيل الدفعة', error instanceof Error ? error.message : 'حاول مرة أخرى.');
    }
  };

  const updateStatus = (status: 'completed' | 'cancelled') => {
    const action = status === 'cancelled' ? 'إلغاء الحجز' : 'تأكيد اكتمال الحجز';
    const message = status === 'cancelled'
      ? 'سيظل سجل الدفعات محفوظاً، ويظهر ما دُفع كمبلغ مستحق رده للعميل.'
      : 'تأكيد تغيير حالة الحجز إلى مكتمل؟';
    confirmAction(action, message, 'تأكيد', status === 'cancelled', () => {
      void changeBookingStatus(id, status)
        .then(load)
        .catch((error: unknown) => showMessage('تعذر تحديث حالة الحجز', error instanceof Error ? error.message : 'حاول مرة أخرى.'));
    });
  };

  if (!booking) {
    return <View style={[pageStyles.page, styles.center, { paddingTop: insets.top }]}><AppText color={palette.muted}>جارٍ تحميل تفاصيل الحجز...</AppText></View>;
  }

  return (
    <View style={[pageStyles.page, { paddingTop: Math.max(insets.top, space.md) }]}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <Pressable onPress={() => router.back()} style={styles.back}><ChevronRight size={22} color={palette.text} /></Pressable>
          <View style={{ flex: 1 }}><AppText size={22} weight="bold">تفاصيل الحجز</AppText><AppText size={12} color={palette.muted}>{booking.hotel_name}</AppText></View>
          {booking.status === 'confirmed' && !booking.archived ? (
            <Pressable accessibilityRole="button" accessibilityLabel="تعديل الحجز" onPress={() => router.push(`/booking/new?id=${booking.id}`)} style={styles.iconButton}>
              <Pencil size={17} color={palette.primary} />
            </Pressable>
          ) : null}
          <Pressable accessibilityRole="button" accessibilityLabel={booking.archived ? 'استعادة الحجز' : 'أرشفة الحجز'} onPress={() => {
            if (booking.archived) {
              void archiveBooking(id, false).then(load).catch((error: unknown) => showMessage('تعذر استعادة الحجز', error instanceof Error ? error.message : 'حاول مرة أخرى.'));
              return;
            }
            confirmAction('أرشفة الحجز', 'سيختفي الحجز من القوائم النشطة مع الاحتفاظ بسجل دفعاته.', 'أرشفة', true, () => {
              void archiveBooking(id)
                .then(() => router.back())
                .catch((error: unknown) => showMessage('تعذر أرشفة الحجز', error instanceof Error ? error.message : 'حاول مرة أخرى.'));
            });
          }} style={styles.iconButton}>
            {booking.archived ? <RotateCcw size={17} color={palette.primary} /> : <Archive size={17} color={palette.negative} />}
          </Pressable>
          <View style={[styles.status, (booking.status === 'cancelled' || booking.archived === 1) && styles.statusCancelled]}><AppText size={11} weight="semi" color={(booking.status === 'cancelled' || booking.archived === 1) ? palette.negative : palette.positive}>{booking.archived === 1 ? 'مؤرشف' : booking.status === 'cancelled' ? 'ملغي' : booking.status === 'completed' ? 'مكتمل' : 'مؤكد'}</AppText></View>
        </View>

        <SurfaceCard style={styles.clientCard}>
          <View style={styles.clientIcon}><UserRound size={20} color={palette.primary} /></View>
          <View style={{ flex: 1 }}><AppText size={18} weight="bold">{booking.client_name}</AppText><AppText size={12} color={palette.muted}>{booking.client_phone || 'لا يوجد رقم هاتف'}</AppText></View>
          <View style={styles.arrival}><AppText size={10} color={palette.muted}>الوصول</AppText><AppText size={12} weight="semi">{formatDate(booking.arrival_date)}</AppText></View>
        </SurfaceCard>

        <View style={styles.moneyCard}>
          <AppText size={13} color="#D8E9DF">ملخص المبالغ</AppText>
          <AppText size={26} color="#FFFFFF" weight="bold" style={styles.money}>{formatEgp(booking.total_price)}</AppText>
          <View style={styles.moneyDetails}>
            <View><AppText size={10} color="#C4D7CA">المدفوع</AppText><AppText size={13} color="#FFFFFF" weight="semi" style={styles.money}>{formatEgp(booking.paid)}</AppText></View>
            <View style={styles.divider} />
            <View><AppText size={10} color="#C4D7CA">{booking.status === 'cancelled' ? 'مستحق رده للعميل' : 'الرصيد المتبقي'}</AppText><AppText size={13} color={booking.status === 'cancelled' ? '#F3C3B9' : palette.mint} weight="bold" style={styles.money}>{formatEgp(booking.status === 'cancelled' ? booking.paid : booking.balance)}</AppText></View>
          </View>
        </View>

        <View style={styles.actions}>
          {!booking.archived && booking.status !== 'cancelled' ? <PrimaryButton title="تسجيل دفعة من العميل" onPress={() => setShowPayment((value) => !value)} icon={<CreditCard size={18} color="#FFFFFF" />} /> : null}
          {showPayment ? (
            <SurfaceCard style={styles.paymentForm}>
              <AppText weight="semi">مبلغ الدفعة</AppText>
              <TextInput value={amount} onChangeText={setAmount} placeholder="0.00" keyboardType="decimal-pad" style={pageStyles.input} />
              <AppText weight="semi">تاريخ الدفعة</AppText>
              <TextInput value={paymentDate} onChangeText={setPaymentDate} placeholder="يوم/شهر/سنة" style={pageStyles.input} />
              <AppText weight="semi">طريقة الدفع</AppText>
              <View style={styles.methodList}>
                {paymentMethods.map((method) => (
                  <Pressable key={method} onPress={() => setPaymentMethod(method)} style={[styles.methodChip, paymentMethod === method && styles.methodSelected]}>
                    <AppText size={11} weight="semi" color={paymentMethod === method ? '#FFFFFF' : palette.text}>{method}</AppText>
                  </Pressable>
                ))}
              </View>
              <Pressable onPress={() => void submitPayment()} style={styles.confirm}><AppText color="#FFFFFF" weight="bold">تأكيد الدفعة</AppText></Pressable>
            </SurfaceCard>
          ) : null}
          {booking.status === 'confirmed' && !booking.archived ? (
            <View style={styles.statusActions}>
              <Pressable onPress={() => updateStatus('completed')} style={styles.completeButton}><AppText size={12} color={palette.primary} weight="semi">تحديد كمكتمل</AppText></Pressable>
              <Pressable onPress={() => updateStatus('cancelled')} style={styles.cancelButton}><AppText size={12} color={palette.negative} weight="semi">إلغاء الحجز</AppText></Pressable>
            </View>
          ) : null}
        </View>

        <View>
          <AppText size={18} weight="bold" style={{ marginBottom: 8 }}>سجل الدفعات</AppText>
          {payments.length ? (
            <SurfaceCard style={{ paddingVertical: 5 }}>
              {payments.map((payment) => (
                <View key={payment.id} style={styles.paymentRow}>
                  <View style={styles.paymentDot}><CreditCard size={15} color={palette.primary} /></View>
                  <View style={{ flex: 1 }}><AppText size={13} weight="semi">{payment.method}</AppText><AppText size={11} color={palette.muted}>{formatDate(payment.pay_date)}</AppText></View>
                  <AppText size={14} color={palette.positive} weight="bold" style={styles.money}>{formatEgp(payment.amount)}</AppText>
                </View>
              ))}
            </SurfaceCard>
          ) : <SurfaceCard><AppText size={13} color={palette.muted}>لا توجد دفعات مسجلة بعد.</AppText></SurfaceCard>}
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
  status: { backgroundColor: palette.mintSoft, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 6 },
  statusCancelled: { backgroundColor: '#F9E9E5' },
  clientCard: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  clientIcon: { width: 44, height: 44, borderRadius: 15, backgroundColor: palette.mintSoft, alignItems: 'center', justifyContent: 'center' },
  arrival: { alignItems: 'flex-end' },
  moneyCard: { backgroundColor: palette.forest, borderRadius: radius.card, padding: 20, gap: 5 },
  money: { writingDirection: 'ltr', textAlign: 'right', fontVariant: ['tabular-nums'] },
  moneyDetails: { flexDirection: 'row', alignItems: 'center', gap: 18, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.2)', paddingTop: 12, marginTop: 5 },
  divider: { width: 1, height: 31, backgroundColor: 'rgba(255,255,255,0.22)' },
  actions: { gap: 9 },
  paymentForm: { gap: 9 },
  methodList: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  methodChip: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 11, borderRadius: radius.pill, backgroundColor: palette.background, borderWidth: 1, borderColor: palette.border },
  methodSelected: { backgroundColor: palette.primary, borderColor: palette.primary },
  confirm: { minHeight: 48, borderRadius: radius.pill, backgroundColor: palette.primary, alignItems: 'center', justifyContent: 'center' },
  paymentRow: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: palette.border },
  paymentDot: { width: 34, height: 34, borderRadius: 12, backgroundColor: palette.mintSoft, alignItems: 'center', justifyContent: 'center' },
  statusActions: { flexDirection: 'row', gap: 8 },
  completeButton: { flex: 1, minHeight: 46, borderRadius: radius.pill, backgroundColor: palette.mintSoft, alignItems: 'center', justifyContent: 'center' },
  cancelButton: { flex: 1, minHeight: 46, borderRadius: radius.pill, backgroundColor: '#F9E9E5', alignItems: 'center', justifyContent: 'center' },
});
