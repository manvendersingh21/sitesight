#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');

function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const out = {};
  for (const rawLine of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (value && !value.startsWith('[')) {
      out[key] = value;
    }
  }
  return out;
}

const sources = [
  path.join(root, '.env.firebase'),
  path.join(root, 'web', '.env.local'),
  path.join(root, '.env'),
];

const merged = {};
for (const src of sources.reverse()) {
  Object.assign(merged, parseEnvFile(src));
}

const allowedKeys = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_STORAGE_BUCKET',
  'VITE_FIREBASE_MESSAGING_SENDER_ID',
  'VITE_FIREBASE_APP_ID',
  'VITE_FIREBASE_MEASUREMENT_ID',
  'VITE_FIREBASE_VAPID_KEY',
  'VITE_FIREBASE_APPCHECK_SITE_KEY',
  'VITE_FIREBASE_APPCHECK_DEBUG_TOKEN',
  'VITE_FIREBASE_USE_EMULATORS',
  'VITE_GOOGLE_PAY_MERCHANT_NAME',
  'VITE_BUSINESS_PHONE',
];

const projectId = merged.VITE_FIREBASE_PROJECT_ID || merged.FIREBASE_PROJECT_ID || 'sitesight-51fe4';
const projectNumber = merged.VITE_FIREBASE_MESSAGING_SENDER_ID || '614691790841';
const storageBucket = merged.VITE_FIREBASE_STORAGE_BUCKET || `${projectId}.firebasestorage.app`;
const authDomain = merged.VITE_FIREBASE_AUTH_DOMAIN || `${projectId}.firebaseapp.com`;
const apiKey = merged.VITE_FIREBASE_API_KEY || 'REPLACE_WITH_FIREBASE_API_KEY';
const webAppId = merged.VITE_FIREBASE_APP_ID || `1:${projectNumber}:web:0000000000000000`;

const cleanEnvLines = [];
for (const key of allowedKeys) {
  const val = merged[key];
  if (val) cleanEnvLines.push(`${key}=${val}`);
}
if (!merged.VITE_FIREBASE_PROJECT_ID) cleanEnvLines.push(`VITE_FIREBASE_PROJECT_ID=${projectId}`);
if (!merged.VITE_FIREBASE_AUTH_DOMAIN) cleanEnvLines.push(`VITE_FIREBASE_AUTH_DOMAIN=${authDomain}`);
if (!merged.VITE_FIREBASE_STORAGE_BUCKET) cleanEnvLines.push(`VITE_FIREBASE_STORAGE_BUCKET=${storageBucket}`);
if (!merged.VITE_FIREBASE_MESSAGING_SENDER_ID) cleanEnvLines.push(`VITE_FIREBASE_MESSAGING_SENDER_ID=${projectNumber}`);
if (!merged.VITE_FIREBASE_USE_EMULATORS) cleanEnvLines.push('VITE_FIREBASE_USE_EMULATORS=false');

const envBody = `${cleanEnvLines.join('\n')}\n`;

fs.mkdirSync(path.join(root, 'web'), { recursive: true });
fs.writeFileSync(path.join(root, 'web', '.env.local'), envBody, 'utf8');

fs.mkdirSync(path.join(root, 'desktop'), { recursive: true });
fs.writeFileSync(path.join(root, 'desktop', '.env.local'), envBody, 'utf8');

fs.mkdirSync(path.join(root, 'chrome-extension'), { recursive: true });
fs.writeFileSync(path.join(root, 'chrome-extension', '.env.local'), envBody, 'utf8');

// Also clean root .env if it exists so legacy non-Firebase keys are removed.
if (fs.existsSync(path.join(root, '.env'))) {
  const rootEnvLines = [
    `FIREBASE_PROJECT_ID=${projectId}`,
    ...cleanEnvLines,
  ];
  fs.writeFileSync(path.join(root, '.env'), `${rootEnvLines.join('\n')}\n`, 'utf8');
}

const googleServices = {
  project_info: {
    project_number: projectNumber,
    project_id: projectId,
    storage_bucket: storageBucket,
  },
  client: [
    {
      client_info: {
        mobilesdk_app_id: `1:${projectNumber}:android:sitesighthybrid01`,
        android_client_info: {
          package_name: 'com.sitesight.hybrid',
        },
      },
      oauth_client: [],
      api_key: [
        {
          current_key: apiKey,
        },
      ],
      services: {
        appinvite_service: {
          other_platform_oauth_client: [],
        },
      },
    },
  ],
  configuration_version: '1',
};

const androidConfigPath = path.join(root, 'android', 'app', 'google-services.json');
const iosConfigPath = path.join(root, 'apple', 'SiteSight', 'GoogleService-Info.plist');
const keptNativeConfigs = [];

fs.mkdirSync(path.join(root, 'android', 'app'), { recursive: true });
if (fs.existsSync(androidConfigPath)) {
  keptNativeConfigs.push('android/app/google-services.json');
} else {
  fs.writeFileSync(androidConfigPath, `${JSON.stringify(googleServices, null, 2)}\n`, 'utf8');
}

const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
\t<key>API_KEY</key>
\t<string>${apiKey}</string>
\t<key>GCM_SENDER_ID</key>
\t<string>${projectNumber}</string>
\t<key>PLIST_VERSION</key>
\t<string>1</string>
\t<key>BUNDLE_ID</key>
\t<string>com.sitesight.hybrid</string>
\t<key>PROJECT_ID</key>
\t<string>${projectId}</string>
\t<key>STORAGE_BUCKET</key>
\t<string>${storageBucket}</string>
\t<key>IS_ADS_ENABLED</key>
\t<false/>
\t<key>IS_ANALYTICS_ENABLED</key>
\t<false/>
\t<key>IS_APPINVITE_ENABLED</key>
\t<true/>
\t<key>IS_GCM_ENABLED</key>
\t<true/>
\t<key>IS_SIGNIN_ENABLED</key>
\t<true/>
\t<key>GOOGLE_APP_ID</key>
\t<string>${webAppId}</string>
</dict>
</plist>
`;

fs.mkdirSync(path.join(root, 'apple', 'SiteSight'), { recursive: true });
if (fs.existsSync(iosConfigPath)) {
  keptNativeConfigs.push('apple/SiteSight/GoogleService-Info.plist');
} else {
  fs.writeFileSync(iosConfigPath, plist, 'utf8');
}

for (const jsonFile of ['firebase.json', '.firebaserc', 'firestore.indexes.json', 'remoteconfig.template.json']) {
  JSON.parse(fs.readFileSync(path.join(root, jsonFile), 'utf8'));
}

console.log(`Configured project: ${projectId}`);
console.log('Updated: web/.env.local, desktop/.env.local, chrome-extension/.env.local');
if (keptNativeConfigs.length > 0) {
  console.log(`Kept existing Firebase-downloaded native configs: ${keptNativeConfigs.join(', ')}`);
}
console.log('Checklist in Firebase Console:');
console.log('  1. Build -> AI Logic -> Enable Gemini Developer API');
console.log('  2. Build -> App Check -> Register Web/Android/Apple apps (or manage debug tokens)');
console.log('  3. Build -> Authentication -> Enable Google & Anonymous (for 1-click Judge Demo)');
console.log('  4. Build -> Firestore Database & Storage -> Deploy rules via firebase deploy');
