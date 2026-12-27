// Dang'ara (Farg'ona) namoz vaqtlari, Asr — Hanafiy. Manba: api.aladhan.com (hisoblangan)
// Masjid vaqtiga moslash: daqiqa qo'shing yoki ayiring (masalan: 2 yoki -3)
const TUZATISH = { Fajr: 0, Sunrise: 0, Dhuhr: 0, Asr: 0, Maghrib: 0, Isha: 0 };
const NOMLAR = { Fajr: 'Bomdod', Sunrise: 'Quyosh', Dhuhr: 'Peshin', Asr: 'Asr', Maghrib: 'Shom', Isha: 'Xufton' };

module.exports = (bot, db) => {
  db.exec(`CREATE TABLE IF NOT EXISTS namoz_chats(chat INTEGER PRIMARY KEY, sent TEXT);
    CREATE TABLE IF NOT EXISTS namoz_kesh(day TEXT PRIMARY KEY, data TEXT);`);

  // O'zbekiston vaqti (UTC+5)
  const hozir = () => new Date(Date.now() + 5 * 3600e3).toISOString();
  const daqiqa = t => +t.slice(0, 2) * 60 + +t.slice(3, 5);

  async function vaqtlar() {
    const day = hozir().slice(0, 10);
    let row = db.prepare('SELECT data FROM namoz_kesh WHERE day=?').get(day);
    if (!row) {
      const [y, m, d] = day.split('-');
      const url = `https://api.aladhan.com/v1/timings/${d}-${m}-${y}?latitude=40.58&longitude=70.92` +
        '&method=99&methodSettings=15.5,null,15.5&school=1&timezonestring=Asia/Tashkent';
      const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (!res.ok) throw new Error('Aladhan: ' + res.status);
      row = { data: JSON.stringify((await res.json()).data.timings) };
      db.prepare('INSERT OR REPLACE INTO namoz_kesh VALUES(?,?)').run(day, row.data);
    }
    const t = JSON.parse(row.data);
    return Object.keys(NOMLAR).map(k => {
      const n = daqiqa(t[k]) + TUZATISH[k];
      const vaqt = `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
      return { key: k, nom: NOMLAR[k], vaqt, n };
    });
  }

  const admin = async ctx => ctx.message.sender_chat?.id === ctx.chat.id ||
    ['creator', 'administrator'].includes((await ctx.getChatMember(ctx.from.id)).status);

  bot.command('namoz', async ctx => {
    try {
      const list = await vaqtlar();
      await ctx.reply('🕌 Dang‘ara, bugungi namoz vaqtlari:\n\n' +
        list.map(v => `${v.nom}: ${v.vaqt}`).join('\n'));
    } catch (e) {
      console.error(e.message);
      await ctx.reply('Vaqtlarni hozir olib bo‘lmadi, internetni tekshiring.');
    }
  });
  bot.command('eslatma_on', async ctx => {
    if (!await admin(ctx)) return ctx.reply('⛔ Faqat adminlar uchun.');
    db.prepare('INSERT OR IGNORE INTO namoz_chats VALUES(?,NULL)').run(ctx.chat.id);
    return ctx.reply('✅ Namoz eslatmasi yoqildi.');
  });
  bot.command('eslatma_off', async ctx => {
    if (!await admin(ctx)) return ctx.reply('⛔ Faqat adminlar uchun.');
    db.prepare('DELETE FROM namoz_chats WHERE chat=?').run(ctx.chat.id);
    return ctx.reply('🔕 Eslatma o‘chirildi.');
  });

  let band = false;
  setInterval(async () => {
    if (band) return;
    band = true;
    try {
      const chats = db.prepare('SELECT * FROM namoz_chats').all();
      if (!chats.length) return;
      const iso = hozir(), now = daqiqa(iso.slice(11, 16));
      const v = (await vaqtlar()).find(x => x.key !== 'Sunrise' && now >= x.n && now - x.n < 5);
      if (!v) return;
      const belgi = `${iso.slice(0, 10)} ${v.key}`;
      for (const c of chats) {
        if (c.sent === belgi) continue;
        try {
          await bot.telegram.sendMessage(c.chat, `🕌 ${v.nom} vaqti kirdi (${v.vaqt}). Dang‘ara`);
          db.prepare('UPDATE namoz_chats SET sent=? WHERE chat=?').run(belgi, c.chat);
        } catch (e) { console.error(e.message); }
      }
    } catch (e) { console.error(e.message); }
    finally { band = false; }
  }, 30000);
};
