import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import express from 'express';
import cors from 'cors';
import { Telegraf, Markup } from 'telegraf';

const BOT_TOKEN = process.env.BOT_TOKEN;
const ADMIN_ID = Number(process.env.ADMIN_ID || '0');
const WEBAPP_URL = process.env.WEBAPP_URL;
const PORT = process.env.PORT || 3000;

if (!BOT_TOKEN) throw new Error('Missing BOT_TOKEN');
if (!ADMIN_ID) throw new Error('Missing ADMIN_ID');
if (!WEBAPP_URL) throw new Error('Missing WEBAPP_URL');

const app = express();
app.use(cors());
app.use(express.json());

const STATE_FILE = path.join(process.cwd(), 'state.json');

function loadState() {
  try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); }
  catch { return { isOpen: false, reopenAt: null, windowId: 1 }; }
}
function saveState(s) { fs.writeFileSync(STATE_FILE, JSON.stringify(s, null, 2), 'utf8'); }
function addMinutesIso(mins) { const d = new Date(); d.setMinutes(d.getMinutes() + mins); return d.toISOString(); }
function parseDurationToMinutes(text) {
  // принимает: "60", "15m", "2h", "1d"
  const s = String(text || '').trim().toLowerCase();
  if (!s) return null;

  const m = s.match(/^(\d+)\s*([mhd])?$/);
  if (!m) return null;

  const n = Number(m[1]);
  const unit = m[2] || 'm';
  if (!Number.isFinite(n) || n <= 0) return null;

  if (unit === 'm') return n;
  if (unit === 'h') return n * 60;
  if (unit === 'd') return n * 1440;
  return null;
}


let state = loadState();

function refreshAutoOpen() {
  if (!state.isOpen && state.reopenAt) {
    if (Date.now() >= new Date(state.reopenAt).getTime()) {
      state.isOpen = true;
      state.reopenAt = null;
      saveState(state);
    }
  }
}
setInterval(refreshAutoOpen, 1000);

const tracks = [
  {
    id: "t1",
    title: "Track 01 (demo)",
    audioUrl: "PASTE_AUDIO_URL_1",
    links: {
      spotify: "PASTE_SPOTIFY_LINK",
      apple: "PASTE_APPLE_LINK",
      youtube: "PASTE_YT_LINK"
    },
    note: "1–2 строки контекста."
  }
];

app.get('/state', (req, res) => {
  refreshAutoOpen();
  res.json({ isOpen: state.isOpen, reopenAt: state.reopenAt, windowId: state.windowId });
});

app.get('/tracks', (req, res) => {
  refreshAutoOpen();
  if (!state.isOpen) return res.status(403).json({ error: 'CLOSED' });
  res.json({ tracks });
});

const bot = new Telegraf(BOT_TOKEN);

function isAdmin(ctx) {
  return ctx.from && ctx.from.id === ADMIN_ID;
}

bot.start(async (ctx) => {
  await ctx.reply(
    'BACKROOM',
    Markup.inlineKeyboard([ Markup.button.webApp('OPEN BACKROOM', WEBAPP_URL) ])
  );
});

bot.command('status', async (ctx) => {
  refreshAutoOpen();
  const status = state.isOpen ? 'OPEN' : 'CLOSED';
  const extra = (!state.isOpen && state.reopenAt) ? `\nreopenAt: ${state.reopenAt}` : '';
  await ctx.reply(`status: ${status}\nwindow: ${state.windowId}${extra}`);
});

bot.command('open', async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply('nope');
  state.isOpen = true;
  state.reopenAt = null;
  saveState(state);
  await ctx.reply(`status: OPEN\nwindow: ${state.windowId}`);
});

bot.command('close', async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply('nope');

  // /close 60  | /close 15m | /close 2h | /close 1d
  const parts = (ctx.message?.text || '').trim().split(/\s+/);
  const minsParsed = parseDurationToMinutes(parts[1]);
  const mins = minsParsed ?? 180;
  const safeMins = Math.min(Math.max(1, mins), 24 * 60);

  state.isOpen = false;
  state.reopenAt = addMinutesIso(safeMins);
  state.windowId += 1;
  saveState(state);

  await ctx.reply(`status: CLOSED\nwindow: ${state.windowId}\nreopens in: ${safeMins} min\nreopenAt: ${state.reopenAt}`);
});

bot.command('setwindow', async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply('nope');
  const parts = (ctx.message?.text || '').trim().split(/\s+/);
  const n = Number(parts[1]);
  if (!Number.isFinite(n) || n < 1) return ctx.reply('usage: /setwindow 1');
  state.windowId = Math.floor(n);
  saveState(state);
  ctx.reply(`ok. window: ${state.windowId}`);
});

bot.command('resetwindows', async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply('nope');
  state.windowId = 1;
  saveState(state);
  ctx.reply('ok. window reset to 1');
});


bot.launch();

app.get('/', (req, res) => res.send('ok'));
app.listen(PORT, () => console.log(`Server on :${PORT}`));

process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
