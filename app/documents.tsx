import { HeaderBackButton } from '@react-navigation/elements';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Image } from 'expo-image';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect, useNavigation, useRouter } from 'expo-router';
import {
  createElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
} from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  BackHandler,
  FlatList,
  InteractionManager,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import WebView from 'react-native-webview';

import { useAuth } from '@/src/auth/auth-context';
import { useAppTheme } from '@/src/design-system/theme';
import { navigateBackOrReplace } from '@/src/navigation/navigate-back-or-replace';
import { radius, spacing } from '@/src/design-system/tokens';
import {
  createDocument,
  deleteDocument,
  type DocumentRecord,
  getDocumentDownloadUrl,
  listDocuments,
} from '@/src/services/documents-api';
import { createUploadUrl, uploadFileToPresignedUrl } from '@/src/services/storage-api';
import { useRequestGeneration } from '@/src/utils/request-generation';

const PER_PAGE = 20;

function guessMimeFromFilename(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.heic')) return 'image/heic';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  return 'application/octet-stream';
}

/** Types we can render in-app (images + PDF only). */
function inAppViewKind(doc: DocumentRecord): 'image' | 'pdf' | null {
  const mime = doc.mime_type?.toLowerCase().trim() ?? '';
  const filename = doc.original_filename.toLowerCase();
  const pdfMime = mime === 'application/pdf' || mime === 'application/x-pdf';
  if (pdfMime || filename.endsWith('.pdf')) return 'pdf';
  const imageMime = mime.startsWith('image/');
  const imageName = /\.(jpe?g|png|gif|webp|heic|heif)$/i.test(doc.original_filename);
  if (imageMime || imageName) return 'image';
  return null;
}

function isAllowedUploadMime(mime: string, filename: string): boolean {
  const m = mime.toLowerCase();
  const f = filename.toLowerCase();
  if (m === 'application/pdf' || m === 'application/x-pdf' || f.endsWith('.pdf')) return true;
  if (m.startsWith('image/')) return true;
  if (/\.(jpe?g|png|gif|webp|heic|heif)$/i.test(f)) return true;
  if (m === 'application/octet-stream' && (f.endsWith('.pdf') || /\.(jpe?g|png|gif|webp|heic|heif)$/i.test(f)))
    return true;
  return false;
}

function safeStorageFilename(name: string): string {
  const base = name.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/_+/g, '_');
  return base.slice(0, 200) || 'file';
}

function formatListDate(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  } catch {
    return '';
  }
}

/** Default document title in the upload form, derived from the file name (no extension). */
function titleFromFilename(filename: string): string {
  const base = filename.replace(/\.[^/.]+$/, '');
  const spaced = base.replace(/[_-]+/g, ' ').trim();
  return spaced.slice(0, 255) || 'Document';
}

function documentDisplayTitle(doc: Pick<DocumentRecord, 'title' | 'original_filename'>): string {
  const t = doc.title?.trim();
  return t && t.length > 0 ? t : doc.original_filename;
}

const HeaderBackComponent = HeaderBackButton as unknown as ComponentType<Record<string, unknown>>;

export default function DocumentsScreen() {
  const theme = useAppTheme();
  const styles = makeStyles(theme);
  const insets = useSafeAreaInsets();
  const { householdId } = useAuth();
  const router = useRouter();
  const navigation = useNavigation();

  const leaveDocuments = useCallback(() => {
    navigateBackOrReplace(router, { navigation, fallback: '/(tabs)/menu' });
  }, [router, navigation]);

  const applyDocumentsHeader = useCallback(() => {
    navigation.setOptions({
      headerLeft: (props: Record<string, unknown>) =>
        createElement(HeaderBackComponent, { ...props, onPress: leaveDocuments }),
    });
  }, [navigation, leaveDocuments]);

  useLayoutEffect(() => {
    applyDocumentsHeader();
  }, [applyDocumentsHeader]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') {
        applyDocumentsHeader();
      }
    });
    return () => sub.remove();
  }, [applyDocumentsHeader]);

  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);

  type PendingFile = { uri: string; filename: string; mimeType: string };
  const [pendingFile, setPendingFile] = useState<PendingFile | null>(null);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadIsPrivate, setUploadIsPrivate] = useState(false);

  type DocumentPreview = { url: string; title: string; kind: 'image' | 'pdf' };
  const [documentPreview, setDocumentPreview] = useState<DocumentPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const hasMore = documents.length < total;
  const listReq = useRequestGeneration();

  const closeDocumentPreview = useCallback(() => {
    setDocumentPreview(null);
    setPreviewLoading(false);
  }, []);

  const openUploadDetails = (file: PendingFile) => {
    setUploadTitle(titleFromFilename(file.filename));
    setUploadIsPrivate(false);
    setPendingFile(file);
  };

  const closeUploadModal = () => {
    Keyboard.dismiss();
    setPendingFile(null);
  };

  const fetchPage = useCallback(
    async (pageNum: number, mode: 'replace' | 'append') => {
      if (!householdId) return;
      const gen = listReq.next();
      if (mode === 'append') setIsLoadingMore(true);
      if (listReq.isCurrent(gen)) {
        setListError(null);
      }
      try {
        const { documents: rows, meta } = await listDocuments({ page: pageNum, perPage: PER_PAGE });
        if (!listReq.isCurrent(gen)) return;
        setTotal(meta.total);
        setPage(pageNum);
        if (mode === 'replace') {
          setDocuments(rows);
        } else {
          setDocuments((prev) => [...prev, ...rows]);
        }
      } catch (e) {
        if (!listReq.isCurrent(gen)) return;
        setListError(e instanceof Error ? e.message : 'Could not load documents.');
        if (mode === 'replace') setDocuments([]);
      } finally {
        if (listReq.isCurrent(gen)) {
          setIsLoading(false);
          setIsRefreshing(false);
          setIsLoadingMore(false);
        }
      }
    },
    [householdId, listReq]
  );

  useFocusEffect(
    useCallback(() => {
      if (!householdId) {
        setIsLoading(false);
        return;
      }
      void fetchPage(1, 'replace');
    }, [householdId, fetchPage])
  );

  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== 'android') return;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (pendingFile !== null) {
          return false;
        }
        if (documentPreview !== null || previewLoading) {
          closeDocumentPreview();
          return true;
        }
        leaveDocuments();
        return true;
      });
      return () => sub.remove();
    }, [leaveDocuments, pendingFile, documentPreview, previewLoading, closeDocumentPreview])
  );

  const onRefresh = () => {
    if (!householdId || isLoading) return;
    setIsRefreshing(true);
    void fetchPage(1, 'replace');
  };

  const loadMore = () => {
    if (!hasMore || isLoadingMore || isLoading || isRefreshing) return;
    void fetchPage(page + 1, 'append');
  };

  const uploadAndRegister = async (input: {
    uri: string;
    filename: string;
    mimeType: string;
    title: string;
    isPrivate: boolean;
  }) => {
    if (!householdId) {
      Alert.alert('Not signed in', 'You need an active household to upload documents.');
      return;
    }
    const titleTrim = input.title.trim();
    if (!titleTrim) {
      Alert.alert('Title required', 'Enter a title for this document.');
      return;
    }
    if (!isAllowedUploadMime(input.mimeType, input.filename)) {
      Alert.alert('Unsupported file', 'Only PDFs and images can be uploaded.');
      return;
    }
    const safeName = safeStorageFilename(input.filename);
    const storagePath = `documents/${householdId}/${Date.now()}-${safeName}`;

    setIsUploading(true);
    setListError(null);
    try {
      const upload = await createUploadUrl({ path: storagePath, contentType: input.mimeType });
      await uploadFileToPresignedUrl({
        url: upload.url,
        headers: upload.headers,
        fileUri: input.uri,
        contentType: input.mimeType,
      });
      await createDocument({
        storagePath: upload.path,
        originalFilename: input.filename.slice(0, 255),
        mimeType: input.mimeType,
        title: titleTrim.slice(0, 255),
        isPrivate: input.isPrivate,
      });
      closeUploadModal();
      await fetchPage(1, 'replace');
      Alert.alert('Uploaded', 'Your document was sent for processing.');
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Upload failed.';
      setListError(msg);
      Alert.alert('Upload failed', msg);
    } finally {
      setIsUploading(false);
    }
  };

  const confirmUploadFromModal = () => {
    if (!pendingFile) return;
    void uploadAndRegister({
      ...pendingFile,
      title: uploadTitle,
      isPrivate: uploadIsPrivate,
    });
  };

  const pickFromCamera = async () => {
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Camera', 'Allow camera access to snap a document.');
        return;
      }
      if (Platform.OS === 'android') {
        const libExisting = await ImagePicker.getMediaLibraryPermissionsAsync(false);
        if (!libExisting.granted) {
          await ImagePicker.requestMediaLibraryPermissionsAsync(false);
        }
      }
      await new Promise<void>((resolve) => {
        InteractionManager.runAfterInteractions(() => resolve());
      });
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        quality: 0.85,
        allowsEditing: false,
      });
      if (result.canceled || !result.assets?.[0]?.uri) return;
      const asset = result.assets[0];
      const filename = asset.fileName ?? `scan-${Date.now()}.jpg`;
      const mime = asset.mimeType ?? 'image/jpeg';
      openUploadDetails({ uri: asset.uri, filename, mimeType: mime });
    } catch (e) {
      Alert.alert('Camera', e instanceof Error ? e.message : 'Could not use the camera.');
    }
  };

  const pickFromLibrary = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Photos', 'Allow photo library access to choose an image.');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.9,
        allowsMultipleSelection: false,
      });
      if (result.canceled || !result.assets?.[0]?.uri) return;
      const asset = result.assets[0];
      const filename = asset.fileName ?? `image-${Date.now()}.jpg`;
      const mime = asset.mimeType ?? guessMimeFromFilename(filename);
      openUploadDetails({ uri: asset.uri, filename, mimeType: mime });
    } catch (e) {
      Alert.alert('Photos', e instanceof Error ? e.message : 'Could not pick an image.');
    }
  };

  const pickDocumentFile = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        copyToCacheDirectory: true,
        multiple: false,
        type: ['application/pdf', 'image/*'],
      });
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];
      const filename = asset.name || `document-${Date.now()}`;
      const mime =
        (asset.mimeType && asset.mimeType.length > 0 ? asset.mimeType : null) ??
        guessMimeFromFilename(filename);
      if (!isAllowedUploadMime(mime, filename)) {
        Alert.alert('Unsupported file', 'Choose a PDF or an image file.');
        return;
      }
      openUploadDetails({ uri: asset.uri, filename, mimeType: mime });
    } catch (e) {
      Alert.alert('File', e instanceof Error ? e.message : 'Could not pick a file.');
    }
  };

  const promptAdd = () => {
    Alert.alert('Add document', 'Photos, scans, or PDFs only (shown in the app).', [
      { text: 'Take photo', onPress: () => void pickFromCamera() },
      { text: 'Photo library', onPress: () => void pickFromLibrary() },
      { text: 'Choose PDF or image', onPress: () => void pickDocumentFile() },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const openDocumentExternally = async (doc: DocumentRecord) => {
    try {
      const { url } = await getDocumentDownloadUrl(doc.id);
      const can = await Linking.canOpenURL(url);
      if (can) {
        await Linking.openURL(url);
      } else {
        Alert.alert('Open', 'Cannot open this link on your device.');
      }
    } catch (e) {
      Alert.alert('Download', e instanceof Error ? e.message : 'Could not get download link.');
    }
  };

  const openDocumentInApp = async (doc: DocumentRecord) => {
    const kind = inAppViewKind(doc);
    if (!kind) {
      Alert.alert(
        'Preview not available in app',
        'Only images and PDFs can be shown here. Open this file in your browser instead?',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Open in browser', onPress: () => void openDocumentExternally(doc) },
        ],
      );
      return;
    }
    setPreviewLoading(true);
    setDocumentPreview(null);
    try {
      const { url } = await getDocumentDownloadUrl(doc.id);
      setDocumentPreview({ url, title: documentDisplayTitle(doc), kind });
    } catch (e) {
      Alert.alert('Could not load', e instanceof Error ? e.message : 'Try again.');
    } finally {
      setPreviewLoading(false);
    }
  };

  const onManageDocument = (doc: DocumentRecord) => {
    const subtitle =
      doc.is_private === true
        ? 'Private · only you (per household rules)'
        : 'Shared with household';
    Alert.alert(documentDisplayTitle(doc), subtitle, [
      {
        text: 'View in app',
        onPress: () => void openDocumentInApp(doc),
      },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          Alert.alert('Delete document?', `Remove “${doc.original_filename}”? This cannot be undone.`, [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Delete',
              style: 'destructive',
              onPress: () => {
                void (async () => {
                  try {
                    await deleteDocument(doc.id);
                    await fetchPage(1, 'replace');
                  } catch (e) {
                    Alert.alert('Delete failed', e instanceof Error ? e.message : 'Try again.');
                  }
                })();
              },
            },
          ]);
        },
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const statusStyle = (status: DocumentRecord['extraction_status']): { bg: string; fg: string } => {
    switch (status) {
      case 'completed':
        return { bg: 'rgba(87, 214, 141, 0.2)', fg: theme.success };
      case 'processing':
      case 'pending':
        return { bg: 'rgba(245, 200, 66, 0.2)', fg: theme.brand };
      case 'failed':
        return { bg: 'rgba(255, 107, 107, 0.2)', fg: theme.danger };
      default:
        return { bg: theme.surfaceAlt, fg: theme.textSecondary };
    }
  };

  if (!householdId) {
    return (
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        <View style={styles.centered}>
          <Text style={styles.emptyTitle}>No household</Text>
          <Text style={styles.emptyBody}>Sign in again to manage documents.</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (isLoading) {
    return (
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={theme.brand} />
          <Text style={styles.loadingText}>Loading documents…</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      {listError ? (
        <View style={styles.errorBanner}>
          <MaterialIcons name="error-outline" size={20} color={theme.danger} />
          <Text style={styles.errorText}>{listError}</Text>
        </View>
      ) : null}

      <View style={styles.addRow}>
        <Pressable
          onPress={promptAdd}
          disabled={isUploading || pendingFile !== null}
          style={[
            styles.addMainBtn,
            (isUploading || pendingFile !== null) && styles.addMainBtnDisabled,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Add document">
          {isUploading ? (
            <ActivityIndicator color={theme.background} />
          ) : (
            <>
              <MaterialIcons name="add" size={22} color={theme.background} />
              <Text style={styles.addMainLabel}>Add document</Text>
            </>
          )}
        </Pressable>
        <View style={styles.addQuick}>
          <Pressable
            onPress={() => void pickFromCamera()}
            disabled={isUploading || pendingFile !== null}
            style={styles.addIconBtn}
            accessibilityLabel="Take photo">
            <MaterialIcons name="photo-camera" size={22} color={theme.brand} />
          </Pressable>
          <Pressable
            onPress={() => void pickFromLibrary()}
            disabled={isUploading || pendingFile !== null}
            style={styles.addIconBtn}
            accessibilityLabel="Choose from library">
            <MaterialIcons name="photo-library" size={22} color={theme.brand} />
          </Pressable>
          <Pressable
            onPress={() => void pickDocumentFile()}
            disabled={isUploading || pendingFile !== null}
            style={styles.addIconBtn}
            accessibilityLabel="Choose file">
            <MaterialIcons name="attach-file" size={22} color={theme.brand} />
          </Pressable>
        </View>
      </View>

      <FlatList
        data={documents}
        keyExtractor={(item: DocumentRecord) => item.id}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={onRefresh}
            tintColor={theme.brand}
            colors={[theme.brand]}
          />
        }
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <MaterialIcons name="folder-open" size={48} color={theme.textSecondary} />
            <Text style={styles.emptyTitle}>No documents yet</Text>
            <Text style={styles.emptyBody}>Upload a photo, scan, or PDF to get started.</Text>
          </View>
        }
        ListFooterComponent={
          hasMore ? (
            <Pressable
              onPress={loadMore}
              disabled={isLoadingMore}
              style={styles.loadMoreBtn}
              accessibilityRole="button"
              accessibilityLabel="Load more">
              {isLoadingMore ? (
                <ActivityIndicator color={theme.brand} />
              ) : (
                <Text style={styles.loadMoreText}>Load more</Text>
              )}
            </Pressable>
          ) : (
            <View style={styles.footerSpacer} />
          )
        }
        renderItem={({ item }: { item: DocumentRecord }) => {
          const st = statusStyle(item.extraction_status);
          const titleText = documentDisplayTitle(item);
          const showFilenameUnderTitle = Boolean(item.title?.trim());
          return (
            <Pressable
              onPress={() => onManageDocument(item)}
              style={({ pressed }: { pressed: boolean }) => [styles.row, pressed && styles.rowPressed]}
              accessibilityRole="button"
              accessibilityLabel={titleText}>
              <View style={styles.rowIcon}>
                <MaterialIcons name="description" size={24} color={theme.brand} />
              </View>
              <View style={styles.rowMain}>
                <View style={styles.rowTitleRow}>
                  <Text style={styles.rowTitle} numberOfLines={2}>
                    {titleText}
                  </Text>
                  {item.is_private === true ? (
                    <View style={styles.privateBadge}>
                      <MaterialIcons name="lock" size={14} color={theme.brand} />
                      <Text style={styles.privateBadgeText}>Private</Text>
                    </View>
                  ) : null}
                </View>
                {showFilenameUnderTitle ? (
                  <Text style={styles.rowFilename} numberOfLines={1}>
                    {item.original_filename}
                  </Text>
                ) : null}
                <Text style={styles.rowMeta} numberOfLines={1}>
                  {formatListDate(item.created_at)}
                  {item.document_type ? ` · ${item.document_type}` : ''}
                </Text>
                <View style={[styles.statusPill, { backgroundColor: st.bg }]}>
                  <Text style={[styles.statusText, { color: st.fg }]}>{item.extraction_status}</Text>
                </View>
              </View>
              <MaterialIcons name="more-horiz" size={22} color={theme.textSecondary} />
            </Pressable>
          );
        }}
      />

      <Modal
        visible={pendingFile !== null}
        transparent
        animationType="fade"
        onRequestClose={closeUploadModal}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalRoot}>
          <Pressable style={styles.modalBackdrop} onPress={closeUploadModal} />
          <View style={styles.modalCard}>
            <Text style={styles.modalHeading}>Document details</Text>
            {pendingFile ? (
              <Text style={styles.modalFileHint} numberOfLines={2}>
                File: {pendingFile.filename}
              </Text>
            ) : null}
            <Text style={styles.modalLabel}>Title</Text>
            <TextInput
              value={uploadTitle}
              onChangeText={setUploadTitle}
              placeholder="Required"
              placeholderTextColor={theme.textSecondary}
              style={styles.modalInput}
              autoFocus
              maxLength={255}
            />
            <View style={styles.modalSwitchRow}>
              <View style={styles.modalSwitchText}>
                <Text style={styles.modalSwitchTitle}>Private document</Text>
                <Text style={styles.modalSwitchSub}>
                  Mark as private when your account supports it. This sets the document’s privacy flag on upload.
                </Text>
              </View>
              <Switch
                value={uploadIsPrivate}
                onValueChange={setUploadIsPrivate}
                trackColor={{ false: theme.border, true: 'rgba(245, 200, 66, 0.35)' }}
                thumbColor={uploadIsPrivate ? theme.brand : theme.surfaceAlt}
              />
            </View>
            <View style={styles.modalActions}>
              <Pressable
                onPress={closeUploadModal}
                disabled={isUploading}
                style={styles.modalCancelBtn}
                accessibilityRole="button"
                accessibilityLabel="Cancel upload">
                <Text style={styles.modalCancelText}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={confirmUploadFromModal}
                disabled={isUploading || !uploadTitle.trim()}
                style={[
                  styles.modalUploadBtn,
                  (isUploading || !uploadTitle.trim()) && styles.modalUploadBtnDisabled,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Upload document">
                {isUploading ? (
                  <ActivityIndicator color={theme.background} />
                ) : (
                  <Text style={styles.modalUploadText}>Upload</Text>
                )}
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal
        visible={previewLoading || documentPreview !== null}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={closeDocumentPreview}>
        <View style={styles.previewRoot}>
          <View
            style={[
              styles.previewToolbar,
              {
                paddingTop: Math.max(insets.top, Platform.OS === 'android' ? StatusBar.currentHeight ?? 0 : 0) + spacing.sm,
                paddingBottom: spacing.sm,
              },
            ]}
            collapsable={false}>
            <Text style={styles.previewTitle} numberOfLines={1}>
              {documentPreview?.title ?? 'Loading…'}
            </Text>
            <TouchableOpacity
              onPress={closeDocumentPreview}
              hitSlop={{ top: 14, bottom: 14, left: 14, right: 14 }}
              style={styles.previewCloseBtn}
              accessibilityRole="button"
              accessibilityLabel="Close preview"
              activeOpacity={0.65}>
              <MaterialIcons name="close" size={24} color={theme.textPrimary} />
            </TouchableOpacity>
          </View>
          <View style={[styles.previewBody, { paddingBottom: Math.max(insets.bottom, spacing.sm) }]}>
            {previewLoading ? (
              <View style={styles.previewLoadingWrap}>
                <ActivityIndicator size="large" color={theme.brand} />
              </View>
            ) : documentPreview?.kind === 'image' ? (
              <Image
                source={{ uri: documentPreview.url }}
                style={styles.previewImage}
                contentFit="contain"
                transition={200}
                accessibilityLabel={documentPreview.title}
              />
            ) : documentPreview?.kind === 'pdf' ? (
              <WebView
                source={{ uri: documentPreview.url }}
                style={styles.previewWebView}
                startInLoadingState
                originWhitelist={['*']}
                androidLayerType="software"
                renderLoading={() => (
                  <View style={styles.previewLoadingWrap}>
                    <ActivityIndicator size="large" color={theme.brand} />
                  </View>
                )}
                onError={() =>
                  Alert.alert(
                    'Could not show PDF',
                    'You can try opening it in the browser instead.',
                    [
                      { text: 'OK', style: 'cancel' },
                      {
                        text: 'Open in browser',
                        onPress: () => void Linking.openURL(documentPreview.url),
                      },
                    ],
                  )
                }
              />
            ) : null}
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const makeStyles = (theme: ReturnType<typeof useAppTheme>) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: theme.background },
    centered: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      padding: spacing.lg,
    },
    loadingText: { color: theme.textSecondary, fontSize: 15 },
    errorBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      marginHorizontal: spacing.md,
      marginTop: spacing.sm,
      padding: spacing.md,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.danger,
      backgroundColor: theme.surface,
    },
    errorText: { flex: 1, color: theme.danger, fontSize: 14 },
    addRow: {
      paddingHorizontal: spacing.md,
      paddingTop: spacing.md,
      paddingBottom: spacing.sm,
      gap: spacing.sm,
    },
    addMainBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      backgroundColor: theme.brand,
      paddingVertical: spacing.md,
      borderRadius: radius.md,
      minHeight: 48,
    },
    addMainBtnDisabled: { opacity: 0.7 },
    addMainLabel: { color: theme.background, fontSize: 16, fontWeight: '800' },
    addQuick: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.md,
    },
    addIconBtn: {
      width: 48,
      height: 48,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    listContent: {
      paddingHorizontal: spacing.md,
      paddingBottom: spacing.xl,
      gap: spacing.sm,
      flexGrow: 1,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      backgroundColor: theme.surface,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: theme.border,
      padding: spacing.md,
    },
    rowPressed: { opacity: 0.92 },
    rowIcon: {
      width: 48,
      height: 48,
      borderRadius: radius.md,
      backgroundColor: theme.surfaceAlt,
      alignItems: 'center',
      justifyContent: 'center',
    },
    rowMain: { flex: 1, minWidth: 0, gap: 4 },
    rowTitleRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
    },
    rowTitle: { flex: 1, color: theme.textPrimary, fontSize: 16, fontWeight: '700' },
    rowFilename: { color: theme.textSecondary, fontSize: 13 },
    privateBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: spacing.xs,
      paddingVertical: 2,
      borderRadius: radius.sm,
      backgroundColor: 'rgba(245, 200, 66, 0.15)',
    },
    privateBadgeText: {
      fontSize: 11,
      fontWeight: '800',
      color: theme.brand,
      textTransform: 'uppercase',
    },
    rowMeta: { color: theme.textSecondary, fontSize: 13 },
    statusPill: {
      alignSelf: 'flex-start',
      paddingHorizontal: spacing.sm,
      paddingVertical: 4,
      borderRadius: radius.sm,
      marginTop: 4,
    },
    statusText: { fontSize: 12, fontWeight: '700', textTransform: 'capitalize' },
    emptyWrap: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: spacing.xl * 2,
      gap: spacing.sm,
    },
    emptyTitle: { color: theme.textPrimary, fontSize: 18, fontWeight: '800' },
    emptyBody: {
      color: theme.textSecondary,
      fontSize: 14,
      textAlign: 'center',
      paddingHorizontal: spacing.lg,
      lineHeight: 20,
    },
    loadMoreBtn: {
      marginTop: spacing.md,
      paddingVertical: spacing.md,
      alignItems: 'center',
    },
    loadMoreText: { color: theme.brand, fontSize: 16, fontWeight: '700' },
    footerSpacer: { height: spacing.md },
    modalRoot: {
      flex: 1,
      justifyContent: 'center',
      padding: spacing.lg,
    },
    modalBackdrop: {
      ...StyleSheet.absoluteFillObject,
      backgroundColor: 'rgba(0,0,0,0.55)',
    },
    modalCard: {
      backgroundColor: theme.surface,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: theme.border,
      padding: spacing.lg,
      gap: spacing.sm,
    },
    modalHeading: {
      color: theme.textPrimary,
      fontSize: 18,
      fontWeight: '800',
    },
    modalFileHint: { color: theme.textSecondary, fontSize: 13 },
    modalLabel: {
      color: theme.textSecondary,
      fontSize: 13,
      fontWeight: '600',
      marginTop: spacing.sm,
    },
    modalInput: {
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: Platform.OS === 'ios' ? spacing.md : spacing.sm,
      fontSize: 16,
      color: theme.textPrimary,
      backgroundColor: theme.background,
    },
    modalSwitchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      marginTop: spacing.md,
    },
    modalSwitchText: { flex: 1, gap: 4 },
    modalSwitchTitle: { color: theme.textPrimary, fontSize: 16, fontWeight: '700' },
    modalSwitchSub: { color: theme.textSecondary, fontSize: 12, lineHeight: 17 },
    modalActions: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: spacing.sm,
      marginTop: spacing.lg,
    },
    modalCancelBtn: {
      paddingVertical: spacing.md,
      paddingHorizontal: spacing.lg,
    },
    modalCancelText: { color: theme.textSecondary, fontSize: 16, fontWeight: '700' },
    modalUploadBtn: {
      backgroundColor: theme.brand,
      paddingVertical: spacing.md,
      paddingHorizontal: spacing.lg,
      borderRadius: radius.md,
      minWidth: 120,
      alignItems: 'center',
    },
    modalUploadBtnDisabled: { opacity: 0.5 },
    modalUploadText: { color: theme.background, fontSize: 16, fontWeight: '800' },
    previewRoot: { flex: 1, backgroundColor: '#0B0F17' },
    previewToolbar: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: spacing.md,
      gap: spacing.sm,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
      backgroundColor: theme.surface,
      zIndex: 100,
      elevation: 100,
    },
    previewTitle: {
      flex: 1,
      color: theme.textPrimary,
      fontSize: 17,
      fontWeight: '800',
    },
    previewCloseBtn: {
      padding: spacing.sm,
      marginRight: -spacing.xs,
      minWidth: 44,
      minHeight: 44,
      alignItems: 'center',
      justifyContent: 'center',
    },
    previewBody: { flex: 1, minHeight: 0, zIndex: 0 },
    previewLoadingWrap: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 200,
    },
    previewImage: { flex: 1, width: '100%', minHeight: 200 },
    previewWebView: { flex: 1, backgroundColor: '#101420' },
  });
