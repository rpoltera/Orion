'use strict';
/** Sends one text message through the owner's Twilio account. */
const SERVICE = 'https://api.twilio.com/2010-04-01/Accounts';
const PATIENCE = 20000;
const PHONE = /^\+[1-9]\d{7,14}$/;

/** A number the way the service wants it, +15415550123, or '' when it is none. Ten digits are a US number. */
function asPhone(text) {
  const written = String(text || '').trim(), digits = written.replace(/[\s().-]/g, '').replace(/^\+/, '');
  if (!/^\d+$/.test(digits)) return '';
  const number = written.startsWith('+') ? `+${digits}` : digits.length === 10 ? `+1${digits}` : digits.length === 11 && digits[0] === '1' ? `+${digits}` : '';
  return PHONE.test(number) ? number : '';
}

/** account: { smsAccount, smsToken, smsFrom } */
async function sendText({ smsAccount, smsToken, smsFrom }, { to, text }, { service = SERVICE } = {}) {
  const answer = await fetch(`${service}/${smsAccount}/Messages.json`, {
    method: 'POST',
    headers: { Authorization: `Basic ${Buffer.from(`${smsAccount}:${smsToken}`).toString('base64')}` },
    body: new URLSearchParams({ To: to, From: smsFrom, Body: text }),
    signal: AbortSignal.timeout(PATIENCE),
  }).catch(() => { throw new Error('The text message service did not answer.'); });
  if (answer.ok) return;
  const { message } = await answer.json().catch(() => ({}));
  throw new Error(`The text message was refused: ${message || `error ${answer.status}`}`);
}

module.exports = { sendText, asPhone };
