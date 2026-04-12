import { HeaderBackButton } from '@react-navigation/elements';
import type { NativeStackHeaderBackProps } from '@react-navigation/native-stack';
import { useNavigation, useRouter } from 'expo-router';
import type { ComponentType } from 'react';

import { APP_HOME_HREF, navigateBackOrReplace } from '@/src/navigation/navigate-back-or-replace';

const HeaderBackComponent = HeaderBackButton as unknown as ComponentType<Record<string, unknown>>;

/**
 * Stack header back that falls back to `router.replace(APP_HOME_HREF)` when there is no stack history.
 * Uses `displayMode="minimal"` so the previous screen title (often the tab label “Home”) is not shown beside the chevron.
 */
export function SafeStackBackButton(props: NativeStackHeaderBackProps) {
  const router = useRouter();
  const navigation = useNavigation();
  return (
    <HeaderBackComponent
      {...props}
      displayMode="minimal"
      accessibilityLabel="Go back"
      onPress={() => navigateBackOrReplace(router, { navigation, fallback: APP_HOME_HREF })}
    />
  );
}
