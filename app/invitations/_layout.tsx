import { Stack } from 'expo-router';

export default function InvitationsLayout() {
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: '#121827' },
        headerTintColor: '#F5F7FF',
        headerTitleStyle: { fontWeight: '700' },
      }}>
      <Stack.Screen name="index" options={{ title: 'Invitations' }} />
      <Stack.Screen name="accept" options={{ title: 'Accept invite' }} />
    </Stack>
  );
}
