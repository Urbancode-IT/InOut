import React from 'react';

/**
 * Public page: /download
 * APK location: set REACT_APP_APK_URL at build time, otherwise the file is served from
 * public/downloads/inout.apk (see public/downloads/README.txt).
 */
const APK_URL = process.env.REACT_APP_APK_URL || '/downloads/inout.apk';

const steps = [
  'Tap “Download for Android” below. The file is saved as inout.apk.',
  'Open the downloaded file. If Android asks, allow “Install unknown apps” for your browser.',
  'If Google Play Protect shows a warning, tap “More details” → “Install anyway”.',
  'Open InOut, sign in with your work email and password.',
  'Allow Camera and Location when asked — they are needed for check-in / check-out.',
];

const colors = {
  teal: '#159c8e',
  tealDark: '#0f7a6e',
  bg: '#f9fafb',
  text: '#1f2937',
  muted: '#6b7280',
  border: '#e5e7eb',
};

export default function DownloadApp() {
  return (
    <div
      style={{
        minHeight: '100vh',
        background: colors.bg,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px 16px',
        fontFamily: 'Montserrat, sans-serif',
        color: colors.text,
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 460,
          background: '#fff',
          border: `1px solid ${colors.border}`,
          borderRadius: 14,
          padding: 24,
          boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
        }}
      >
        <img
          src="/inout-logo.png"
          alt="InOut"
          style={{ display: 'block', height: 44, margin: '0 auto 12px', objectFit: 'contain' }}
          onError={(e) => {
            e.currentTarget.style.display = 'none';
          }}
        />
        <h1 style={{ fontSize: 22, margin: '0 0 4px', textAlign: 'center' }}>InOut for Android</h1>
        <p style={{ margin: '0 0 18px', textAlign: 'center', color: colors.muted, fontSize: 14 }}>
          Check in, check out, apply leave and view payslips from your phone.
        </p>

        <a
          href={APK_URL}
          download
          style={{
            display: 'block',
            textAlign: 'center',
            background: colors.teal,
            color: '#fff',
            padding: '12px 16px',
            borderRadius: 10,
            fontWeight: 700,
            textDecoration: 'none',
          }}
        >
          Download for Android
        </a>
        <p style={{ margin: '8px 0 0', textAlign: 'center', color: colors.muted, fontSize: 12 }}>
          Android 7.0 or newer · iPhone version is not available yet
        </p>

        <h2 style={{ fontSize: 15, margin: '22px 0 8px', color: colors.tealDark }}>How to install</h2>
        <ol style={{ margin: 0, paddingLeft: 20, color: colors.text, fontSize: 14, lineHeight: 1.7 }}>
          {steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>

        <p style={{ margin: '18px 0 0', color: colors.muted, fontSize: 12, textAlign: 'center' }}>
          Need help? Contact your admin.
        </p>
      </div>
    </div>
  );
}
