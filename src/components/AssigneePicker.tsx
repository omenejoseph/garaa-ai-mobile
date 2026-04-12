import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useAppTheme } from '@/src/design-system/theme';
import { radius } from '@/src/design-system/tokens';
import { type MemberOption } from '@/src/services/members-api';

type Props = {
  /** "Assign to", etc. */
  label: string;
  members: MemberOption[];
  selectedMembershipId: string | null;
  onSelect: (membershipId: string | null) => void;
  isLoading?: boolean;
};

export function AssigneePicker({ label, members, selectedMembershipId, onSelect, isLoading }: Props) {
  const theme = useAppTheme();
  const styles = makeStyles(theme);

  return (
    <View>
      {label.trim() ? <Text style={styles.fieldLabel}>{label}</Text> : null}
      <ScrollView
        horizontal
        nestedScrollEnabled
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.pillRow}>
        <Pressable
          onPress={() => onSelect(null)}
          style={[styles.pill, selectedMembershipId === null && styles.pillActive]}>
          <Text style={[styles.pillText, selectedMembershipId === null && styles.pillTextActive]}>None</Text>
        </Pressable>
        {members.map((member) => (
          <Pressable
            key={member.membershipId}
            onPress={() => onSelect(member.membershipId)}
            style={[styles.pill, selectedMembershipId === member.membershipId && styles.pillActive]}>
            <Text style={[styles.pillText, selectedMembershipId === member.membershipId && styles.pillTextActive]}>
              {member.label}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
      {isLoading ? <Text style={styles.helperText}>Loading members…</Text> : null}
    </View>
  );
}

const makeStyles = (theme: ReturnType<typeof useAppTheme>) =>
  StyleSheet.create({
    fieldLabel: {
      color: '#8E95B0',
      fontSize: 12,
      fontWeight: '700',
      marginTop: 2,
    },
    pillRow: {
      flexDirection: 'row',
      gap: 8,
      paddingVertical: 4,
    },
    pill: {
      borderRadius: radius.full,
      borderWidth: 1,
      borderColor: '#25324A',
      backgroundColor: '#141C33',
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    pillActive: {
      borderColor: theme.brand,
      backgroundColor: '#2A2208',
    },
    pillText: {
      color: '#CBD5E1',
      fontSize: 12,
      textTransform: 'capitalize',
      fontWeight: '700',
    },
    pillTextActive: {
      color: theme.brand,
    },
    helperText: {
      color: '#8E95B0',
      fontSize: 11,
      marginTop: 4,
    },
  });
