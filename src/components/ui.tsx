import { PropsWithChildren } from 'react';
import { Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';

import { palette, radius, space, type } from '@/src/theme';

type AppTextProps = PropsWithChildren<{
  size?: number;
  color?: string;
  weight?: 'regular' | 'semi' | 'bold';
  style?: object;
  numberOfLines?: number;
}>;

const fontForWeight = {
  regular: 'Cairo_400Regular',
  semi: 'Cairo_600SemiBold',
  bold: 'Cairo_700Bold',
} as const;

export function AppText({ children, size = type.body, color = palette.text, weight = 'regular', style, numberOfLines }: AppTextProps) {
  return (
    <Text
      numberOfLines={numberOfLines}
      style={[{ color, fontFamily: fontForWeight[weight], fontSize: size, writingDirection: 'rtl' }, style]}
    >
      {children}
    </Text>
  );
}

export function SurfaceCard({ children, style }: PropsWithChildren<{ style?: ViewStyle }>) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function PageHeader({ title, subtitle, onBack }: { title: string; subtitle?: string; onBack?: () => void }) {
  return (
    <View style={styles.pageHeader}>
      {onBack ? (
        <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel="رجوع" style={styles.backButton}>
          <ChevronRight size={22} color={palette.text} />
        </Pressable>
      ) : null}
      <View style={styles.headerCopy}>
        <AppText size={type.title} weight="bold">{title}</AppText>
        {subtitle ? <AppText size={type.caption} color={palette.muted}>{subtitle}</AppText> : null}
      </View>
    </View>
  );
}

export function SectionHeading({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <View style={styles.sectionHeading}>
      <AppText size={type.section} weight="bold">{title}</AppText>
      {action ? (
        <Pressable onPress={onAction} style={styles.sectionAction}>
          <AppText size={type.caption} color={palette.primary} weight="semi">{action}</AppText>
          <ChevronLeft size={16} color={palette.primary} />
        </Pressable>
      ) : null}
    </View>
  );
}

export function PrimaryButton({ title, onPress, icon, style, disabled }: {
  title: string;
  onPress: () => void;
  icon?: React.ReactNode;
  style?: ViewStyle;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.primaryButton, style, disabled && styles.disabled, pressed && !disabled && styles.pressed]}
    >
      {icon}
      <AppText color="#FFFFFF" weight="bold">{title}</AppText>
    </Pressable>
  );
}

export function EmptyState({ title, description, action, onAction }: {
  title: string;
  description: string;
  action?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.emptyState}>
      <View style={styles.emptyIcon}>
        <ChevronLeft size={24} color={palette.primary} />
      </View>
      <AppText size={type.section} weight="bold">{title}</AppText>
      <AppText color={palette.muted} style={styles.emptyDescription}>{description}</AppText>
      {action && onAction ? <PrimaryButton title={action} onPress={onAction} /> : null}
    </View>
  );
}

export const pageStyles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: palette.background },
  content: { paddingHorizontal: space.md, paddingTop: space.md, paddingBottom: 112, gap: space.md },
  page: { flex: 1, backgroundColor: palette.background },
  formField: { gap: space.xs },
  input: {
    minHeight: 54,
    borderRadius: radius.input,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
    paddingHorizontal: space.md,
    color: palette.text,
    fontFamily: fontForWeight.regular,
    fontSize: type.body,
    textAlign: 'right',
  },
});

const styles = StyleSheet.create({
  card: {
    backgroundColor: palette.surface,
    borderRadius: radius.card,
    padding: space.md,
    shadowColor: '#14231D',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.045,
    shadowRadius: 16,
    elevation: 2,
  },
  pageHeader: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.sm },
  headerCopy: { flex: 1 },
  backButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: palette.surface, alignItems: 'center', justifyContent: 'center' },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.sm },
  sectionAction: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  primaryButton: { minHeight: 54, borderRadius: radius.pill, backgroundColor: palette.primary, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, paddingHorizontal: space.lg },
  disabled: { opacity: 0.6 },
  pressed: { opacity: 0.86, transform: [{ scale: 0.98 }] },
  emptyState: { alignItems: 'center', paddingVertical: space.xl, paddingHorizontal: space.md, gap: space.sm },
  emptyIcon: { width: 58, height: 58, borderRadius: 29, backgroundColor: palette.mintSoft, alignItems: 'center', justifyContent: 'center', marginBottom: space.sm },
  emptyDescription: { textAlign: 'center', lineHeight: 24, marginBottom: space.sm },
});
