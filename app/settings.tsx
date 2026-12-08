import { useCallback, useEffect, useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ChevronRight, Download, RefreshCw, RotateCcw, Settings2, ShieldCheck } from 'lucide-react-native';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, SurfaceCard, pageStyles } from '@/src/components/ui';
import { clearGoogleSheetsPassword, hasGoogleSheetsPassword, saveGoogleSheetsPassword, syncWithGoogleSheets, validateAppsScriptUrl } from '@/src/data/googleSheets';
import { exportAllData, getSettings, getSources, hasDemoData, importAllData, removeDemoData, seedDemoData, updateSetting } from '@/src/data/repository';
import { palette, radius, space, type } from '@/src/theme';

type SettingsState = {
  agency_name: string;
  revenue_basis: 'invoiced' | 'collected';
  commission_basis: 'margin' | 'revenue';
  month_basis: 'arrival' | 'created';
  payment_methods: string[];
  default_nights: number;
  default_rooms: number;
  default_source_id: string | null;
};

function ChoiceRow({ title, description, selected, onPress }: { title: string; description: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.choiceRow}>
      <View style={[styles.radio, selected && styles.radioSelected]}>{selected ? <View style={styles.radioDot} /> : null}</View>
      <View style={{ flex: 1 }}><AppText size={14} weight="semi">{title}</AppText><AppText size={11} color={palette.muted}>{description}</AppText></View>
    </Pressable>
  );
}

export default function SettingsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [settings, setSettings] = useState<SettingsState | null>(null);
  const [methodsText, setMethodsText] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [sources, setSources] = useState<{ id: string; name: string }[]>([]);
  const [sheetsUrl, setSheetsUrl] = useState('');
  const [sheetsPassword, setSheetsPassword] = useState('');
  const [sheetsPasswordSaved, setSheetsPasswordSaved] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [demoHasData, setDemoHasData] = useState(false);
  const [demoAction, setDemoAction] = useState<'load' | 'remove' | null>(null);
  const [confirmDemoRemoval, setConfirmDemoRemoval] = useState(false);
  const [demoFeedback, setDemoFeedback] = useState<{ text: string; error: boolean } | null>(null);

  const load = useCallback(async () => {
    try {
      const [current, availableSources, hasExamples] = await Promise.all([getSettings(), getSources(), hasDemoData()]);
      setSources(availableSources);
      setDemoHasData(hasExamples);
      setSheetsUrl(typeof current.google_sheets_url === 'string' ? current.google_sheets_url : '');
      if (Platform.OS !== 'web') setSheetsPasswordSaved(await hasGoogleSheetsPassword());
      if (
        typeof current.agency_name !== 'string' ||
        (current.revenue_basis !== 'invoiced' && current.revenue_basis !== 'collected') ||
        (current.commission_basis !== 'margin' && current.commission_basis !== 'revenue') ||
        (current.month_basis !== 'arrival' && current.month_basis !== 'created') ||
        !Array.isArray(current.payment_methods) ||
        typeof current.default_nights !== 'number' ||
        typeof current.default_rooms !== 'number' ||
        (current.default_source_id !== null && typeof current.default_source_id !== 'string')
      ) {
        throw new Error('إعدادات التطبيق غير مكتملة أو تالفة.');
      }
      const next = {
        agency_name: current.agency_name,
        revenue_basis: current.revenue_basis,
        commission_basis: current.commission_basis,
        month_basis: current.month_basis,
        payment_methods: current.payment_methods.filter((item): item is string => typeof item === 'string'),
        default_nights: current.default_nights,
        default_rooms: current.default_rooms,
        default_source_id: current.default_source_id,
      } satisfies SettingsState;
      setSettings(next);
      setMethodsText(next.payment_methods.join('، '));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'تعذر تحميل الإعدادات.');
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  const saveSetting = async (key: keyof SettingsState, value: SettingsState[keyof SettingsState]) => {
    try {
      await updateSetting(key, value);
      await load();
    } catch (error) {
      Alert.alert('تعذر حفظ الإعداد', error instanceof Error ? error.message : 'حاول مرة أخرى.');
    }
  };

  const exportBackup = async () => {
    setSaving(true);
    try {
      const json = await exportAllData();
      const file = new File(Paths.document, `dalil-backup-${Date.now()}.json`);
      await file.write(json);
      if (!(await Sharing.isAvailableAsync())) throw new Error('مشاركة الملفات غير متاحة على هذا الجهاز.');
      await Sharing.shareAsync(file.uri, { mimeType: 'application/json', dialogTitle: 'مشاركة النسخة الاحتياطية' });
    } catch (error) {
      Alert.alert('تعذر تصدير النسخة', error instanceof Error ? error.message : 'حاول مرة أخرى.');
    } finally {
      setSaving(false);
    }
  };

  const restoreBackup = async () => {
    try {
      let content: string;
      try {
        if (Platform.OS === 'web') {
          const result = await DocumentPicker.getDocumentAsync({ type: 'application/json' });
          if (result.canceled) return;
          const pickedFile = result.assets[0].file;
          if (!pickedFile) throw new Error('تعذر فتح الملف المختار في المتصفح.');
          content = await pickedFile.text();
        } else {
          const result = await File.pickFileAsync({ mimeTypes: ['application/json'] });
          if (result.canceled) return;
          content = await result.result.text();
        }
      } catch (error) {
        Alert.alert('تعذر قراءة النسخة', error instanceof Error ? error.message : 'اختر ملف النسخة الاحتياطية وحاول مرة أخرى.');
        return;
      }
      Alert.alert('دمج النسخة الاحتياطية؟', 'ستُضاف السجلات غير الموجودة، ويُستخدم أحدث تحديث عند تكرار السجل. البيانات الحالية غير الموجودة في النسخة لن تُحذف.', [
        { text: 'إلغاء', style: 'cancel' },
        {
          text: 'دمج البيانات',
          onPress: () => {
            void (async () => {
              try {
                await importAllData(content);
                await load();
                Alert.alert('اكتمل الدمج', 'تم دمج النسخة الاحتياطية مع البيانات الموجودة.');
              } catch (error) {
                Alert.alert('تعذر استعادة النسخة', error instanceof Error ? error.message : 'تحقق من الملف وحاول مرة أخرى.');
              }
            })();
          },
        },
      ]);
    } catch (error) {
      Alert.alert('تعذر استعادة النسخة', error instanceof Error ? error.message : 'حاول مرة أخرى.');
    }
  };

  const seed = async () => {
    if (demoAction) return;
    setDemoAction('load');
    setDemoFeedback(null);
    try {
      const count = await seedDemoData();
      await load();
      setDemoFeedback({ text: `تم تحميل ${count} حجزاً تجريبياً مع بيانات الفنادق والمصادر والدفعات.`, error: false });
    } catch (error) {
      setDemoFeedback({
        text: error instanceof Error ? `تعذر تحميل البيانات التجريبية: ${error.message}` : 'تعذر تحميل البيانات التجريبية.',
        error: true,
      });
    } finally {
      setDemoAction(null);
    }
  };

  const removeDemo = async () => {
    if (demoAction) return;
    setDemoAction('remove');
    setDemoFeedback(null);
    try {
      const removed = await removeDemoData();
      await load();
      const total = removed.bookings + removed.payments + removed.otherRecords;
      const summary = total === 0
        ? 'لم يتم العثور على سجلات تجريبية نشطة لإزالتها.'
        : `تمت إزالة ${removed.bookings} حجزاً و${removed.payments} دفعة و${removed.otherRecords} من بيانات الفنادق والمصادر.`;
      const retained = removed.retainedResources > 0
        ? ` تم الإبقاء على ${removed.retainedResources} من الفنادق أو المصادر لارتباطها بسجلات أخرى.`
        : '';
      const retainedBookings = removed.retainedBookings > 0
        ? ` تم الإبقاء على ${removed.retainedBookings} حجزاً عليه دفعة غير تجريبية.`
        : '';
      setDemoFeedback({
        text: `${summary}${retained}${retainedBookings} حُفظت علامات الحذف لمزامنتها مع أجهزتك الأخرى.`,
        error: false,
      });
      setConfirmDemoRemoval(false);
    } catch (error) {
      setDemoFeedback({
        text: error instanceof Error ? `تعذر إزالة البيانات التجريبية: ${error.message}` : 'تعذر إزالة البيانات التجريبية.',
        error: true,
      });
    } finally {
      setDemoAction(null);
    }
  };

  const saveMethods = async () => {
    const methods = methodsText.split(/[،,]/).map((value) => value.trim()).filter(Boolean);
    await saveSetting('payment_methods', methods);
    setMessage('تم حفظ طرق الدفع.');
  };

  const saveSheetsConfig = async () => {
    try {
      const endpoint = validateAppsScriptUrl(sheetsUrl);
      if (sheetsPassword.trim()) {
        await saveGoogleSheetsPassword(sheetsPassword);
        setSheetsPasswordSaved(true);
        setSheetsPassword('');
      } else if (!sheetsPasswordSaved) {
        throw new Error('أدخل كلمة مرور الربط واحفظها أولاً.');
      }
      await updateSetting('google_sheets_url', endpoint);
      setSheetsUrl(endpoint);
      setMessage('تم حفظ إعدادات Google Sheets بأمان على هذا الجهاز.');
    } catch (error) {
      Alert.alert('تعذر حفظ إعدادات الربط', error instanceof Error ? error.message : 'حاول مرة أخرى.');
    }
  };

  const syncSheets = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      const endpoint = validateAppsScriptUrl(sheetsUrl);
      await syncWithGoogleSheets(endpoint);
      setMessage('اكتملت المزامنة ثنائية الاتجاه مع Google Sheets.');
    } catch (error) {
      Alert.alert('تعذرت مزامنة Google Sheets', error instanceof Error ? error.message : 'تحقق من الرابط وكلمة المرور والإنترنت.');
    } finally {
      setSyncing(false);
    }
  };

  const removeSheetsPassword = () => {
    Alert.alert('مسح كلمة مرور الربط؟', 'سيبقى رابط الجدول محفوظاً، وستحتاج إلى إدخال كلمة المرور مجدداً للمزامنة.', [
      { text: 'إلغاء', style: 'cancel' },
      {
        text: 'مسح كلمة المرور',
        style: 'destructive',
        onPress: () => {
          void clearGoogleSheetsPassword()
            .then(() => { setSheetsPasswordSaved(false); setMessage('تم مسح كلمة مرور الربط من الجهاز.'); })
            .catch((error: unknown) => Alert.alert('تعذر مسح كلمة المرور', error instanceof Error ? error.message : 'حاول مرة أخرى.'));
        },
      },
    ]);
  };

  if (!settings) {
    return (
      <View style={[pageStyles.page, { paddingTop: Math.max(insets.top, space.md), paddingHorizontal: space.md }]}>
        <View style={styles.header}>
          <Pressable onPress={() => router.back()} style={styles.back}><ChevronRight size={22} color={palette.text} /></Pressable>
          <View><AppText size={type.title} weight="bold">الإعدادات</AppText><AppText size={12} color={palette.muted}>{message || 'جارٍ تحميل الإعدادات...'}</AppText></View>
        </View>
      </View>
    );
  }

  return (
    <View style={[pageStyles.page, { paddingTop: Math.max(insets.top, space.md) }]}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.back}><ChevronRight size={22} color={palette.text} /></Pressable>
        <View><AppText size={type.title} weight="bold">الإعدادات</AppText><AppText size={12} color={palette.muted}>خصّص طريقة إدارة حساباتك</AppText></View>
      </View>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {message ? <AppText size={12} color={palette.positive}>{message}</AppText> : null}
        <SurfaceCard style={styles.group}>
          <View style={styles.groupHeading}><Settings2 size={17} color={palette.primary} /><AppText weight="bold">إعدادات الحساب</AppText></View>
          <AppText size={13} weight="semi">اسم المكتب</AppText>
          <TextInput value={settings.agency_name} onChangeText={(value) => setSettings((state) => state ? { ...state, agency_name: value } : state)} onEndEditing={() => void saveSetting('agency_name', settings.agency_name)} style={pageStyles.input} />
        </SurfaceCard>

        <SurfaceCard style={styles.group}>
          <AppText weight="bold">أساس الإيراد</AppText>
          <ChoiceRow title="قيمة الحجوزات" description="الإيراد حسب سعر الحجز، والتكلفة حسب تكلفة الفندق." selected={settings.revenue_basis === 'invoiced'} onPress={() => void saveSetting('revenue_basis', 'invoiced')} />
          <ChoiceRow title="المبالغ المحصلة" description="الإيراد والتكلفة حسب الدفعات المسجلة خلال الشهر." selected={settings.revenue_basis === 'collected'} onPress={() => void saveSetting('revenue_basis', 'collected')} />
        </SurfaceCard>

        <SurfaceCard style={styles.group}>
          <AppText weight="bold">أساس العمولة</AppText>
          <ChoiceRow title="هامش الربح" description="سعر الحجز مطروحاً منه تكلفة الفندق." selected={settings.commission_basis === 'margin'} onPress={() => void saveSetting('commission_basis', 'margin')} />
          <ChoiceRow title="إجمالي المبيعات" description="تُحسب العمولة على سعر الحجز بالكامل." selected={settings.commission_basis === 'revenue'} onPress={() => void saveSetting('commission_basis', 'revenue')} />
        </SurfaceCard>

        <SurfaceCard style={styles.group}>
          <AppText weight="bold">تحديد شهر الحجز</AppText>
          <ChoiceRow title="تاريخ الوصول" description="يُحتسب الحجز ضمن شهر الوصول." selected={settings.month_basis === 'arrival'} onPress={() => void saveSetting('month_basis', 'arrival')} />
          <ChoiceRow title="تاريخ إنشاء الحجز" description="يُحتسب الحجز ضمن شهر تسجيله." selected={settings.month_basis === 'created'} onPress={() => void saveSetting('month_basis', 'created')} />
        </SurfaceCard>

        <SurfaceCard style={styles.group}>
          <AppText weight="bold">طرق الدفع</AppText>
          <TextInput value={methodsText} onChangeText={setMethodsText} style={pageStyles.input} placeholder="نقداً، تحويل بنكي" />
          <Pressable onPress={() => void saveMethods()} style={styles.subtleButton}><AppText color={palette.primary} weight="semi">حفظ طرق الدفع</AppText></Pressable>
          <View style={styles.defaultsRow}>
            <View style={{ flex: 1 }}><AppText size={12} weight="semi">الليالي الافتراضية</AppText><TextInput value={String(settings.default_nights)} keyboardType="number-pad" onChangeText={(value) => setSettings((state) => state ? { ...state, default_nights: Number(value) || 1 } : state)} onEndEditing={() => void saveSetting('default_nights', settings.default_nights)} style={[pageStyles.input, styles.smallInput]} /></View>
            <View style={{ flex: 1 }}><AppText size={12} weight="semi">الغرف الافتراضية</AppText><TextInput value={String(settings.default_rooms)} keyboardType="number-pad" onChangeText={(value) => setSettings((state) => state ? { ...state, default_rooms: Number(value) || 1 } : state)} onEndEditing={() => void saveSetting('default_rooms', settings.default_rooms)} style={[pageStyles.input, styles.smallInput]} /></View>
          </View>
          <View style={{ gap: 7 }}>
            <AppText size={12} weight="semi">المصدر الافتراضي للحجوزات الجديدة</AppText>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.sourceDefaults}>
              <Pressable onPress={() => void saveSetting('default_source_id', null)} style={[styles.sourceChoice, settings.default_source_id === null && styles.sourceChoiceSelected]}>
                <AppText size={11} color={settings.default_source_id === null ? '#FFFFFF' : palette.text} weight="semi">بدون مصدر</AppText>
              </Pressable>
              {sources.map((source) => (
                <Pressable key={source.id} onPress={() => void saveSetting('default_source_id', source.id)} style={[styles.sourceChoice, settings.default_source_id === source.id && styles.sourceChoiceSelected]}>
                  <AppText size={11} color={settings.default_source_id === source.id ? '#FFFFFF' : palette.text} weight="semi">{source.name}</AppText>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </SurfaceCard>

        <SurfaceCard style={styles.group}>
          <View style={styles.groupHeading}><ShieldCheck size={17} color={palette.primary} /><AppText weight="bold">النسخ الاحتياطي</AppText></View>
          <AppText size={12} color={palette.muted}>صدّر بياناتك إلى ملف JSON، أو ادمج نسخة سابقة دون حذف السجلات الموجودة.</AppText>
          <Pressable onPress={() => void exportBackup()} disabled={saving} style={styles.actionButton}><Download size={17} color="#FFFFFF" /><AppText color="#FFFFFF" weight="bold">{saving ? 'جارٍ التصدير...' : 'تصدير نسخة احتياطية'}</AppText></Pressable>
          <Pressable onPress={() => void restoreBackup()} style={styles.secondaryButton}><RotateCcw size={17} color={palette.primary} /><AppText color={palette.primary} weight="semi">استعادة نسخة احتياطية</AppText></Pressable>
        </SurfaceCard>

        <SurfaceCard style={styles.group}>
          <View style={styles.groupHeading}><Settings2 size={17} color={palette.primary} /><AppText weight="bold">Google Sheets</AppText></View>
          <AppText size={12} color={palette.muted}>مزامنة ثنائية الاتجاه؛ أحدث تعديل يفوز، ولا تُحذف السجلات الغائبة عن الجدول. انسخ رابط /exec من Deploy ← Manage deployments. كلمة المرور محفوظة مشفرة على الجهاز ولا تدخل في النسخ الاحتياطية.</AppText>
          {Platform.OS === 'web' ? (
            <AppText size={12} color={palette.negative}>المزامنة متاحة من تطبيق Android أو iPhone فقط.</AppText>
          ) : (
            <>
              <AppText size={12} weight="semi">رابط النشر المنتهي بـ /exec</AppText>
              <TextInput value={sheetsUrl} onChangeText={setSheetsUrl} placeholder="https://script.google.com/macros/s/.../exec" autoCapitalize="none" autoCorrect={false} keyboardType="url" style={pageStyles.input} />
              <AppText size={12} weight="semi">كلمة مرور الربط</AppText>
              <TextInput value={sheetsPassword} onChangeText={setSheetsPassword} placeholder={sheetsPasswordSaved ? 'محفوظة بأمان؛ اتركها فارغة للإبقاء عليها' : '16 حرفاً أو أكثر'} autoCapitalize="none" autoCorrect={false} secureTextEntry style={pageStyles.input} />
              <AppText size={11} color={palette.muted}>أدخل نفس القيمة في Script Properties باسم SYNC_PASSWORD. لا تضع كلمة المرور في رابط النشر أو داخل الكود.</AppText>
              {sheetsPasswordSaved ? <AppText size={11} color={palette.positive}>كلمة مرور الربط محفوظة على هذا الجهاز.</AppText> : null}
              <Pressable onPress={() => void saveSheetsConfig()} style={styles.secondaryButton}><AppText color={palette.primary} weight="semi">حفظ إعدادات الربط</AppText></Pressable>
              <Pressable onPress={() => void syncSheets()} disabled={syncing} style={styles.actionButton}><RefreshCw size={17} color="#FFFFFF" /><AppText color="#FFFFFF" weight="bold">{syncing ? 'جارٍ المزامنة...' : 'مزامنة الآن'}</AppText></Pressable>
              {sheetsPasswordSaved ? <Pressable onPress={removeSheetsPassword} style={styles.subtleButton}><AppText color={palette.negative} weight="semi">مسح كلمة المرور من الجهاز</AppText></Pressable> : null}
            </>
          )}
        </SurfaceCard>

        {__DEV__ ? (
          <SurfaceCard style={styles.group}>
            <AppText weight="bold">بيانات التطوير</AppText>
            <AppText size={12} color={palette.muted}>أضف بيانات متنوعة لاختبار الحجوزات والدفعات والتقارير بجانب بياناتك الحالية. يمكن إزالة سجلات التجربة بأمان.</AppText>
            {demoHasData ? <AppText size={12} color={palette.positive}>توجد بيانات تجريبية نشطة في التطبيق.</AppText> : null}
            {demoFeedback ? <AppText size={12} color={demoFeedback.error ? palette.negative : palette.positive}>{demoFeedback.text}</AppText> : null}
            {!demoHasData ? (
              <Pressable onPress={() => void seed()} disabled={demoAction !== null} style={styles.secondaryButton}>
                <RefreshCw size={17} color={palette.primary} />
                <AppText color={palette.primary} weight="semi">{demoAction === 'load' ? 'جارٍ تحميل البيانات...' : 'تحميل بيانات تجريبية'}</AppText>
              </Pressable>
            ) : confirmDemoRemoval ? (
              <View style={styles.demoConfirmation}>
                <AppText size={12} color={palette.muted}>ستُزال سجلات التجربة فقط. لن تُحذف حجوزاتك أو مدفوعاتك، وسيُحتفظ بأي فندق أو مصدر تجريبي مرتبط بسجل غير تجريبي.</AppText>
                <View style={styles.demoConfirmationActions}>
                  <Pressable onPress={() => void removeDemo()} disabled={demoAction !== null} style={styles.dangerButton}>
                    <AppText color="#FFFFFF" weight="semi">{demoAction === 'remove' ? 'جارٍ الإزالة...' : 'تأكيد الإزالة'}</AppText>
                  </Pressable>
                  <Pressable onPress={() => setConfirmDemoRemoval(false)} disabled={demoAction !== null} style={styles.secondaryButton}>
                    <AppText color={palette.primary} weight="semi">إلغاء</AppText>
                  </Pressable>
                </View>
              </View>
            ) : (
              <Pressable onPress={() => setConfirmDemoRemoval(true)} disabled={demoAction !== null} style={styles.dangerOutlineButton}>
                <AppText color={palette.negative} weight="semi">إزالة البيانات التجريبية</AppText>
              </Pressable>
            )}
          </SurfaceCard>
        ) : null}
        <View style={{ height: 20 }} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: space.md, paddingBottom: 8 },
  back: { width: 42, height: 42, borderRadius: 15, backgroundColor: palette.surface, alignItems: 'center', justifyContent: 'center' },
  content: { padding: space.md, paddingBottom: 36, gap: 12 },
  group: { gap: 10 },
  groupHeading: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  choiceRow: { minHeight: 55, flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.border, paddingTop: 8 },
  radio: { width: 19, height: 19, borderRadius: 10, borderWidth: 1.5, borderColor: '#B8C2BB', alignItems: 'center', justifyContent: 'center' },
  radioSelected: { borderColor: palette.primary },
  radioDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: palette.primary },
  subtleButton: { alignSelf: 'flex-start', borderRadius: radius.pill, backgroundColor: palette.mintSoft, paddingHorizontal: 15, paddingVertical: 8 },
  defaultsRow: { flexDirection: 'row', gap: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.border, paddingTop: 10 },
  smallInput: { minHeight: 46, marginTop: 5 },
  actionButton: { minHeight: 52, borderRadius: radius.pill, backgroundColor: palette.primary, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 3 },
  secondaryButton: { minHeight: 50, borderRadius: radius.pill, backgroundColor: palette.mintSoft, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 2 },
  demoConfirmation: { gap: 8, borderRadius: radius.input, backgroundColor: palette.background, padding: 12 },
  demoConfirmationActions: { flexDirection: 'row', gap: 8 },
  dangerButton: { flex: 1, minHeight: 46, borderRadius: radius.pill, backgroundColor: palette.negative, alignItems: 'center', justifyContent: 'center' },
  dangerOutlineButton: { minHeight: 48, borderRadius: radius.pill, borderWidth: 1, borderColor: palette.negative, alignItems: 'center', justifyContent: 'center' },
  sourceDefaults: { flexDirection: 'row', gap: 7 },
  sourceChoice: { minHeight: 36, borderRadius: radius.pill, backgroundColor: palette.background, paddingHorizontal: 11, justifyContent: 'center' },
  sourceChoiceSelected: { backgroundColor: palette.primary },
});
