const { withAndroidManifest } = require('expo/config-plugins');

/**
 * Android 11+ package visibility: allow resolving whatsapp:// into the WhatsApp app.
 * @see https://developer.android.com/training/package-visibility
 */
function withWhatsappAndroidQueries(config) {
  return withAndroidManifest(config, (config) => {
    const manifest = config.modResults.manifest;
    const queries = manifest.queries ?? [];
    queries.push({
      package: [
        { $: { 'android:name': 'com.whatsapp' } },
        { $: { 'android:name': 'com.whatsapp.w4b' } },
      ],
    });
    manifest.queries = queries;
    return config;
  });
}

module.exports = withWhatsappAndroidQueries;
