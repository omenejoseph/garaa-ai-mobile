import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';

import { TERMS_OF_SERVICE_URL } from '@/src/design-system/branding';

type TermsWebModalProps = {
  visible: boolean;
  onClose: () => void;
  /** Defaults to production terms. */
  url?: string;
};

export function TermsWebModal({ visible, onClose, url }: TermsWebModalProps) {
  const termsUrl = url ?? TERMS_OF_SERVICE_URL;
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(true);
  const resetLoading = useCallback(() => setLoading(true), []);

  useEffect(() => {
    if (visible) resetLoading();
  }, [visible, termsUrl, resetLoading]);

  return (
    <Modal
      animationType="slide"
      presentationStyle={Platform.OS === 'ios' ? 'overFullScreen' : 'fullScreen'}
      visible={visible}
      onRequestClose={onClose}
      statusBarTranslucent>
      <View style={[styles.header, { paddingTop: Math.max(insets.top, 12) }]}>
        <Text style={styles.headerTitle}>Terms of Service</Text>
        <Pressable onPress={onClose} style={styles.closeBtn} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close">
          <MaterialIcons name="close" size={26} color="#E2E8F0" />
        </Pressable>
      </View>
      <View style={styles.body}>
        {loading ? (
          <View style={styles.loading}>
            <ActivityIndicator size="large" color="#F5C842" />
          </View>
        ) : null}
        <WebView
          key={visible ? termsUrl : 'closed'}
          source={{ uri: termsUrl }}
          style={styles.web}
          onLoadStart={() => setLoading(true)}
          onLoadEnd={() => setLoading(false)}
          onError={() => setLoading(false)}
          startInLoadingState
          javaScriptEnabled
          domStorageEnabled
          sharedCookiesEnabled
          thirdPartyCookiesEnabled
          setSupportMultipleWindows={false}
          applicationNameForUserAgent="GaraaAIApp"
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
    backgroundColor: '#121827',
    borderBottomWidth: 1,
    borderBottomColor: '#25324A',
  },
  headerTitle: {
    color: '#F5F7FF',
    fontSize: 17,
    fontWeight: '700',
  },
  closeBtn: {
    padding: 4,
  },
  body: {
    flex: 1,
    backgroundColor: '#0B0F17',
  },
  web: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  loading: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(11,15,23,0.35)',
    zIndex: 1,
  },
});
