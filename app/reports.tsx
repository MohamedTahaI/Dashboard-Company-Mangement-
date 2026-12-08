import { useCallback, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { ChevronLeft, ChevronRight, Download, Share2 } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import { Cairo_400Regular } from '@expo-google-fonts/cairo';

import { AppText, SurfaceCard, pageStyles } from '@/src/components/ui';
import { DashboardSummary, getAnnualReport, getDashboardSummary, getReportRows, ReportRows } from '@/src/data/repository';
import { formatEgp } from '@/src/domain/money';
import { shiftMonth } from '@/src/domain/dates';
import { palette, radius, space } from '@/src/theme';

const monthNames = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const monthLabel = (month: string): string => {
  const [year, value] = month.split('-');
  return `${monthNames[Number(value) - 1]} ${year}`;
};
const periodLabel = (period: 'month' | 'year', month: string): string => period === 'month' ? monthLabel(month) : month.slice(0, 4);
const escapeHtml = (value: string): string => value.replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character] ?? character);

export default function ReportsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [month, setMonth] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  });
  const [period, setPeriod] = useState<'month' | 'year'>('month');
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [rows, setRows] = useState<ReportRows | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const requestId = useRef(0);

  const load = useCallback(async () => {
    const currentRequest = ++requestId.current;
    setError('');
    setLoading(true);
    try {
      if (period === 'year') {
        const annual = await getAnnualReport(Number(month.slice(0, 4)));
        if (currentRequest !== requestId.current) return;
        setSummary(annual.summary);
        setRows(annual.rows);
      } else {
        const [nextSummary, nextRows] = await Promise.all([getDashboardSummary(month), getReportRows(month)]);
        if (currentRequest !== requestId.current) return;
        setSummary(nextSummary);
        setRows(nextRows);
      }
    } catch (caught) {
      if (currentRequest === requestId.current) {
        setError(caught instanceof Error ? caught.message : 'تعذر تحميل التقرير.');
      }
    } finally {
      if (currentRequest === requestId.current) setLoading(false);
    }
  }, [month, period]);
  useFocusEffect(useCallback(() => {
    void load();
    return () => { requestId.current += 1; };
  }, [load]));

  const shareText = async () => {
    if (!summary || !rows) return;
    const text = [
      `تقرير ${periodLabel(period, month)} — ${summary.revenueBasis === 'invoiced' ? 'حسب الحجوزات' : 'حسب التحصيل'}`,
      `الإيرادات: ${formatEgp(summary.revenue)}`,
      `تكلفة الفنادق: ${formatEgp(summary.revenueBasis === 'invoiced' ? summary.hotelCost : summary.hotelPayments)}`,
      `العمولات: ${formatEgp(summary.commissionExpense)}`,
      `صافي الربح: ${formatEgp(summary.profit)}`,
      '',
      'الفنادق:',
      ...rows.hotels.map((hotel) => `${hotel.name}: ${hotel.bookings} حجز، مبيعات ${formatEgp(hotel.sales)}، تكلفة ${formatEgp(hotel.cost)}، محول ${formatEgp(hotel.remitted)}، رصيد ${formatEgp(hotel.balance)}`),
      '',
      'المصادر:',
      ...rows.sources.map((source) => `${source.name}: ${source.bookings} حجز، عمولة ${formatEgp(source.commission)}، مدفوع ${formatEgp(source.paid)}، مستحق ${formatEgp(source.due)}`),
    ].join('\n');
    try { await Share.share({ message: text, title: 'تقرير دليل' }); }
    catch (caught) { Alert.alert('تعذرت مشاركة التقرير', caught instanceof Error ? caught.message : 'حاول مرة أخرى.'); }
  };

  const exportPdf = async () => {
    if (!summary || !rows) return;
    try {
      const hotelRows = rows.hotels.map((hotel) => `<tr><td>${escapeHtml(hotel.name)}</td><td>${hotel.bookings}</td><td>${formatEgp(hotel.sales)}</td><td>${formatEgp(hotel.cost)}</td><td>${formatEgp(hotel.remitted)}</td><td>${formatEgp(hotel.balance)}</td></tr>`).join('');
      const sourceRows = rows.sources.map((source) => `<tr><td>${escapeHtml(source.name)}</td><td>${source.bookings}</td><td>${(source.rateBp / 100).toFixed(2)}%</td><td>${formatEgp(source.commission)}</td><td>${formatEgp(source.paid)}</td><td>${formatEgp(source.due)}</td></tr>`).join('');
      const bookingRows = rows.bookings.map((booking) => {
        const status = booking.status === 'confirmed' ? 'مؤكد' : booking.status === 'completed' ? 'مكتمل' : 'ملغي';
        const hotelName = booking.archived ? `${booking.hotelName} (مؤرشف)` : booking.hotelName;
        return `<tr><td>${escapeHtml(booking.clientName)}</td><td>${escapeHtml(hotelName)}</td><td>${escapeHtml(booking.sourceName || 'مباشر')}</td><td>${booking.arrivalDate.split('-').reverse().join('/')}</td><td>${status}</td><td>${formatEgp(booking.totalPrice)}</td><td>${formatEgp(booking.hotelCost)}</td><td>${formatEgp(booking.paid)}</td><td>${formatEgp(booking.balance)}</td></tr>`;
      }).join('');
      const paymentRows = rows.payments.map((payment) => {
        const kind = payment.kind === 'client' ? 'تحصيل من عميل' : payment.kind === 'hotel' ? 'تحويل لفندق' : 'سداد عمولة';
        return `<tr><td>${payment.date.split('-').reverse().join('/')}</td><td>${kind}</td><td>${escapeHtml(payment.partyName)}</td><td>${escapeHtml(payment.method)}</td><td>${formatEgp(payment.amount)}</td><td>${escapeHtml(payment.note)}</td></tr>`;
      }).join('');
      const fontAsset = Asset.fromModule(Cairo_400Regular);
      await fontAsset.downloadAsync();
      if (!fontAsset.localUri) throw new Error('ملف خط Cairo غير متاح على هذا الجهاز.');
      const fontBase64 = await new File(fontAsset.localUri).base64();
      const title = periodLabel(period, month);
      const html = `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><style>
      @font-face{font-family:Cairo;src:url(data:font/ttf;base64,${fontBase64})}
      body{font-family:Cairo,Arial,sans-serif;color:#14231D;padding:24px;line-height:1.6}
      h1{color:#0F3D2E;font-size:24px}h2{font-size:18px;margin-top:30px}
      .hero{background:#0F3D2E;color:white;padding:18px;border-radius:16px;margin:18px 0}
      .hero strong{display:block;color:#B5E3C5;font-size:24px;margin-top:6px}
      @page{size:A4 landscape;margin:12mm}
      table{width:100%;border-collapse:collapse;font-size:9px;page-break-inside:auto}
      thead{display:table-header-group}
      tr{page-break-inside:avoid}
      th,td{border-bottom:1px solid #E6E9E3;padding:6px;text-align:right;vertical-align:top}
      th{background:#E3F2E8;color:#1E5A44}
      </style><body><h1>تقرير ${escapeHtml(title)}</h1>
      <p>أساس التقرير: ${summary.revenueBasis === 'invoiced' ? 'الحجوزات المسجلة' : 'المبالغ المحصلة'}</p>
      <div class="hero">صافي الربح<strong>${formatEgp(summary.profit)}</strong></div>
      <p>الإيرادات: ${formatEgp(summary.revenue)} · التكلفة: ${formatEgp(summary.revenueBasis === 'invoiced' ? summary.hotelCost : summary.hotelPayments)} · العمولات: ${formatEgp(summary.commissionExpense)}</p>
      <h2>ملخص الفنادق</h2><table><thead><tr><th>الفندق</th><th>الحجوزات</th><th>المبيعات</th><th>التكلفة</th><th>المحول</th><th>الرصيد</th></tr></thead><tbody>${hotelRows}</tbody></table>
      <h2>ملخص المصادر والعمولات</h2><table><thead><tr><th>المصدر</th><th>الحجوزات</th><th>النسبة</th><th>العمولة</th><th>المدفوع</th><th>المستحق</th></tr></thead><tbody>${sourceRows}</tbody></table>
      <h2>تفاصيل الحجوزات (${rows.bookings.length})</h2><table><thead><tr><th>العميل</th><th>الفندق</th><th>المصدر</th><th>الوصول</th><th>الحالة</th><th>السعر</th><th>التكلفة</th><th>المحصل</th><th>المتبقي</th></tr></thead><tbody>${bookingRows || '<tr><td colspan="9">لا توجد حجوزات في هذه الفترة.</td></tr>'}</tbody></table>
      <h2>تفاصيل المدفوعات (${rows.payments.length})</h2><table><thead><tr><th>التاريخ</th><th>النوع</th><th>الجهة</th><th>طريقة الدفع</th><th>المبلغ</th><th>ملاحظات</th></tr></thead><tbody>${paymentRows || '<tr><td colspan="6">لا توجد مدفوعات في هذه الفترة.</td></tr>'}</tbody></table></body></html>`;
      const file = await Print.printToFileAsync({ html });
      if (!(await Sharing.isAvailableAsync())) throw new Error('مشاركة الملفات غير متاحة على هذا الجهاز.');
      await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf', dialogTitle: 'مشاركة التقرير' });
    } catch (caught) {
      Alert.alert('تعذر تصدير التقرير', caught instanceof Error ? caught.message : 'حاول مرة أخرى.');
    }
  };

  return (
    <View style={[pageStyles.page, { paddingTop: Math.max(insets.top, space.md) }]}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.back}><ChevronRight size={22} color={palette.text} /></Pressable>
        <View style={{ flex: 1 }}><AppText size={22} weight="bold">التقارير</AppText><AppText size={12} color={palette.muted}>ملخص الأداء والحسابات</AppText></View>
      </View>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.periodToggle}>
          <Pressable onPress={() => setPeriod('month')} style={[styles.periodOption, period === 'month' && styles.periodOptionSelected]}>
            <AppText size={12} weight="semi" color={period === 'month' ? '#FFFFFF' : palette.text}>شهري</AppText>
          </Pressable>
          <Pressable onPress={() => setPeriod('year')} style={[styles.periodOption, period === 'year' && styles.periodOptionSelected]}>
            <AppText size={12} weight="semi" color={period === 'year' ? '#FFFFFF' : palette.text}>سنوي</AppText>
          </Pressable>
        </View>
        <View style={styles.month}>
          <Pressable onPress={() => setMonth((value) => shiftMonth(value, period === 'month' ? -1 : -12))} style={styles.monthArrow}><ChevronRight size={20} color={palette.text} /></Pressable>
          <AppText weight="semi">{periodLabel(period, month)}</AppText>
          <Pressable onPress={() => setMonth((value) => shiftMonth(value, period === 'month' ? 1 : 12))} style={styles.monthArrow}><ChevronLeft size={20} color={palette.text} /></Pressable>
        </View>
        {loading ? <AppText size={12} color={palette.muted}>جارٍ تحميل التقرير...</AppText> : null}
        {error ? <AppText color={palette.negative}>{error}</AppText> : null}
        {summary ? (
          <>
            <View style={styles.hero}><AppText size={12} color="#D8E9DF">صافي الربح · {summary.revenueBasis === 'invoiced' ? 'حسب الحجوزات' : 'حسب التحصيل'}</AppText><AppText size={27} weight="bold" color="#FFFFFF" style={styles.money}>{formatEgp(summary.profit)}</AppText></View>
            <View style={styles.totals}>
              <SummaryLine title="الإيرادات" amount={summary.revenue} />
              <SummaryLine title="تكلفة الفنادق" amount={summary.revenueBasis === 'invoiced' ? summary.hotelCost : summary.hotelPayments} />
              <SummaryLine title="العمولات" amount={summary.commissionExpense} />
              <SummaryLine title="عدد الحجوزات" amount={summary.bookingCount} count />
            </View>
            <View>
              <AppText size={18} weight="bold" style={styles.section}>الفنادق</AppText>
              <SurfaceCard style={styles.table}>
                {rows?.hotels.map((hotel) => (
                  <View key={hotel.id} style={styles.tableRow}>
                    <View style={styles.rowTitle}><AppText size={13} weight="semi">{hotel.name}</AppText><AppText size={10} color={palette.muted}>{hotel.bookings} حجوزات</AppText></View>
                    <View style={styles.rowNumbers}><AppText size={11} style={styles.money}>{formatEgp(hotel.sales)}</AppText><AppText size={11} color={hotel.balance < 0 ? palette.positive : palette.negative} style={styles.money}>{formatEgp(hotel.balance)}</AppText></View>
                  </View>
                ))}
              </SurfaceCard>
            </View>
            <View>
              <AppText size={18} weight="bold" style={styles.section}>المصادر والعمولات</AppText>
              <SurfaceCard style={styles.table}>
                {rows?.sources.map((source) => (
                  <View key={source.id} style={styles.tableRow}>
                    <View style={styles.rowTitle}><AppText size={13} weight="semi">{source.name}</AppText><AppText size={10} color={palette.muted}>{source.bookings} حجوزات · {(source.rateBp / 100).toFixed(2)}%</AppText></View>
                    <View style={styles.rowNumbers}><AppText size={11} weight="semi" style={styles.money}>{formatEgp(source.commission)}</AppText><AppText size={11} color={source.due > 0 ? palette.negative : palette.positive} style={styles.money}>مستحق {formatEgp(source.due)}</AppText></View>
                  </View>
                ))}
              </SurfaceCard>
            </View>
            <View style={styles.actions}>
              <Pressable onPress={() => void shareText()} style={styles.share}><Share2 size={17} color={palette.primary} /><AppText color={palette.primary} weight="semi">مشاركة كنص</AppText></Pressable>
              <Pressable onPress={() => void exportPdf()} style={styles.pdf}><Download size={17} color="#FFFFFF" /><AppText color="#FFFFFF" weight="semi">تصدير PDF</AppText></Pressable>
            </View>
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

function SummaryLine({ title, amount, count = false }: { title: string; amount: number; count?: boolean }) {
  return <View style={styles.summaryLine}><AppText size={13} color={palette.muted}>{title}</AppText><AppText size={14} weight="bold" style={count ? undefined : styles.money}>{count ? amount : formatEgp(amount)}</AppText></View>;
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: space.md, paddingBottom: 8 },
  back: { width: 42, height: 42, borderRadius: 15, backgroundColor: palette.surface, alignItems: 'center', justifyContent: 'center' },
  content: { padding: space.md, paddingBottom: 40, gap: 14 },
  month: { minHeight: 48, borderRadius: radius.pill, backgroundColor: palette.surface, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 7 },
  periodToggle: { flexDirection: 'row', alignSelf: 'stretch', borderRadius: radius.pill, backgroundColor: palette.surface, padding: 4, gap: 4 },
  periodOption: { flex: 1, minHeight: 37, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  periodOptionSelected: { backgroundColor: palette.primary },
  monthArrow: { width: 36, height: 36, borderRadius: 18, backgroundColor: palette.mintSoft, alignItems: 'center', justifyContent: 'center' },
  hero: { minHeight: 123, backgroundColor: palette.forest, borderRadius: radius.card, justifyContent: 'center', padding: 18, gap: 5 },
  money: { writingDirection: 'ltr', textAlign: 'right', fontVariant: ['tabular-nums'] },
  totals: { backgroundColor: palette.surface, borderRadius: radius.card, paddingHorizontal: 15 },
  summaryLine: { minHeight: 51, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: palette.border },
  section: { marginBottom: 8 },
  table: { paddingVertical: 3 },
  tableRow: { minHeight: 63, flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: palette.border, gap: 8 },
  rowTitle: { flex: 1, gap: 2 },
  rowNumbers: { alignItems: 'flex-end', gap: 2 },
  actions: { flexDirection: 'row', gap: 9, marginTop: 1 },
  share: { flex: 1, minHeight: 50, borderRadius: radius.pill, backgroundColor: palette.mintSoft, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  pdf: { flex: 1, minHeight: 50, borderRadius: radius.pill, backgroundColor: palette.primary, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
});
