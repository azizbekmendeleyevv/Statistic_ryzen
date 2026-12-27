process.env.TZ = 'Asia/Tashkent';
const { Telegraf } = require('telegraf');
const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const cfg = { token: process.env.BOT_TOKEN };

const bot = new Telegraf(cfg.token);
const db = new DatabaseSync(path.join(__dirname, 'bot.db'));
db.exec(`
CREATE TABLE IF NOT EXISTS users(chat INTEGER, id INTEGER, name TEXT, username TEXT, seen INTEGER, PRIMARY KEY(chat,id));
CREATE TABLE IF NOT EXISTS stats(chat INTEGER, id INTEGER, day TEXT, n INTEGER, PRIMARY KEY(chat,id,day));`);
const run = (s, ...a) => db.prepare(s).run(...a);
const all = (s, ...a) => db.prepare(s).all(...a);
const get = (s, ...a) => db.prepare(s).get(...a);

const day = (back = 0) => {
  const d = new Date(Date.now() - back * 864e5);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const isGroup = ctx => ctx.chat?.type.endsWith('group');

// Xabarlarni sanash
bot.on('message', (ctx, next) => {
  const m = ctx.message, u = ctx.from;
  if (isGroup(ctx) && !u.is_bot && !m.sender_chat && !m.new_chat_members && !m.left_chat_member) {
    run('INSERT OR REPLACE INTO users VALUES(?,?,?,?,?)', ctx.chat.id, u.id, u.first_name,
      (u.username || '').toLowerCase(), Date.now());
    run('INSERT INTO stats VALUES(?,?,?,1) ON CONFLICT DO UPDATE SET n=n+1', ctx.chat.id, u.id, day());
  }
  return next();
});

const HELP = `📊 Statistika boti

/top — haftaning eng faol a’zolari
/stats — guruh faolligi
/namoz — bugungi namoz vaqtlari
/eslatma_on — eslatmani yoqish (admin)
/eslatma_off — eslatmani o‘chirish (admin)`;
bot.start(ctx => ctx.reply(HELP));
bot.help(ctx => ctx.reply(HELP));
bot.use((ctx, next) => isGroup(ctx) ? next() : ctx.reply('Bu buyruq guruhda ishlaydi.'));

// ---------- Statistika ----------
const top = (chat, since) => all(`SELECT u.id, u.name, SUM(s.n) n FROM stats s
  JOIN users u ON u.chat=s.chat AND u.id=s.id
  WHERE s.chat=? AND s.day>=? GROUP BY u.id ORDER BY n DESC LIMIT 10`, chat, since);
bot.command('top', ctx => ctx.reply('🏆 Haftaning eng faollari:\n' +
  (top(ctx.chat.id, day(6)).map((u, i) => `${i + 1}. ${u.name} — ${u.n}`).join('\n') || 'Hali yo‘q')));
bot.command('stats', ctx => {
  const sum = since => get('SELECT COALESCE(SUM(n),0) n, COUNT(DISTINCT id) u FROM stats WHERE chat=? AND day>=?',
    ctx.chat.id, since);
  const t = sum(day()), w = sum(day(6)), a = sum('0');
  const days = [6, 5, 4, 3, 2, 1, 0].map(i => `${day(i).slice(5)}: ${
    get('SELECT COALESCE(SUM(n),0) n FROM stats WHERE chat=? AND day=?', ctx.chat.id, day(i)).n}`);
  return ctx.reply(`📊 Bugun: ${t.n} xabar, ${t.u} faol a’zo\nHafta: ${w.n} xabar, ${w.u} faol a’zo\n` +
    `Jami: ${a.n} xabar\n\n${days.join('\n')}`);
});

require('./namoz')(bot, db);
bot.catch(e => console.error('Xato:', e.message));
bot.launch(() => console.log('✅ Bot ishga tushdi'))
  .catch(e => { console.error('Ishga tushmadi:', e.message); process.exit(1); });
process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
