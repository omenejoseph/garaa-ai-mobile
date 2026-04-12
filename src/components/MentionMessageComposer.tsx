import { useCallback, useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type NativeSyntheticEvent,
  type StyleProp,
  type TextInputSelectionChangeEventData,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import { useAppTheme } from '@/src/design-system/theme';
import { radius, spacing } from '@/src/design-system/tokens';
import {
  getActiveMentionQuery,
  insertMentionAtCursor,
  type MentionCandidate,
} from '@/src/utils/message-mentions';

type Props = {
  value: string;
  onChangeText: (text: string) => void;
  candidates: MentionCandidate[];
  placeholder?: string;
  placeholderTextColor?: string;
  inputStyle?: StyleProp<TextStyle>;
  containerStyle?: StyleProp<ViewStyle>;
  multiline?: boolean;
  maxLength?: number;
  /** Explains @ mentions — shown above the field */
  mentionHint?: string;
};

export function MentionMessageComposer({
  value,
  onChangeText,
  candidates,
  placeholder,
  placeholderTextColor,
  inputStyle,
  containerStyle,
  multiline = true,
  maxLength,
  mentionHint,
}: Props) {
  const theme = useAppTheme();
  const styles = useMemo(() => makeStyles(theme), [theme]);

  const [caret, setCaret] = useState({ start: value.length, end: value.length });
  const [selectionOverride, setSelectionOverride] = useState<{ start: number; end: number } | undefined>();

  const onSelectionChange = useCallback(
    (e: NativeSyntheticEvent<TextInputSelectionChangeEventData>) => {
      setSelectionOverride(undefined);
      const { start, end } = e.nativeEvent.selection;
      setCaret({ start, end });
    },
    []
  );

  const activeMention = useMemo(
    () => getActiveMentionQuery(value, caret.start),
    [value, caret.start]
  );

  const filteredMentions = useMemo(() => {
    if (!activeMention) return [];
    const q = activeMention.query;
    return candidates.filter((c) => {
      if (!q) return true;
      const h = c.handle.toLowerCase();
      const n = c.displayName.toLowerCase();
      return h.includes(q) || n.includes(q);
    });
  }, [activeMention, candidates]);

  const showPicker = Boolean(activeMention && filteredMentions.length > 0);

  const pickMention = useCallback(
    (c: MentionCandidate) => {
      if (!activeMention) return;
      const { nextText, nextCursor } = insertMentionAtCursor(
        value,
        caret.start,
        activeMention.atIndex,
        c.handle
      );
      onChangeText(nextText);
      setSelectionOverride({ start: nextCursor, end: nextCursor });
      setCaret({ start: nextCursor, end: nextCursor });
    },
    [activeMention, caret.start, onChangeText, value]
  );

  return (
    <View style={containerStyle}>
      {mentionHint ? <Text style={styles.hint}>{mentionHint}</Text> : null}
      {showPicker ? (
        <FlatList<MentionCandidate>
          data={filteredMentions}
          keyExtractor={(item: MentionCandidate) => item.userId}
          keyboardShouldPersistTaps="handled"
          style={styles.picker}
          nestedScrollEnabled
          renderItem={({ item }: { item: MentionCandidate }) => (
            <Pressable onPress={() => pickMention(item)} style={styles.pickRow}>
              <Text style={styles.pickName}>{item.displayName}</Text>
              <Text style={styles.pickHandle}>@{item.handle}</Text>
            </Pressable>
          )}
        />
      ) : null}
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={placeholderTextColor}
        style={inputStyle}
        multiline={multiline}
        maxLength={maxLength}
        {...(selectionOverride ? { selection: selectionOverride } : {})}
        onSelectionChange={onSelectionChange}
      />
    </View>
  );
}

function makeStyles(theme: ReturnType<typeof useAppTheme>) {
  return StyleSheet.create({
    hint: {
      color: theme.textSecondary,
      fontSize: 12,
      lineHeight: 16,
      marginBottom: 4,
    },
    picker: {
      maxHeight: 140,
      marginBottom: spacing.xs,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: radius.md,
      backgroundColor: theme.surfaceAlt,
    },
    pickRow: {
      paddingHorizontal: spacing.md,
      paddingVertical: 10,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.border,
    },
    pickName: { color: theme.textPrimary, fontWeight: '700', fontSize: 14 },
    pickHandle: { color: theme.textSecondary, fontSize: 12, marginTop: 2 },
  });
}
