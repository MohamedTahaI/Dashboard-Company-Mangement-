import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

import { exportAllData, importAllData } from './repository';

const PASSWORD_KEY = 'dalil.google-sheets.password';
const MIN_PASSWORD_LENGTH = 16;

function assertNativePlatform(): void {
  if (Platform.OS === 'web') throw new Error('مزامنة Google Sheets متاحة من تطبيق الهاتف فقط.');
}

export function validateAppsScriptUrl(value: string): string {
  const trimmed = value.trim();
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error('أدخل رابط نشر Apps Script الصحيح.');
  }
  if (url.protocol !== 'https:' || url.hostname !== 'script.google.com' ||
    !/^\/macros\/s\/[^/]+\/exec\/?$/.test(url.pathname) || url.search || url.hash) {
    throw new Error('استخدم رابط تطبيق الويب المنشور المنتهي بـ /exec.');
  }
  return url.toString();
}

export async function hasGoogleSheetsPassword(): Promise<boolean> {
  assertNativePlatform();
  return Boolean(await SecureStore.getItemAsync(PASSWORD_KEY));
}

export async function saveGoogleSheetsPassword(password: string): Promise<void> {
  assertNativePlatform();
  const value = password.trim();
  if (value.length < MIN_PASSWORD_LENGTH) throw new Error('استخدم كلمة مرور ربط من 16 حرفاً أو أكثر.');
  await SecureStore.setItemAsync(PASSWORD_KEY, value);
}

export async function clearGoogleSheetsPassword(): Promise<void> {
  assertNativePlatform();
  await SecureStore.deleteItemAsync(PASSWORD_KEY);
}

export async function syncWithGoogleSheets(endpoint: string): Promise<void> {
  assertNativePlatform();
  const url = validateAppsScriptUrl(endpoint);
  const password = await SecureStore.getItemAsync(PASSWORD_KEY);
  if (!password) throw new Error('احفظ كلمة مرور الربط أولاً.');

  const data = JSON.parse(await exportAllData()) as unknown;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30_000);
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'sync', password, data }),
      signal: controller.signal,
    });
  } catch (error) {
    if (controller.signal.aborted) throw new Error('انتهت مهلة الاتصال. تحقق من الإنترنت ورابط النشر.');
    throw error;
  } finally {
    clearTimeout(timeout);
  }

  const responseText = await response.text();
  if (!response.ok) throw new Error(`تعذر الاتصال بخدمة Google Sheets (${response.status}).`);
  let result: unknown;
  try {
    result = JSON.parse(responseText) as unknown;
  } catch {
    throw new Error('رد Apps Script ليس JSON صالحاً. تحقق من رابط /exec وإعداد النشر.');
  }
  if (typeof result !== 'object' || result === null || Array.isArray(result)) {
    throw new Error('استجابة Apps Script غير صالحة.');
  }
  const reply = result as Record<string, unknown>;
  if (reply.ok !== true) {
    throw new Error(typeof reply.error === 'string' ? reply.error : 'رفض Apps Script طلب المزامنة.');
  }
  if (typeof reply.data !== 'object' || reply.data === null || Array.isArray(reply.data)) {
    throw new Error('لم تتضمن استجابة Apps Script بيانات المزامنة.');
  }
  await importAllData(JSON.stringify(reply.data), 'merge');
}
