import { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, PrimaryButton, pageStyles } from '@/src/components/ui';
import { createHotel, getHotelDetails, updateHotel } from '@/src/data/repository';
import { palette, space, type } from '@/src/theme';

export default function NewHotelScreen() {
  const params = useLocalSearchParams<{ id?: string }>();
  const hotelId = typeof params.id === 'string' ? params.id : undefined;
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!hotelId) return;
    void getHotelDetails(hotelId)
      .then((hotel) => {
        if (!hotel) throw new Error('الفندق غير موجود.');
        setName(hotel.name);
        setCity(hotel.city);
        setContactName(hotel.contact_name);
        setContactPhone(hotel.contact_phone);
        setNotes(hotel.notes);
      })
      .catch((error: unknown) => Alert.alert('تعذر تحميل بيانات الفندق', error instanceof Error ? error.message : 'حاول مرة أخرى.'));
  }, [hotelId]);

  const save = async () => {
    if (saving) return;
    if (!name.trim()) {
      Alert.alert('اسم الفندق مطلوب', 'أدخل اسم الفندق للمتابعة.');
      return;
    }
    setSaving(true);
    try {
      if (hotelId) await updateHotel(hotelId, { name, city, contactName, contactPhone, notes });
      else await createHotel({ name, city, contactName, contactPhone, notes });
      router.back();
    } catch (error) {
      Alert.alert('تعذر حفظ الفندق', error instanceof Error ? error.message : 'حاول مرة أخرى.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={[pageStyles.page, { paddingTop: Math.max(insets.top, space.md) }]}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.back}><ChevronRight size={22} color={palette.text} /></Pressable>
        <View><AppText size={type.title} weight="bold">{hotelId ? 'تعديل الفندق' : 'إضافة فندق'}</AppText><AppText size={12} color={palette.muted}>سجّل بيانات الفندق للتعامل معه</AppText></View>
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
          <View style={pageStyles.formField}><AppText size={14} weight="semi">اسم الفندق</AppText><TextInput value={name} onChangeText={setName} placeholder="مثال: فندق النخيل" style={pageStyles.input} /></View>
          <View style={pageStyles.formField}><AppText size={14} weight="semi">المدينة</AppText><TextInput value={city} onChangeText={setCity} placeholder="القاهرة" style={pageStyles.input} /></View>
          <View style={pageStyles.formField}><AppText size={14} weight="semi">اسم جهة الاتصال</AppText><TextInput value={contactName} onChangeText={setContactName} placeholder="اختياري" style={pageStyles.input} /></View>
          <View style={pageStyles.formField}><AppText size={14} weight="semi">رقم الهاتف</AppText><TextInput value={contactPhone} onChangeText={setContactPhone} placeholder="اختياري" keyboardType="phone-pad" style={pageStyles.input} /></View>
          <View style={pageStyles.formField}><AppText size={14} weight="semi">ملاحظات</AppText><TextInput value={notes} onChangeText={setNotes} placeholder="اختياري" multiline style={[pageStyles.input, styles.notes]} /></View>
        </ScrollView>
      </KeyboardAvoidingView>
      <View style={[styles.bottom, { paddingBottom: Math.max(insets.bottom, 12) }]}><PrimaryButton title={saving ? 'جارٍ الحفظ...' : hotelId ? 'حفظ التعديلات' : 'حفظ الفندق'} onPress={() => void save()} disabled={saving} /></View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: space.md, paddingBottom: 8 },
  back: { width: 42, height: 42, borderRadius: 15, backgroundColor: palette.surface, alignItems: 'center', justifyContent: 'center' },
  form: { padding: space.md, gap: 14 },
  notes: { minHeight: 100, textAlignVertical: 'top', paddingTop: 12 },
  bottom: { paddingHorizontal: space.md, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.border },
});
