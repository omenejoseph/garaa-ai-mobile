import * as ImagePicker from 'expo-image-picker';
import { Alert, InteractionManager, Platform } from 'react-native';

export const MAX_SUPPORT_ATTACHMENTS = 5;

export type SupportScreenshotPick = {
  uri: string;
  filename: string;
  mimeType: string;
};

function guessMimeFromFilename(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.heic') || lower.endsWith('.heif')) return 'image/heic';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

function assetToPick(asset: ImagePicker.ImagePickerAsset): SupportScreenshotPick {
  const filename = asset.fileName ?? `screenshot-${Date.now()}.jpg`;
  const mimeType = asset.mimeType?.trim() || guessMimeFromFilename(filename);
  return { uri: asset.uri, filename, mimeType };
}

/** Pick one or more images from the library (screenshots). Respects `remaining` slot limit. */
export async function pickSupportScreenshotsFromLibrary(remaining: number): Promise<SupportScreenshotPick[]> {
  const cap = Math.min(remaining, MAX_SUPPORT_ATTACHMENTS);
  if (cap <= 0) return [];

  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) {
    Alert.alert('Photos', 'Allow photo library access to attach screenshots.');
    return [];
  }

  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    quality: 0.85,
    allowsMultipleSelection: cap > 1,
    selectionLimit: cap,
  });

  if (result.canceled || !result.assets?.length) return [];
  return result.assets.slice(0, cap).map(assetToPick);
}

/** Capture a screenshot-style image from the camera. */
export async function pickSupportScreenshotFromCamera(): Promise<SupportScreenshotPick | null> {
  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) {
    Alert.alert('Camera', 'Allow camera access to attach a photo.');
    return null;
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
  if (result.canceled || !result.assets?.[0]?.uri) return null;
  return assetToPick(result.assets[0]);
}

export function promptAddSupportScreenshot(remaining: number, onPicked: (items: SupportScreenshotPick[]) => void): void {
  if (remaining <= 0) {
    Alert.alert('Limit reached', `You can attach up to ${MAX_SUPPORT_ATTACHMENTS} images.`);
    return;
  }
  Alert.alert('Attach screenshot', 'Add an image to your message.', [
    {
      text: 'Take photo',
      onPress: () =>
        void (async () => {
          const one = await pickSupportScreenshotFromCamera();
          if (one) onPicked([one]);
        })(),
    },
    {
      text: 'Photo library',
      onPress: () =>
        void (async () => {
          const list = await pickSupportScreenshotsFromLibrary(remaining);
          if (list.length) onPicked(list);
        })(),
    },
    { text: 'Cancel', style: 'cancel' },
  ]);
}
