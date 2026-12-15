import React from 'react';

/**
 * Public page: /privacy
 * Required for Google Play Data safety and store listing.
 */
const colors = {
  teal: '#159c8e',
  bg: '#f9fafb',
  text: '#1f2937',
  muted: '#6b7280',
  border: '#e5e7eb',
};

const sections = [
  {
    title: 'Who we are',
    body: 'InOut is an attendance and HR app for UrbanCode employees and contractors. It is operated by UrbanCode. Contact: support@urbancode.tech.',
  },
  {
    title: 'What data we collect',
    body: 'Account details (name, work email, employee ID, phone, address, bank and document details you upload). Attendance data (check-in / check-out times, office location at punch, selfie photo for verification). Device data needed for the feature you use (camera for selfies and profile photos, approximate / precise location at check-in, biometric unlock on your device only). App preferences stored on your phone (theme, local reminders, saved EOD drafts).',
  },
  {
    title: 'How we use the data',
    body: 'To run attendance, leave, payslips, tasks, and related HR workflows for your employer. Selfies and location are used only to verify that a check-in or check-out happened at the workplace. We do not sell your personal data.',
  },
  {
    title: 'Where data is stored',
    body: 'Account and attendance data are stored on UrbanCode servers (api.inout.urbancode.tech). Biometric unlock stays on your device and is never uploaded. Theme and local reminder settings stay on your device.',
  },
  {
    title: 'Sharing',
    body: 'Data is shared only with your employer’s authorised admins inside InOut, and with infrastructure providers needed to host the service. We do not share data with advertisers.',
  },
  {
    title: 'Retention',
    body: 'Attendance, leave, and HR records are kept for as long as your employer requires for payroll and compliance. You can ask your admin or support@urbancode.tech to update or delete account data subject to legal retention needs.',
  },
  {
    title: 'Your choices',
    body: 'You can deny camera or location permission, but check-in / check-out will not work without them. You can turn off biometric unlock and local reminders in the app. Uninstalling the app removes data stored only on the device.',
  },
  {
    title: 'Children',
    body: 'InOut is for workplace use by adults. It is not directed at children under 13.',
  },
  {
    title: 'Changes',
    body: 'We may update this policy when the app or legal requirements change. The “Last updated” date at the top of this page will change when we do.',
  },
  {
    title: 'Contact',
    body: 'Questions about privacy: support@urbancode.tech',
  },
];

export default function PrivacyPolicy() {
  return (
    <div
      style={{
        minHeight: '100vh',
        background: colors.bg,
        padding: '32px 16px 48px',
        fontFamily: 'Montserrat, system-ui, sans-serif',
        color: colors.text,
      }}
    >
      <div
        style={{
          maxWidth: 720,
          margin: '0 auto',
          background: '#fff',
          border: `1px solid ${colors.border}`,
          borderRadius: 14,
          padding: '28px 24px',
          boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
        }}
      >
        <p style={{ margin: 0, color: colors.teal, fontWeight: 700, fontSize: 13, letterSpacing: 0.4 }}>INOUT</p>
        <h1 style={{ fontSize: 26, margin: '6px 0 8px' }}>Privacy Policy</h1>
        <p style={{ margin: '0 0 24px', color: colors.muted, fontSize: 14 }}>Last updated: 15 December 2026</p>

        {sections.map((s) => (
          <section key={s.title} style={{ marginBottom: 22 }}>
            <h2 style={{ fontSize: 16, margin: '0 0 8px' }}>{s.title}</h2>
            <p style={{ margin: 0, lineHeight: 1.65, color: colors.text, fontSize: 14 }}>{s.body}</p>
          </section>
        ))}
      </div>
    </div>
  );
}
