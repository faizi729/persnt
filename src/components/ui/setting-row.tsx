import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Divider } from '@/components/ui/surface';
import { Spacing } from '@/constants/theme';

/** A labelled setting. The control sits on the right, or underneath if wide. */
export function SettingRow({
  title,
  subtitle,
  control,
  accessor,
  tone = 'default',
}: {
  title: string;
  subtitle?: string;
  control?: ReactNode;
  /** Shown under the title, full width — used for segmented controls. */
  accessor?: ReactNode;
  tone?: 'default' | 'danger';
}) {
  return (
    <View style={styles.row}>
      <View style={styles.rowTop}>
        <View style={styles.rowText}>
          <ThemedText type="smallBold" themeColor={tone === 'danger' ? 'danger' : 'text'}>
            {title}
          </ThemedText>
          {subtitle ? (
            <ThemedText type="caption" themeColor="textSecondary">
              {subtitle}
            </ThemedText>
          ) : null}
        </View>
        {control}
      </View>
      {accessor ? <View style={styles.accessor}>{accessor}</View> : null}
    </View>
  );
}

export function SettingGroup({ children }: { children: ReactNode[] }) {
  return (
    <View>
      {children.map((child, index) => (
        <View key={index}>
          {index > 0 ? <Divider /> : null}
          {child}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    paddingVertical: Spacing.three - 2,
    gap: Spacing.two,
  },
  rowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.three,
  },
  rowText: {
    flex: 1,
    gap: Spacing.half,
  },
  accessor: {
    marginTop: Spacing.half,
  },
});
