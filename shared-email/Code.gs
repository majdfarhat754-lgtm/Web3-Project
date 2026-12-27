// AutoDrive public signup. Only the fixed verification template can be sent.
function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    if (!e.postData || e.postData.contents.length > 1024) return reply_('denied');
    const input = JSON.parse(e.postData.contents);
    if (!input || typeof input.email !== 'string' || typeof input.challenge !== 'string' ||
        !/^[0-9a-f]{64}$/.test(input.challenge)) return reply_('denied');
    const email = input.email.trim().toLowerCase();
    if (email.length > 150 || !/^[a-z0-9!#$%&'*+\/=?^_`{|}~.-]{1,64}@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(email) ||
        email.startsWith('.') || email.includes('..') || email.includes('.@')) return reply_('denied');
    if (!lock.tryLock(5000)) return reply_('busy');
    const store = PropertiesService.getScriptProperties();

    const now = Date.now();
    const key = 'verification:' + email;
    const record = JSON.parse(store.getProperty(key) || '{}');
    if (input.action === 'verify') {
      if (!record.code || record.challenge !== input.challenge ||
          now >= record.expires || record.attempts <= 0) return reply_('expired');
      const matches = record.code === input.code;
      record.attempts--;
      if (matches || !record.attempts) delete record.code;
      store.setProperty(key, JSON.stringify(record));
      return reply_(matches ? 'verified' : record.attempts ? 'incorrect' : 'expired');
    }
    if (input.action !== 'send') return reply_('denied');
    const day = new Date(now).toISOString().slice(0, 10);
    const count = record.day === day ? record.count : 0;
    const usage = JSON.parse(store.getProperty('senderUsage') || '{}');
    const total = usage.day === day ? usage.total : 0;
    const recent = (usage.recent || []).filter(t => now - t < 60000);
    if (now - record.sentAt < 60000 || count >= 10 || total >= 50 || recent.length >= 5 ||
        MailApp.getRemainingDailyQuota() < 1) return reply_('limited');
    if (usage.day !== day) {
      const saved = store.getProperties();
      for (const id of Object.keys(saved)) {
        if (id.startsWith('verification:') && JSON.parse(saved[id]).expires <= now) store.deleteProperty(id);
      }
    }

    let number;
    do {
      number = parseInt(Utilities.getUuid().slice(0, 5), 16);
    } while (number >= 1000000);
    const code = String(number).padStart(6, '0');
    store.setProperty('senderUsage', JSON.stringify({day, total: total + 1, recent: recent.concat(now)}));
    MailApp.sendEmail({
      to: email,
      name: 'AutoDrive Dealership',
      subject: 'Verify your email for AutoDrive',
      body: 'Your AutoDrive verification code is ' + code +
        '. It expires in 10 minutes. Keep it private. Ignore this if you did not request it.',
      htmlBody: '<div style="max-width:480px;margin:auto;font:16px Arial;color:#102445">' +
        '<div style="background:#0b1e3b;color:white;font-size:24px;padding:22px;border-bottom:4px solid #2563eb"><b>Auto<span style="color:#85baff">Drive</span></b></div>' +
        '<h2>Verify your email</h2><p>Enter this code on your AutoDrive sign-up page.</p>' +
        '<div style="background:#eff5ff;padding:22px;text-align:center;color:#1748a5;font:bold 32px monospace;letter-spacing:6px">' +
        code + '</div><p>Expires in 10 minutes. Keep your code private.</p>' +
        '<p>If you did not request this email, you can ignore it.</p></div>'
    });
    store.setProperty(key, JSON.stringify({
      day, count: count + 1, sentAt: now, expires: now + 600000,
      code, attempts: 5, challenge: input.challenge
    }));
    return reply_('sent');
  } catch (err) {
    return reply_('unavailable');
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}

function reply_(status) {
  return ContentService.createTextOutput(JSON.stringify({status}))
    .setMimeType(ContentService.MimeType.JSON);
}
