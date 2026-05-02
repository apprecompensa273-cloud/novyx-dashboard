// =============================================================================
// NOVYX DASHBOARD — Servidor principal
// Login com Discord OAuth2 + Painel de configurações
// =============================================================================

require("dotenv").config();
const express        = require("express");
const session        = require("express-session");
const passport       = require("passport");
const DiscordStrategy = require("passport-discord").Strategy;
const axios          = require("axios");
const path           = require("path");
const Database       = require("better-sqlite3");

const app  = express();
const PORT = process.env.PORT || 4000;

// ── BANCO DE DADOS ────────────────────────────────────────────────────────────
const fs = require("fs");
const dbPath = process.env.DB_PATH || path.join(__dirname, "data", "novyx.db");

// Cria a pasta data se não existir
const dbDir = path.dirname(dbPath);
if (!fs.existsSync(dbDir)) fs.mkdirSync(dbDir, { recursive: true });

const db = new Database(dbPath);
db.pragma("journal_mode = WAL");

// Cria as tabelas se não existirem (banco novo)
db.exec(`
  CREATE TABLE IF NOT EXISTS guilds (
    guild_id TEXT PRIMARY KEY,
    prefix TEXT NOT NULL DEFAULT '>',
    welcome_channel TEXT,
    welcome_msg TEXT,
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
  );
  CREATE TABLE IF NOT EXISTS users (
    user_id TEXT PRIMARY KEY,
    coins INTEGER NOT NULL DEFAULT 0,
    bank INTEGER NOT NULL DEFAULT 0,
    xp INTEGER NOT NULL DEFAULT 0,
    level INTEGER NOT NULL DEFAULT 1,
    rep INTEGER NOT NULL DEFAULT 0,
    streak INTEGER NOT NULL DEFAULT 0,
    bio TEXT DEFAULT '',
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
  );
  CREATE TABLE IF NOT EXISTS guild_users (
    guild_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    xp INTEGER NOT NULL DEFAULT 0,
    level INTEGER NOT NULL DEFAULT 1,
    messages INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guild_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS warns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    mod_id TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT 'Sem motivo',
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
  );
  CREATE TABLE IF NOT EXISTS inventory (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL,
    item_id TEXT NOT NULL,
    amount INTEGER NOT NULL DEFAULT 1,
    UNIQUE(user_id, item_id)
  );
  CREATE TABLE IF NOT EXISTS shop (
    item_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    price INTEGER NOT NULL,
    emoji TEXT DEFAULT '📦'
  );
  CREATE TABLE IF NOT EXISTS marriages (
    user1_id TEXT NOT NULL,
    user2_id TEXT NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (unixepoch()),
    PRIMARY KEY (user1_id, user2_id)
  );
`);

// ── CONFIGURAÇÃO DO EJS ───────────────────────────────────────────────────────
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));
app.use(express.static(path.join(__dirname, "public")));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ── SESSÃO ────────────────────────────────────────────────────────────────────
app.use(session({
  secret: process.env.SESSION_SECRET || "novyx_secret_dev",
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 7 * 24 * 60 * 60 * 1000 }, // 7 dias
}));

// ── PASSPORT DISCORD ──────────────────────────────────────────────────────────
passport.use(new DiscordStrategy({
  clientID:     process.env.DISCORD_CLIENT_ID,
  clientSecret: process.env.DISCORD_CLIENT_SECRET,
  callbackURL:  process.env.DISCORD_CALLBACK_URL,
  scope: ["identify", "guilds"],
}, (accessToken, refreshToken, profile, done) => {
  profile.accessToken = accessToken;
  return done(null, profile);
}));

passport.serializeUser((user, done) => done(null, user));
passport.deserializeUser((user, done) => done(null, user));

app.use(passport.initialize());
app.use(passport.session());

// ── MIDDLEWARE ────────────────────────────────────────────────────────────────
function ensureAuth(req, res, next) {
  if (req.isAuthenticated()) return next();
  req.session.returnTo = req.originalUrl;
  res.redirect("/login");
}

// Verifica se o usuário tem permissão no servidor (MANAGE_GUILD = bit 5)
function hasManageGuild(guild) {
  return (BigInt(guild.permissions || 0) & BigInt(0x20)) !== BigInt(0);
}

// Busca dados do bot via API
async function getBotStats() {
  try {
    const res = await axios.get(`${process.env.BOT_API_URL || "http://localhost:3000"}/api/stats`, { timeout: 3000 });
    return res.data;
  } catch {
    return { online: false, guilds: 0, users: 0, ping: null };
  }
}

// ── ROTAS DE AUTH ─────────────────────────────────────────────────────────────
app.get("/login", (req, res) => {
  if (req.isAuthenticated()) return res.redirect("/dashboard");
  res.render("login");
});

app.get("/auth/discord", passport.authenticate("discord"));

app.get("/auth/callback",
  passport.authenticate("discord", { failureRedirect: "/login?error=1" }),
  (req, res) => {
    const returnTo = req.session.returnTo || "/dashboard";
    delete req.session.returnTo;
    res.redirect(returnTo);
  }
);

app.get("/logout", (req, res) => {
  req.logout(() => res.redirect("/"));
});

// ── ROTA PÚBLICA ──────────────────────────────────────────────────────────────
app.get("/", async (req, res) => {
  const stats = await getBotStats();
  res.render("home", { user: req.user || null, stats });
});

// ── DASHBOARD (lista de servidores) ───────────────────────────────────────────
app.get("/dashboard", ensureAuth, async (req, res) => {
  const stats  = await getBotStats();
  // filtra só servidores onde o usuário pode gerenciar (MANAGE_GUILD)
  const guilds = (req.user.guilds || []).filter(g => hasManageGuild(g));

  // marca quais servidores têm o bot
  const botGuildIds = new Set();
  try {
    const res2 = await axios.get(`${process.env.BOT_API_URL || "http://localhost:3000"}/api/guilds`, { timeout: 3000 });
    (res2.data || []).forEach(id => botGuildIds.add(id));
  } catch {}

  const guildsWithBot = guilds.map(g => ({ ...g, hasBot: botGuildIds.has(g.id) }));
  res.render("dashboard", { user: req.user, guilds: guildsWithBot, stats });
});

// ── SERVIDOR ESPECÍFICO ───────────────────────────────────────────────────────
app.get("/dashboard/:guildId", ensureAuth, async (req, res) => {
  const { guildId } = req.params;
  const guild = (req.user.guilds || []).find(g => g.id === guildId && hasManageGuild(g));
  if (!guild) return res.redirect("/dashboard?error=noperm");

  // config do servidor no banco
  let config = db.prepare("SELECT * FROM guilds WHERE guild_id = ?").get(guildId);
  if (!config) {
    db.prepare("INSERT OR IGNORE INTO guilds (guild_id) VALUES (?)").run(guildId);
    config = db.prepare("SELECT * FROM guilds WHERE guild_id = ?").get(guildId);
  }

  // warns recentes
  const warns = db.prepare("SELECT * FROM warns WHERE guild_id = ? ORDER BY created_at DESC LIMIT 20").all(guildId);

  // ranking do servidor
  const ranking = db.prepare(`
    SELECT gu.user_id, gu.xp, gu.level, gu.messages, u.coins
    FROM guild_users gu
    LEFT JOIN users u ON u.user_id = gu.user_id
    WHERE gu.guild_id = ?
    ORDER BY gu.level DESC, gu.xp DESC
    LIMIT 10
  `).all(guildId);

  // stats do servidor
  const serverStats = {
    totalWarns: db.prepare("SELECT COUNT(*) as c FROM warns WHERE guild_id = ?").get(guildId)?.c || 0,
    totalUsers: db.prepare("SELECT COUNT(*) as c FROM guild_users WHERE guild_id = ?").get(guildId)?.c || 0,
  };

  res.render("server", { user: req.user, guild, config, warns, ranking, serverStats });
});

// ── SALVAR CONFIG ─────────────────────────────────────────────────────────────
app.post("/dashboard/:guildId/config", ensureAuth, (req, res) => {
  const { guildId } = req.params;
  const guild = (req.user.guilds || []).find(g => g.id === guildId && hasManageGuild(g));
  if (!guild) return res.status(403).json({ error: "Sem permissão" });

  const { prefix, welcome_channel, welcome_msg } = req.body;

  db.prepare("INSERT OR IGNORE INTO guilds (guild_id) VALUES (?)").run(guildId);
  db.prepare("UPDATE guilds SET prefix = ?, welcome_channel = ?, welcome_msg = ? WHERE guild_id = ?")
    .run(
      (prefix || ">").slice(0, 5),
      welcome_channel || null,
      welcome_msg || null,
      guildId
    );

  res.json({ success: true, message: "Configurações salvas!" });
});

// ── REMOVER WARN ──────────────────────────────────────────────────────────────
app.delete("/dashboard/:guildId/warns/:warnId", ensureAuth, (req, res) => {
  const { guildId, warnId } = req.params;
  const guild = (req.user.guilds || []).find(g => g.id === guildId && hasManageGuild(g));
  if (!guild) return res.status(403).json({ error: "Sem permissão" });

  const warn = db.prepare("SELECT * FROM warns WHERE id = ? AND guild_id = ?").get(warnId, guildId);
  if (!warn) return res.status(404).json({ error: "Warn não encontrado" });

  db.prepare("DELETE FROM warns WHERE id = ?").run(warnId);
  res.json({ success: true });
});

// ── PERFIL DO USUÁRIO ─────────────────────────────────────────────────────────
app.get("/profile", ensureAuth, (req, res) => {
  const userId = req.user.id;
  const user   = db.prepare("SELECT * FROM users WHERE user_id = ?").get(userId);
  const marriage = db.prepare("SELECT * FROM marriages WHERE user1_id = ? OR user2_id = ?").get(userId, userId);
  const inventory = db.prepare(`
    SELECT i.*, s.name, s.emoji, s.description
    FROM inventory i
    LEFT JOIN shop s ON s.item_id = i.item_id
    WHERE i.user_id = ?
  `).all(userId);

  res.render("profile", { user: req.user, userData: user, marriage, inventory });
});

// ── START ──────────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`[Dashboard] Rodando em http://localhost:${PORT}`);
});
