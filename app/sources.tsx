import { useCallback, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Archive, ChevronLeft, ChevronRight, Handshake, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, SurfaceCard, pageStyles } from '@/src/components/ui';
import { closeCommissionMonth, createSource, getPaymentMethods, getReportRows, getSourceDetails, recordCommissionPayment, ReportRows, setSourceActive, updateSource } from '@/src/data/repository';
import { parseDate, shiftMonth } from '@/src/domain/dates';
import { formatEgp, parseEgp } from '@/src/domain/money';
import { palette, radius, space } from '@/src/theme';

type SourceKind = 'salesperson' | 'broker' | 'direct';
type TierInput = { minBookings: string; rate: string };
const monthNames = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const kinds: { value: SourceKind; label: string }[] = [
  { value: 'salesperson', label: 'مندوب مبيعات' },
  { value: 'broker', label: 'وسيط' },
  { value: 'direct', label: 'حجز مباشر' },
];

function formatMonth(month: string): string {
  const [year, value] = month.split('-');
  return `${monthNames[Number(value) - 1]} ${year}`;
}

function currentMonth(): string {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function todayText(): string {
  const date = new Date();
  return `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`;
}

function percentageToBasisPoints(value: string): number | null {
  const normalized = value.trim().replace(',', '.');
  if (!/^\d+(?:\.\d{0,2})?$/.test(normalized)) return null;
  const [whole, fraction = ''] = normalized.split('.');
  return Number(whole) * 100 + Number((fraction + '00').slice(0, 2));
}

export default function SourcesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [report, setReport] = useState<ReportRows | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editingSourceId, setEditingSourceId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [kind, setKind] = useState<SourceKind>('salesperson');
  const [baseRate, setBaseRate] = useState('');
  const [tiers, setTiers] = useState<TierInput[]>([]);
  const [month, setMonth] = useState(currentMonth);
  const [payoutSourceId, setPayoutSourceId] = useState('');
  const [payoutAmount, setPayoutAmount] = useState('');
  const [paymentMethods, setPaymentMethods] = useState<string[]>([]);
  const [paymentMethod, setPaymentMethod] = useState('');
  const [paymentDate, setPaymentDate] = useState(todayText);

  const load = useCallback(async () => {
    try {
      const [currentReport, methods] = await Promise.all([getReportRows(month), getPaymentMethods()]);
      setReport(currentReport);
      setPaymentMethods(methods);
      setPaymentMethod((current) => methods.includes(current) ? current : methods[0] ?? '');
    } catch (error) {
      Alert.alert('تعذر تحميل المصادر', error instanceof Error ? error.message : 'حاول مرة أخرى.');
    }
  }, [month]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const save = async () => {
    const baseRateBp = percentageToBasisPoints(baseRate);
    const parsedTiers = tiers.map((tier) => ({
      minBookings: Number(tier.minBookings),
      rateBp: percentageToBasisPoints(tier.rate),
    }));
    if (!name.trim()) {
      Alert.alert('بيانات ناقصة', 'أدخل اسم المصدر.');
      return;
    }
    if (baseRateBp === null || baseRateBp > 10_000 || parsedTiers.some((tier) => tier.rateBp === null || tier.rateBp > 10_000 || !Number.isSafeInteger(tier.minBookings))) {
      Alert.alert('نسبة غير صحيحة', 'تحقق من النسبة الأساسية وشرائح العمولة.');
      return;
    }
    try {
      const input = {
        name,
        phone,
        kind,
        baseRateBp,
        tiers: parsedTiers.map((tier) => ({ minBookings: tier.minBookings, rateBp: tier.rateBp as number })),
      };
      if (editingSourceId) await updateSource({ id: editingSourceId, ...input });
      else await createSource(input);
      setName('');
      setPhone('');
      setBaseRate('');
      setTiers([]);
      setEditingSourceId(null);
      setShowForm(false);
      await load();
    } catch (error) {
      Alert.alert('تعذر حفظ المصدر', error instanceof Error ? error.message : 'حاول مرة أخرى.');
    }
  };

  const editSource = async (sourceId: string) => {
    try {
      const source = await getSourceDetails(sourceId);
      if (!source) throw new Error('المصدر غير موجود.');
      setEditingSourceId(source.id);
      setName(source.name);
      setPhone(source.phone);
      setKind(source.kind);
      setBaseRate((source.base_rate_bp / 100).toFixed(2));
      setTiers(source.tiers.map((tier) => ({
        minBookings: String(tier.min_bookings),
        rate: (tier.rate_bp / 100).toFixed(2),
      })));
      setShowForm(true);
    } catch (error) {
      Alert.alert('تعذر تحميل بيانات المصدر', error instanceof Error ? error.message : 'حاول مرة أخرى.');
    }
  };

  const toggleSource = (sourceId: string, active: boolean) => {
    const update = () => {
      void setSourceActive(sourceId, !active)
        .then(load)
        .catch((error: unknown) => Alert.alert('تعذر تحديث المصدر', error instanceof Error ? error.message : 'حاول مرة أخرى.'));
    };
    if (active) {
      Alert.alert('إيقاف المصدر', 'لن يظهر المصدر في الحجوزات الجديدة، وستظل بياناته وتقاريره محفوظة.', [
        { text: 'إلغاء', style: 'cancel' },
        { text: 'إيقاف', style: 'destructive', onPress: update },
      ]);
    } else {
      update();
    }
  };

  const payCommission = async (sourceId: string) => {
    const amount = parseEgp(payoutAmount);
    if (amount === null || amount <= 0) {
      Alert.alert('مبلغ غير صحيح', 'أدخل مبلغ العمولة بشكل صحيح.');
      return;
    }
    const isoDate = parseDate(paymentDate);
    if (!isoDate) {
      Alert.alert('تاريخ غير صحيح', 'أدخل تاريخ الصرف بصيغة يوم/شهر/سنة.');
      return;
    }
    try {
      await recordCommissionPayment(sourceId, month, amount, paymentMethod, isoDate);
      setPayoutAmount('');
      setPayoutSourceId('');
      await load();
    } catch (error) {
      Alert.alert('تعذر صرف العمولة', error instanceof Error ? error.message : 'حاول مرة أخرى.');
    }
  };

  const closeMonth = () => {
    Alert.alert('إغلاق شهر العمولات', `سيتم تثبيت عمولات ${formatMonth(month)} حسب الحجوزات والشرائح الحالية، ولن يمكن إغلاقه مرة أخرى.`, [
      { text: 'إلغاء', style: 'cancel' },
      {
        text: 'إغلاق الشهر',
        onPress: () => {
          void closeCommissionMonth(month)
            .then(load)
            .catch((error: unknown) => Alert.alert('تعذر إغلاق الشهر', error instanceof Error ? error.message : 'حاول مرة أخرى.'));
        },
      },
    ]);
  };

  return (
    <View style={[pageStyles.page, { paddingTop: Math.max(insets.top, space.md) }]}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.back}><ChevronRight size={22} color={palette.text} /></Pressable>
        <View style={{ flex: 1 }}><AppText size={22} weight="bold">المصادر والعمولات</AppText><AppText size={12} color={palette.muted}>تابع أداء المصادر ومستحقاتها</AppText></View>
        <Pressable onPress={() => {
          if (showForm) {
            setEditingSourceId(null);
            setName('');
            setPhone('');
            setBaseRate('');
            setTiers([]);
          }
          setShowForm((value) => !value);
        }} style={styles.addButton}><Plus size={20} color="#FFFFFF" /></Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <View style={styles.monthSelector}>
          <Pressable accessibilityRole="button" accessibilityLabel="الشهر التالي" onPress={() => setMonth((value) => shiftMonth(value, 1))} style={styles.monthArrow}>
            <ChevronLeft size={18} color={palette.primary} />
          </Pressable>
          <AppText size={14} weight="bold">{formatMonth(month)}</AppText>
          <Pressable accessibilityRole="button" accessibilityLabel="الشهر السابق" onPress={() => setMonth((value) => shiftMonth(value, -1))} style={styles.monthArrow}>
            <ChevronRight size={18} color={palette.primary} />
          </Pressable>
        </View>
        {report?.commissionClosedAt ? (
          <SurfaceCard style={styles.closedNotice}><AppText size={12} color={palette.positive} weight="semi">تم إغلاق الشهر وتثبيت العمولات.</AppText></SurfaceCard>
        ) : (
          <Pressable onPress={closeMonth} style={styles.closeMonthButton}>
            <AppText size={12} color="#FFFFFF" weight="bold">إغلاق عمولات الشهر</AppText>
          </Pressable>
        )}
        {showForm ? (
          <SurfaceCard style={styles.form}>
            <AppText size={17} weight="bold">{editingSourceId ? 'تعديل المصدر' : 'إضافة مصدر جديد'}</AppText>
            <TextInput value={name} onChangeText={setName} placeholder="اسم المصدر" style={pageStyles.input} />
            <TextInput value={phone} onChangeText={setPhone} placeholder="رقم الهاتف (اختياري)" keyboardType="phone-pad" style={pageStyles.input} />
            <AppText size={13} weight="semi">نوع المصدر</AppText>
            <View style={styles.kindRow}>
              {kinds.map((item) => <Pressable key={item.value} onPress={() => setKind(item.value)} style={[styles.kindChip, kind === item.value && styles.kindSelected]}><AppText size={11} weight="semi" color={kind === item.value ? '#FFFFFF' : palette.text}>{item.label}</AppText></Pressable>)}
            </View>
            <View style={styles.rateRow}><AppText size={13} weight="semi">النسبة الأساسية</AppText><TextInput value={baseRate} onChangeText={setBaseRate} keyboardType="decimal-pad" placeholder="5.00%" style={[pageStyles.input, styles.rateInput]} /></View>
            <View style={styles.tierHeader}><AppText size={13} weight="semi">شرائح العمولة</AppText><Pressable onPress={() => setTiers((current) => [...current, { minBookings: '', rate: '' }])} style={styles.tierAdd}><Plus size={15} color={palette.primary} /><AppText size={11} color={palette.primary} weight="semi">إضافة شريحة</AppText></Pressable></View>
            {tiers.map((tier, index) => (
              <View key={`tier-${index}`} style={styles.tierRow}>
                <TextInput value={tier.minBookings} onChangeText={(value) => setTiers((current) => current.map((item, row) => row === index ? { ...item, minBookings: value } : item))} keyboardType="number-pad" placeholder="من عدد حجوزات" style={[pageStyles.input, styles.tierInput]} />
                <TextInput value={tier.rate} onChangeText={(value) => setTiers((current) => current.map((item, row) => row === index ? { ...item, rate: value } : item))} keyboardType="decimal-pad" placeholder="النسبة %" style={[pageStyles.input, styles.tierInput]} />
                <Pressable onPress={() => setTiers((current) => current.filter((_, row) => row !== index))} style={styles.removeTier}><Trash2 size={16} color={palette.negative} /></Pressable>
              </View>
            ))}
            <Pressable onPress={() => void save()} style={styles.saveButton}><AppText color="#FFFFFF" weight="bold">{editingSourceId ? 'حفظ التعديلات' : 'حفظ المصدر'}</AppText></Pressable>
          </SurfaceCard>
        ) : null}

        {report?.sources.map((source) => (
          <SurfaceCard key={source.id} style={styles.sourceCard}>
            <View style={styles.sourceHeader}>
              <View style={styles.sourceIcon}><Handshake size={18} color={palette.primary} /></View>
              <View style={{ flex: 1 }}><AppText weight="bold">{source.name}</AppText><AppText size={11} color={palette.muted}>{source.bookings} حجوزات هذا الشهر</AppText></View>
              <View style={styles.rateBadge}><AppText size={10} color={palette.primary} weight="semi">{(source.rateBp / 100).toFixed(2)}%</AppText></View>
              <Pressable accessibilityRole="button" accessibilityLabel="تعديل المصدر" onPress={() => void editSource(source.id)} style={styles.iconButton}><Pencil size={15} color={palette.primary} /></Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={source.active ? 'إيقاف المصدر' : 'إعادة تفعيل المصدر'} onPress={() => toggleSource(source.id, Boolean(source.active))} style={styles.iconButton}>
                {source.active ? <Archive size={15} color={palette.negative} /> : <RotateCcw size={15} color={palette.primary} />}
              </Pressable>
            </View>
            <View style={styles.breakdown}>
              <View><AppText size={10} color={palette.muted}>إجمالي العمولة</AppText><AppText size={13} weight="semi" style={styles.money}>{formatEgp(source.commission)}</AppText></View>
              <View><AppText size={10} color={palette.muted}>المدفوع</AppText><AppText size={13} weight="semi" style={styles.money}>{formatEgp(source.paid)}</AppText></View>
              <View><AppText size={10} color={palette.muted}>المستحق</AppText><AppText size={13} weight="bold" color={source.due > 0 ? palette.negative : palette.positive} style={styles.money}>{formatEgp(source.due)}</AppText></View>
            </View>
            {source.due > 0 ? (
              <>
                <Pressable onPress={() => { setPayoutSourceId(source.id); setPayoutAmount(formatEgp(source.due).replace(' ج.م', '').replace(/,/g, '')); }} style={styles.payoutButton}>
                  <AppText size={12} color={palette.primary} weight="semi">صرف عمولة</AppText>
                </Pressable>
                {payoutSourceId === source.id ? (
                  <View style={styles.payoutForm}>
                    <TextInput value={payoutAmount} onChangeText={setPayoutAmount} keyboardType="decimal-pad" placeholder="مبلغ الصرف" style={[pageStyles.input, styles.payoutInput]} />
                    <TextInput value={paymentDate} onChangeText={setPaymentDate} placeholder="تاريخ الصرف: يوم/شهر/سنة" style={pageStyles.input} />
                    <View style={styles.methodList}>
                      {paymentMethods.map((method) => (
                        <Pressable key={method} onPress={() => setPaymentMethod(method)} style={[styles.methodChip, paymentMethod === method && styles.methodSelected]}>
                          <AppText size={10} weight="semi" color={paymentMethod === method ? '#FFFFFF' : palette.text}>{method}</AppText>
                        </Pressable>
                      ))}
                    </View>
                    <Pressable onPress={() => void payCommission(source.id)} style={styles.payoutConfirm}><AppText size={12} color="#FFFFFF" weight="bold">تأكيد الصرف</AppText></Pressable>
                  </View>
                ) : null}
              </>
            ) : null}
          </SurfaceCard>
        ))}
        {report?.sources.length === 0 ? <SurfaceCard><AppText color={palette.muted}>لا توجد مصادر مسجلة بعد.</AppText></SurfaceCard> : null}
        <AppText size={11} color={palette.muted} style={styles.rule}>تُطبق أعلى شريحة تحقق حد الحجوزات على كامل حجوزات المصدر في الشهر.</AppText>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: space.md, paddingBottom: 8 },
  back: { width: 42, height: 42, borderRadius: 15, backgroundColor: palette.surface, alignItems: 'center', justifyContent: 'center' },
  addButton: { width: 40, height: 40, borderRadius: 14, backgroundColor: palette.primary, alignItems: 'center', justifyContent: 'center' },
  iconButton: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 11, backgroundColor: palette.mintSoft },
  content: { padding: space.md, paddingBottom: 40, gap: 11 },
  monthSelector: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8, backgroundColor: palette.surface, borderRadius: radius.input },
  monthArrow: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.mintSoft, borderRadius: radius.pill },
  closeMonthButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.forest, borderRadius: radius.pill },
  closedNotice: { alignItems: 'center', paddingVertical: 11, backgroundColor: palette.mintSoft },
  form: { gap: 10 },
  kindRow: { flexDirection: 'row', gap: 6 },
  kindChip: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, backgroundColor: palette.background, paddingHorizontal: 7 },
  kindSelected: { backgroundColor: palette.primary },
  rateRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  rateInput: { width: 126, minHeight: 46 },
  tierHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  tierAdd: { flexDirection: 'row', alignItems: 'center', gap: 3, borderRadius: radius.pill, backgroundColor: palette.mintSoft, paddingHorizontal: 9, paddingVertical: 6 },
  tierRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  tierInput: { flex: 1, minHeight: 46, paddingHorizontal: 8, fontSize: 12 },
  removeTier: { width: 37, height: 40, borderRadius: 12, backgroundColor: '#F9E9E5', alignItems: 'center', justifyContent: 'center' },
  saveButton: { minHeight: 50, borderRadius: radius.pill, backgroundColor: palette.primary, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  sourceCard: { gap: 12 },
  sourceHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  sourceIcon: { width: 40, height: 40, borderRadius: 14, backgroundColor: palette.mintSoft, alignItems: 'center', justifyContent: 'center' },
  rateBadge: { backgroundColor: palette.mintSoft, borderRadius: radius.pill, paddingHorizontal: 9, paddingVertical: 5 },
  breakdown: { flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.border, paddingTop: 9 },
  money: { writingDirection: 'ltr', textAlign: 'right', fontVariant: ['tabular-nums'] },
  rule: { textAlign: 'center', lineHeight: 20, marginTop: 4 },
  payoutButton: { alignSelf: 'flex-start', borderRadius: radius.pill, backgroundColor: palette.mintSoft, paddingHorizontal: 13, paddingVertical: 8 },
  payoutForm: { gap: 8 },
  payoutInput: { flex: 1, minHeight: 45 },
  methodList: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  methodChip: { minHeight: 34, justifyContent: 'center', paddingHorizontal: 10, borderRadius: radius.pill, backgroundColor: palette.background, borderWidth: 1, borderColor: palette.border },
  methodSelected: { backgroundColor: palette.primary, borderColor: palette.primary },
  payoutConfirm: { minHeight: 45, borderRadius: radius.pill, backgroundColor: palette.primary, paddingHorizontal: 15, alignItems: 'center', justifyContent: 'center' },
});
