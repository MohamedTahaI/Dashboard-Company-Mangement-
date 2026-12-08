import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { CalendarDays, ChevronRight, Hotel, UserRound } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, PrimaryButton, pageStyles } from '@/src/components/ui';
import { createBooking, getBookingDetails, getHotelDetails, getPaymentMethods, getSettings, getSources, listHotels, HotelRow, updateBooking } from '@/src/data/repository';
import { parseDate } from '@/src/domain/dates';
import { parseEgp } from '@/src/domain/money';
import { palette, radius, space, type } from '@/src/theme';

type SourceOption = { id: string; name: string; kind: string; base_rate_bp: number };
type FormErrors = Partial<Record<'clientName' | 'clientPhone' | 'hotelId' | 'arrivalDate' | 'nights' | 'rooms' | 'guests' | 'totalPrice' | 'hotelCost' | 'paidNow' | 'paymentDate', string>>;

const todayText = (): string => {
  const date = new Date();
  return `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`;
};

function Field({ label, value, onChangeText, placeholder, keyboardType, error, optional = false }: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  keyboardType?: 'default' | 'phone-pad' | 'number-pad' | 'decimal-pad';
  error?: string;
  optional?: boolean;
}) {
  return (
    <View style={pageStyles.formField}>
      <View style={styles.fieldLabel}><AppText size={14} weight="semi">{label}</AppText>{optional ? <AppText size={11} color={palette.muted}>اختياري</AppText> : null}</View>
      <TextInput accessibilityLabel={label} value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor="#A1AAA4" keyboardType={keyboardType} style={[pageStyles.input, error ? styles.inputError : null]} />
      {error ? <AppText size={11} color={palette.negative}>{error}</AppText> : null}
    </View>
  );
}

export default function NewBookingScreen() {
  const params = useLocalSearchParams<{ id?: string }>();
  const bookingId = typeof params.id === 'string' ? params.id : undefined;
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [hotels, setHotels] = useState<HotelRow[]>([]);
  const [sources, setSources] = useState<SourceOption[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<string[]>([]);
  const [paymentMethod, setPaymentMethod] = useState('');
  const [paymentDate, setPaymentDate] = useState(todayText);
  const [hotelId, setHotelId] = useState('');
  const [sourceId, setSourceId] = useState<string | null>(null);
  const [clientName, setClientName] = useState('');
  const [phone, setPhone] = useState('');
  const [arrivalDate, setArrivalDate] = useState(todayText);
  const [nights, setNights] = useState('');
  const [rooms, setRooms] = useState('');
  const [guests, setGuests] = useState('');
  const [total, setTotal] = useState('');
  const [hotelCost, setHotelCost] = useState('');
  const [paidNow, setPaidNow] = useState('');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<FormErrors>({});
  const [saving, setSaving] = useState(false);
  const initialDataLoaded = useRef(false);

  useEffect(() => {
    void Promise.all([
      listHotels(),
      getSources(),
      getSettings(),
      getPaymentMethods(),
      bookingId ? getBookingDetails(bookingId) : Promise.resolve(null),
    ])
      .then(async ([hotelRows, sourceRows, settings, methods, booking]) => {
        let hotelChoices = hotelRows;
        if (booking && !hotelRows.some((hotel) => hotel.id === booking.hotel_id)) {
          const archivedHotel = await getHotelDetails(booking.hotel_id);
          if (archivedHotel) {
            hotelChoices = [...hotelRows, {
              id: archivedHotel.id,
              name: archivedHotel.name,
              city: archivedHotel.city,
              archived: archivedHotel.archived,
              booking_count: 0,
              sales: 0,
              remitted: 0,
              balance: 0,
            }];
          }
        }
        setHotels(hotelChoices);
        setSources(sourceRows);
        setPaymentMethods(methods);
        setPaymentMethod(methods[0] ?? '');
        if (booking) {
          setHotelId(booking.hotel_id);
          setSourceId(booking.source_id);
          setClientName(booking.client_name);
          setPhone(booking.client_phone);
          setArrivalDate(`${booking.arrival_date.slice(8, 10)}/${booking.arrival_date.slice(5, 7)}/${booking.arrival_date.slice(0, 4)}`);
          setNights(String(booking.nights));
          setRooms(String(booking.rooms));
          setGuests(String(booking.guests));
          setTotal((booking.total_price / 100).toFixed(2));
          setHotelCost((booking.hotel_cost / 100).toFixed(2));
          setNotes(booking.notes);
        } else if (hotelRows.length > 0) {
          setHotelId(hotelRows[0].id);
        }
        const defaultSourceId = typeof settings.default_source_id === 'string' ? settings.default_source_id : null;
        if (!booking) {
          if (defaultSourceId && sourceRows.some((source) => source.id === defaultSourceId)) setSourceId(defaultSourceId);
          else if (sourceRows.length > 0) setSourceId(sourceRows[0].id);
          if (typeof settings.default_nights === 'number') setNights(String(settings.default_nights));
          if (typeof settings.default_rooms === 'number') setRooms(String(settings.default_rooms));
        }
        initialDataLoaded.current = true;
      })
      .catch((error: unknown) => Alert.alert('تعذر تحميل بيانات الحجز', error instanceof Error ? error.message : 'حاول مرة أخرى.'));
  }, [bookingId]);

  useFocusEffect(useCallback(() => {
    if (!initialDataLoaded.current) return;
    let active = true;
    void Promise.all([listHotels(), getSources(), getPaymentMethods()])
      .then(([hotelRows, sourceRows, methods]) => {
        if (!active) return;
        setHotels(hotelRows);
        setHotelId((current) => current || hotelRows[0]?.id || '');
        setSources(sourceRows);
        setPaymentMethods(methods);
        setPaymentMethod((current) => methods.includes(current) ? current : methods[0] ?? '');
      })
      .catch((error: unknown) => {
        if (active) Alert.alert('تعذر تحديث خيارات الحجز', error instanceof Error ? error.message : 'حاول مرة أخرى.');
      });
    return () => { active = false; };
  }, []));

  const selectedSource = useMemo(() => sources.find((source) => source.id === sourceId), [sources, sourceId]);
  const counters: { label: string; value: string; update: (value: string) => void }[] = [
    { label: 'الليالي', value: nights, update: setNights },
    { label: 'الغرف', value: rooms, update: setRooms },
    { label: 'الأفراد', value: guests, update: setGuests },
  ];

  const submit = async () => {
    if (saving) return;
    const nextErrors: FormErrors = {};
    const isoDate = parseDate(arrivalDate);
    const totalPiasters = parseEgp(total);
    const costPiasters = parseEgp(hotelCost);
    const paidPiasters = paidNow.trim() ? parseEgp(paidNow) : 0;
    const paymentDateIso = paidPiasters !== null && paidPiasters > 0 ? parseDate(paymentDate) : undefined;
    if (!clientName.trim()) nextErrors.clientName = 'أدخل اسم العميل.';
    if (phone.trim() && !/^01[0125]\d{8}$/.test(phone.trim())) nextErrors.clientPhone = 'أدخل رقم هاتف مصري صحيحاً من 11 رقماً.';
    if (!hotelId) nextErrors.hotelId = 'اختر الفندق.';
    if (!isoDate) nextErrors.arrivalDate = 'أدخل تاريخاً صحيحاً بصيغة يوم/شهر/سنة.';
    if (!Number.isSafeInteger(Number(nights)) || Number(nights) < 1) nextErrors.nights = 'أدخل عدد الليالي.';
    if (!Number.isSafeInteger(Number(rooms)) || Number(rooms) < 1) nextErrors.rooms = 'أدخل عدد الغرف.';
    if (!Number.isSafeInteger(Number(guests)) || Number(guests) < 1) nextErrors.guests = 'أدخل عدد الأفراد.';
    if (totalPiasters === null || totalPiasters <= 0) nextErrors.totalPrice = 'أدخل إجمالي الحجز بشكل صحيح.';
    if (costPiasters === null || costPiasters < 0) nextErrors.hotelCost = 'أدخل تكلفة الفندق بشكل صحيح.';
    if (paidPiasters === null || paidPiasters < 0) nextErrors.paidNow = 'أدخل مبلغاً صحيحاً.';
    else if (totalPiasters !== null && paidPiasters > totalPiasters) nextErrors.paidNow = 'المبلغ المدفوع يتجاوز إجمالي الحجز.';
    if (paidPiasters !== null && paidPiasters > 0 && !paymentDateIso) nextErrors.paymentDate = 'أدخل تاريخاً صحيحاً للدفعة.';
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0 || !isoDate || totalPiasters === null || costPiasters === null || paidPiasters === null) return;

    setSaving(true);
    try {
      const input = {
        clientName,
        clientPhone: phone,
        hotelId,
        sourceId,
        arrivalDate: isoDate,
        nights: Number(nights),
        rooms: Number(rooms),
        guests: Number(guests),
        totalPrice: totalPiasters,
        hotelCost: costPiasters,
        notes,
      };
      const id = bookingId
        ? (await updateBooking(bookingId, input), bookingId)
        : await createBooking({ ...input, paidNow: paidPiasters, paymentMethod, paymentDate: paymentDateIso ?? undefined });
      router.replace(`/booking/${id}`);
    } catch (error) {
      Alert.alert('تعذر حفظ الحجز', error instanceof Error ? error.message : 'حاول مرة أخرى.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={[pageStyles.page, { paddingTop: Math.max(insets.top, space.md) }]}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.back} accessibilityRole="button" accessibilityLabel="رجوع"><ChevronRight size={22} color={palette.text} /></Pressable>
        <View style={{ flex: 1 }}><AppText size={type.title} weight="bold">{bookingId ? 'تعديل الحجز' : 'حجز جديد'}</AppText><AppText size={12} color={palette.muted}>أدخل بيانات الرحلة والعميل</AppText></View>
        <View style={styles.step}><AppText size={11} color={palette.primary} weight="semi">{bookingId ? 'تعديل' : 'جديد'}</AppText></View>
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <View style={styles.sectionTitle}><View style={styles.sectionIcon}><UserRound size={17} color={palette.primary} /></View><AppText weight="bold">بيانات العميل</AppText></View>
          <Field label="اسم العميل" value={clientName} onChangeText={setClientName} placeholder="مثال: سارة محمد" error={errors.clientName} />
          <Field label="رقم الهاتف" value={phone} onChangeText={setPhone} placeholder="01xxxxxxxxx" keyboardType="phone-pad" error={errors.clientPhone} optional />

          <View style={[styles.sectionTitle, { marginTop: 6 }]}><View style={styles.sectionIcon}><Hotel size={17} color={palette.primary} /></View><AppText weight="bold">تفاصيل الإقامة</AppText></View>
          <View style={pageStyles.formField}>
            <AppText size={14} weight="semi">الفندق</AppText>
            {hotels.length > 0 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hotelChoices}>
                {hotels.map((hotel) => (
                  <Pressable key={hotel.id} onPress={() => { setHotelId(hotel.id); setErrors((previous) => ({ ...previous, hotelId: undefined })); }} style={[styles.choice, hotel.id === hotelId && styles.choiceSelected]}>
                    <AppText size={13} weight="semi" color={hotel.id === hotelId ? '#FFFFFF' : palette.text}>{hotel.name}</AppText>
                    <AppText size={10} color={hotel.id === hotelId ? '#D8E9DF' : palette.muted}>{hotel.city}</AppText>
                  </Pressable>
                ))}
              </ScrollView>
            ) : (
              <Pressable onPress={() => router.push('/hotel/new')} style={styles.addHotel}>
                <AppText size={12} color={palette.primary} weight="semi">أضف أول فندق للمتابعة</AppText>
              </Pressable>
            )}
            {errors.hotelId ? <AppText size={11} color={palette.negative}>{errors.hotelId}</AppText> : null}
          </View>
          <Field label="تاريخ الوصول" value={arrivalDate} onChangeText={setArrivalDate} placeholder="يوم/شهر/سنة" error={errors.arrivalDate} />
          <View style={styles.quickDates}>
            <Pressable style={styles.dateChip} onPress={() => setArrivalDate(todayText())}><CalendarDays size={13} color={palette.primary} /><AppText size={11} color={palette.primary}>اليوم</AppText></Pressable>
            <Pressable style={styles.dateChip} onPress={() => { const date = new Date(); date.setDate(date.getDate() + 1); setArrivalDate(`${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`); }}><AppText size={11} color={palette.primary}>غداً</AppText></Pressable>
          </View>
          <View style={styles.counterRow}>
            {counters.map(({ label, value, update }) => (
              <View key={label} style={styles.counter}>
                <AppText size={11} color={palette.muted}>{label}</AppText>
                <View style={styles.counterActions}>
                  <Pressable style={styles.stepper} onPress={() => update(String(Math.max(1, Number(value) - 1)))}><AppText size={18} color={palette.primary}>−</AppText></Pressable>
                  <TextInput keyboardType="number-pad" value={value} onChangeText={update} style={styles.counterInput} />
                  <Pressable style={styles.stepper} onPress={() => update(String(Number(value) + 1))}><AppText size={18} color={palette.primary}>+</AppText></Pressable>
                </View>
              </View>
            ))}
          </View>
          {errors.nights || errors.rooms || errors.guests ? <AppText size={11} color={palette.negative}>{errors.nights || errors.rooms || errors.guests}</AppText> : null}

          <View style={[styles.sectionTitle, { marginTop: 6 }]}><View style={styles.sectionIcon}><AppText size={14} color={palette.primary} weight="bold">ج.م</AppText></View><AppText weight="bold">التكلفة والتحصيل</AppText></View>
          <Field label="إجمالي سعر الحجز" value={total} onChangeText={setTotal} placeholder="0.00" keyboardType="decimal-pad" error={errors.totalPrice} />
          <Field label="تكلفة الفندق" value={hotelCost} onChangeText={setHotelCost} placeholder="0.00" keyboardType="decimal-pad" error={errors.hotelCost} />
          {!bookingId ? (
            <>
              <Field label="المدفوع الآن" value={paidNow} onChangeText={setPaidNow} placeholder="0.00" keyboardType="decimal-pad" error={errors.paidNow} optional />
              {paidNow.trim() ? (
                <>
                  <Field label="تاريخ الدفعة" value={paymentDate} onChangeText={setPaymentDate} placeholder="يوم/شهر/سنة" error={errors.paymentDate} />
                  <View style={styles.paymentMethods}>
                    {paymentMethods.map((method) => (
                      <Pressable key={method} onPress={() => setPaymentMethod(method)} style={[styles.paymentMethod, paymentMethod === method && styles.choiceSelected]}>
                        <AppText size={11} weight="semi" color={paymentMethod === method ? '#FFFFFF' : palette.text}>{method}</AppText>
                      </Pressable>
                    ))}
                  </View>
                </>
              ) : null}
            </>
          ) : null}

          <View style={[styles.sectionTitle, { marginTop: 6 }]}><AppText weight="bold">مصدر الحجز</AppText></View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hotelChoices}>
            {sources.map((source) => (
              <Pressable key={source.id} onPress={() => setSourceId(source.id)} style={[styles.sourceChoice, source.id === sourceId && styles.choiceSelected]}>
                <AppText size={12} weight="semi" color={source.id === sourceId ? '#FFFFFF' : palette.text}>{source.name}</AppText>
                <AppText size={10} color={source.id === sourceId ? '#D8E9DF' : palette.muted}>{(source.base_rate_bp / 100).toFixed(2)}%</AppText>
              </Pressable>
            ))}
          </ScrollView>
          {selectedSource ? <AppText size={11} color={palette.muted}>سيُحتسب معدل العمولة وفق إجمالي حجوزات المصدر في الشهر.</AppText> : null}
          <Field label="ملاحظات" value={notes} onChangeText={setNotes} placeholder="ملاحظات إضافية..." optional />
        </ScrollView>
      </KeyboardAvoidingView>
      <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 12) }]}>
        <PrimaryButton title={saving ? 'جارٍ الحفظ...' : bookingId ? 'حفظ التعديلات' : 'حفظ الحجز'} onPress={() => void submit()} disabled={saving} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.md, gap: 10, paddingBottom: 8 },
  back: { width: 42, height: 42, borderRadius: 15, backgroundColor: palette.surface, alignItems: 'center', justifyContent: 'center' },
  step: { borderRadius: radius.pill, backgroundColor: palette.mintSoft, paddingHorizontal: 11, paddingVertical: 6 },
  form: { padding: space.md, paddingBottom: 28, gap: 12 },
  sectionTitle: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 1 },
  sectionIcon: { width: 31, height: 31, borderRadius: 11, backgroundColor: palette.mintSoft, alignItems: 'center', justifyContent: 'center' },
  fieldLabel: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  inputError: { borderColor: palette.negative },
  hotelChoices: { flexDirection: 'row', gap: 8, paddingVertical: 2 },
  choice: { minWidth: 105, minHeight: 55, borderRadius: 15, backgroundColor: palette.surface, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderColor: palette.border, justifyContent: 'center', gap: 1 },
  choiceSelected: { backgroundColor: palette.primary, borderColor: palette.primary },
  addHotel: { minHeight: 50, borderRadius: radius.input, backgroundColor: palette.mintSoft, alignItems: 'center', justifyContent: 'center' },
  paymentMethods: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  paymentMethod: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 12, borderRadius: radius.pill, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border },
  quickDates: { flexDirection: 'row', gap: 8, marginTop: -4 },
  dateChip: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: radius.pill, backgroundColor: palette.mintSoft, paddingHorizontal: 11, paddingVertical: 7 },
  counterRow: { flexDirection: 'row', gap: 9 },
  counter: { flex: 1, minHeight: 84, backgroundColor: palette.surface, borderRadius: 16, borderWidth: 1, borderColor: palette.border, paddingHorizontal: 9, paddingVertical: 7, justifyContent: 'space-between' },
  counterActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  stepper: { width: 29, height: 29, borderRadius: 10, backgroundColor: palette.mintSoft, alignItems: 'center', justifyContent: 'center' },
  counterInput: { minWidth: 22, textAlign: 'center', color: palette.text, fontFamily: 'Cairo_700Bold', fontSize: 15 },
  sourceChoice: { minHeight: 50, borderRadius: 14, backgroundColor: palette.surface, paddingHorizontal: 11, paddingVertical: 7, borderWidth: 1, borderColor: palette.border, justifyContent: 'center', gap: 1 },
  bottomBar: { paddingHorizontal: space.md, paddingTop: 11, backgroundColor: palette.background, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.border },
});
