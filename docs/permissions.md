# App permissions (iOS & Android)

This document maps **why** the app requests each capability. Store-facing strings live in `app.json` (iOS `infoPlist`, Android `permissions`, and plugin configs). **Keep this file and `app.json` in sync** when adding features or plugins.

## iOS (`NS*UsageDescription`)

| Key | User-facing purpose |
|-----|---------------------|
| `NSMicrophoneUsageDescription` | Voice input to the assistant and recording voice messages. |
| `NSCameraUsageDescription` | Profile photo, sharing images with the assistant, and attaching photos in documents or support flows. |
| `NSPhotoLibraryUsageDescription` | Choosing existing photos for profile, assistant, documents, or support attachments. |
| `NSContactsUsageDescription` | Importing people into keep-in-touch lists and choosing phone numbers when inviting others. |

## Android (`android.permissions`)

| Permission | Purpose |
|------------|---------|
| `CAMERA` | Same as iOS camera: profile, assistant, documents, support. |
| `READ_MEDIA_IMAGES` | Photo access on modern Android for picking images. |
| `READ_EXTERNAL_STORAGE` / `WRITE_EXTERNAL_STORAGE` | Legacy storage access where still required for saving or picking files (SDK-dependent). |
| `READ_CONTACTS` / `WRITE_CONTACTS` | Read for imports and invites; write only if the app saves contact info back (see product behavior). |
| `RECORD_AUDIO` | Voice messages and assistant voice input. |
| `MODIFY_AUDIO_SETTINGS` | Audio routing / session behavior for playback and recording. |
| `POST_NOTIFICATIONS` | Local and push notifications (Android 13+). |

## Expo plugins (runtime permission copy)

| Plugin | Config key | Purpose |
|--------|------------|---------|
| `expo-audio` | `microphonePermission` | Recording voice for the assistant. |
| `expo-image-picker` | `photosPermission`, `cameraPermission` | Library and camera for profile, assistant, documents, support. |
| `expo-contacts` | `contactsPermission` | Keep-in-touch lists and invitation phone numbers. |
| `expo-notifications` | (defaults + channels) | Reminders and household notifications. |

## Review checklist

- [ ] New feature needs a new permission → update **both** `app.json` and this table.
- [ ] Strings should name **GaraaAI** and describe **what the user gets**, not SDK internals.
- [ ] iOS plugin strings and `infoPlist` entries should not contradict each other.
