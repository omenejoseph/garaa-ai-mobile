import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { Alert, Platform } from 'react-native';

import { downloadAppointmentIcs } from '@/src/services/calendar-export-api';

const FILES_APP_HINT = 'Files → On My iPhone (or iPad) → GaraaAI';

function icsBaseName(title: string, appointmentId: string): string {
  const fromTitle = title
    .replace(/[\\/:*?"<>|]+/g, '')
    .replace(/\s+/g, '-')
    .slice(0, 48)
    .replace(/^-+|-+$/g, '');
  const shortId = appointmentId.replace(/-/g, '').slice(0, 8);
  return `${fromTitle || 'appointment'}-${shortId}`;
}

export async function shareAppointmentIcsFile(opts: {
  appointmentId: string;
  title: string;
  householdId: string | null;
}): Promise<void> {
  const ics = await downloadAppointmentIcs(opts.appointmentId, { householdId: opts.householdId });
  const base = icsBaseName(opts.title, opts.appointmentId).replace(/\./g, '');
  const filename = `${base}.ics`;
  const path = `${FileSystem.cacheDirectory}${filename}`;
  await FileSystem.writeAsStringAsync(path, ics, { encoding: FileSystem.EncodingType.UTF8 });

  if (!(await Sharing.isAvailableAsync())) {
    Alert.alert('Share', 'Sharing files is not available on this device.');
    return;
  }

  let shareUri = path;
  if (Platform.OS === 'android') {
    shareUri = await FileSystem.getContentUriAsync(path);
  }

  await Sharing.shareAsync(shareUri, {
    mimeType: 'text/calendar',
    dialogTitle: `Share “${opts.title}”`,
    UTI: 'public.calendar-event',
  });
}

/** Android: user picks a folder (Downloads, Drive, etc.). iOS: saves under app Documents/ICS (see alert). */
export async function saveAppointmentIcsFile(opts: {
  appointmentId: string;
  title: string;
  householdId: string | null;
}): Promise<void> {
  const ics = await downloadAppointmentIcs(opts.appointmentId, { householdId: opts.householdId });
  const base = icsBaseName(opts.title, opts.appointmentId).replace(/\./g, '');
  const filename = `${base}.ics`;

  if (Platform.OS === 'android') {
    const perm = await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync(null);
    if (!perm.granted) {
      return;
    }
    const fileUri = await FileSystem.StorageAccessFramework.createFileAsync(
      perm.directoryUri,
      base,
      'text/calendar'
    );
    await FileSystem.writeAsStringAsync(fileUri, ics, { encoding: FileSystem.EncodingType.UTF8 });
    Alert.alert('Saved', `Saved ${filename} to the folder you chose.`);
    return;
  }

  const root = FileSystem.documentDirectory;
  if (!root) {
    Alert.alert('Save', 'App storage is not available.');
    return;
  }
  const dir = `${root}ICS`;
  try {
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
  } catch {
    // directory may already exist
  }
  const path = `${dir}/${filename}`;
  await FileSystem.writeAsStringAsync(path, ics, { encoding: FileSystem.EncodingType.UTF8 });
  Alert.alert(
    'Saved',
    `${filename} is saved in this app’s storage. Open ${FILES_APP_HINT}, then browse the ICS folder. You can also use Share → Save to Files to pick another location.`
  );
}
