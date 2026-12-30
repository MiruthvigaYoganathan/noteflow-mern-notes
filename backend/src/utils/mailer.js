const nodemailer = require('nodemailer');

let transporter = null;

function isSmtpConfigured() {
  return Boolean(
    process.env.SMTP_HOST &&
      process.env.SMTP_USER &&
      process.env.SMTP_PASS
  );
}

function getTransporter() {
  if (!isSmtpConfigured()) return null;
  if (transporter) return transporter;

  const port = Number(process.env.SMTP_PORT) || 587;
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });
  return transporter;
}

function getFromAddress() {
  return process.env.SMTP_FROM || process.env.SMTP_USER || 'no-reply@noteflow.app';
}

async function sendMail({ to, subject, html, text }) {
  const tx = getTransporter();
  if (!tx) {
    console.warn(
      `[Mailer] SMTP not configured. Could not send "${subject}" to ${to}. Configure SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS in backend/.env.`
    );
    return { sent: false, reason: 'SMTP_NOT_CONFIGURED' };
  }

  try {
    const info = await tx.sendMail({
      from: getFromAddress(),
      to,
      subject,
      text,
      html,
    });
    return { sent: true, messageId: info.messageId };
  } catch (err) {
    console.error(`[Mailer] Failed sending "${subject}" to ${to}:`, err.message);
    return { sent: false, reason: err.message };
  }
}

async function sendVerificationEmail(to, fullName, verifyUrl) {
  return sendMail({
    to,
    subject: 'Verify your NoteFlow email address',
    text: `Hi ${fullName},\n\nPlease verify your NoteFlow email address by opening this link:\n${verifyUrl}\n\nThis link expires in 24 hours.`,
    html: `
      <div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e7e5e0;border-radius:16px;background:#faf9f6;color:#1c1917;">
        <h2 style="margin:0 0 12px;color:#14532d;">Verify your NoteFlow email</h2>
        <p style="font-size:14px;line-height:1.6;">Hi <strong>${fullName}</strong>, click the button below to verify your email address and unlock your NoteFlow workspace.</p>
        <p style="margin:24px 0;">
          <a href="${verifyUrl}" style="background:#14532d;color:#ffffff;padding:12px 22px;border-radius:10px;text-decoration:none;font-weight:bold;display:inline-block;">Verify Email Address</a>
        </p>
        <p style="font-size:12px;color:#57534e;">This link expires in 24 hours. If you didn't create a NoteFlow account, you can safely ignore this email.</p>
      </div>
    `,
  });
}

async function sendPasswordResetEmail(to, fullName, resetUrl) {
  return sendMail({
    to,
    subject: 'Reset your NoteFlow password',
    text: `Hi ${fullName},\n\nReset your NoteFlow password using this link:\n${resetUrl}\n\nThis link expires in 30 minutes.`,
    html: `
      <div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e7e5e0;border-radius:16px;background:#faf9f6;color:#1c1917;">
        <h2 style="margin:0 0 12px;color:#14532d;">Reset your password</h2>
        <p style="font-size:14px;line-height:1.6;">Hi <strong>${fullName}</strong>, click below to set a new password for your NoteFlow account.</p>
        <p style="margin:24px 0;">
          <a href="${resetUrl}" style="background:#14532d;color:#ffffff;padding:12px 22px;border-radius:10px;text-decoration:none;font-weight:bold;display:inline-block;">Reset Password</a>
        </p>
        <p style="font-size:12px;color:#57534e;">This link expires in 30 minutes. If you didn't request this, no action is needed.</p>
      </div>
    `,
  });
}

async function sendEventReminderEmail(to, fullName, ev) {
  const timePart = ev.time ? ` at ${ev.time}` : '';
  return sendMail({
    to,
    subject: `Reminder: ${ev.title} (${ev.date}${timePart})`,
    text: `Hi ${fullName},\n\nReminder for your upcoming NoteFlow event:\n${ev.title}\nDate: ${ev.date}${timePart}\n${ev.notes ? 'Notes: ' + ev.notes : ''}`,
    html: `
      <div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e7e5e0;border-radius:16px;background:#faf9f6;color:#1c1917;">
        <h2 style="margin:0 0 8px;color:#ea580c;">Event Reminder</h2>
        <p style="font-size:14px;margin:0 0 14px;">Hi <strong>${fullName}</strong>, here's a reminder for your upcoming event:</p>
        <div style="background:#ffffff;border:1px solid #e7e5e0;border-radius:12px;padding:16px;">
          <h3 style="margin:0 0 6px;color:#14532d;">${ev.title}</h3>
          <p style="margin:0;font-size:13px;color:#57534e;"><strong>Date:</strong> ${ev.date}${timePart}</p>
          ${ev.notes ? `<p style="margin:6px 0 0;font-size:13px;color:#57534e;"><strong>Notes:</strong> ${ev.notes}</p>` : ''}
        </div>
      </div>
    `,
  });
}

module.exports = {
  isSmtpConfigured,
  sendVerificationEmail,
  sendPasswordResetEmail,
  sendEventReminderEmail,
};
