import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import initSqlJs from 'sql.js'

const DATA_DIR = process.env.STUG_DATA_DIR || path.join(process.cwd(), 'data')
fs.mkdirSync(path.join(DATA_DIR, 'uploads'), { recursive: true })
const DB_FILE = path.join(DATA_DIR, 'stug.sqlite')

const SQL = await initSqlJs()
let db
export const uploadsDir = path.join(DATA_DIR, 'uploads')

let saveTimer = null
export function persist() {
  if (saveTimer) return
  saveTimer = setTimeout(() => {
    saveTimer = null
    try {
      fs.writeFileSync(DB_FILE, Buffer.from(db.export()))
    } catch (e) {
      console.error('persist failed', e.message)
    }
  }, 150)
}

export function all(sql, params = []) {
  const stmt = db.prepare(sql)
  try {
    stmt.bind(params)
    const rows = []
    while (stmt.step()) rows.push(stmt.getAsObject())
    return rows
  } finally {
    stmt.free()
  }
}
export const get = (sql, params = []) => all(sql, params)[0] || null
export function run(sql, params = []) {
  db.run(sql, params)
  persist()
}
export function insert(sql, params = []) {
  db.run(sql, params)
  persist()
  const row = get('SELECT last_insert_rowid() AS id')
  return row ? row.id : null
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name TEXT NOT NULL, username TEXT NOT NULL UNIQUE,
  email TEXT, phone TEXT, password_hash TEXT NOT NULL,
  dob TEXT, gender TEXT, bio TEXT DEFAULT '', location TEXT DEFAULT '',
  avatar TEXT DEFAULT '', cover TEXT DEFAULT '', interests TEXT DEFAULT '[]',
  verified INTEGER DEFAULT 0, role TEXT DEFAULT 'user',
  banned INTEGER DEFAULT 0, ban_reason TEXT DEFAULT '', muted INTEGER DEFAULT 0,
  warns INTEGER DEFAULT 0, coins INTEGER DEFAULT 250, points INTEGER DEFAULT 0,
  last_reward TEXT DEFAULT '', private INTEGER DEFAULT 0, notif_prefs INTEGER DEFAULT 1,
  created_at INTEGER NOT NULL, last_seen INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS otps (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, code TEXT NOT NULL, purpose TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS follows (follower_id INTEGER NOT NULL, following_id INTEGER NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (follower_id, following_id));
CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, text TEXT DEFAULT '',
  media TEXT DEFAULT '[]', kind TEXT DEFAULT 'post', channel_id INTEGER, group_id INTEGER,
  location TEXT DEFAULT '', audience TEXT DEFAULT 'everyone', hashtags TEXT DEFAULT '[]',
  mentions TEXT DEFAULT '[]', pinned INTEGER DEFAULT 0, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS comments (id INTEGER PRIMARY KEY AUTOINCREMENT, post_id INTEGER NOT NULL, user_id INTEGER NOT NULL, text TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS likes (post_id INTEGER NOT NULL, user_id INTEGER NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (post_id, user_id));
CREATE TABLE IF NOT EXISTS saved (post_id INTEGER NOT NULL, user_id INTEGER NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (post_id, user_id));
CREATE TABLE IF NOT EXISTS chats (id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT DEFAULT 'direct', ref_id INTEGER, user_a INTEGER, user_b INTEGER, pinned INTEGER DEFAULT 0, muted INTEGER DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, chat_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
  text TEXT DEFAULT '', media TEXT DEFAULT '[]', kind TEXT DEFAULT 'text', reply_to INTEGER,
  reactions TEXT DEFAULT '{}', deleted INTEGER DEFAULT 0, seen INTEGER DEFAULT 0, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS chat_reads (chat_id INTEGER NOT NULL, user_id INTEGER NOT NULL, last_read INTEGER DEFAULT 0, PRIMARY KEY (chat_id, user_id));
CREATE TABLE IF NOT EXISTS groups (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT DEFAULT '', photo TEXT DEFAULT '', privacy TEXT DEFAULT 'public', owner_id INTEGER NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS group_members (group_id INTEGER NOT NULL, user_id INTEGER NOT NULL, role TEXT DEFAULT 'member', created_at INTEGER NOT NULL, PRIMARY KEY (group_id, user_id));
CREATE TABLE IF NOT EXISTS channels (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT DEFAULT '', photo TEXT DEFAULT '', privacy TEXT DEFAULT 'public', owner_id INTEGER NOT NULL, official INTEGER DEFAULT 0, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS channel_followers (channel_id INTEGER NOT NULL, user_id INTEGER NOT NULL, muted INTEGER DEFAULT 0, created_at INTEGER NOT NULL, PRIMARY KEY (channel_id, user_id));
CREATE TABLE IF NOT EXISTS music (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, artist_name TEXT NOT NULL, artist_id INTEGER, cover TEXT DEFAULT '', audio_url TEXT DEFAULT '', user_id INTEGER, likes_count INTEGER DEFAULT 0, plays INTEGER DEFAULT 0, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS music_likes (music_id INTEGER NOT NULL, user_id INTEGER NOT NULL, PRIMARY KEY (music_id, user_id));
CREATE TABLE IF NOT EXISTS playlists (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, name TEXT NOT NULL, cover TEXT DEFAULT '', created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS playlist_songs (playlist_id INTEGER NOT NULL, music_id INTEGER NOT NULL, PRIMARY KEY (playlist_id, music_id));
CREATE TABLE IF NOT EXISTS games (id INTEGER PRIMARY KEY AUTOINCREMENT, game_key TEXT UNIQUE, name TEXT NOT NULL, description TEXT DEFAULT '', image TEXT DEFAULT '', created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS scores (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, game_key TEXT NOT NULL, score INTEGER NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS reports (id INTEGER PRIMARY KEY AUTOINCREMENT, reporter_id INTEGER NOT NULL, target_type TEXT NOT NULL, target_id INTEGER, reason TEXT NOT NULL, status TEXT DEFAULT 'open', created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS announcements (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, text TEXT NOT NULL, photo TEXT DEFAULT '', pinned INTEGER DEFAULT 0, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS features (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT DEFAULT '', icon TEXT DEFAULT 'star', enabled INTEGER DEFAULT 1, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS notifications (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, type TEXT NOT NULL, text TEXT NOT NULL, actor_id INTEGER, post_id INTEGER, read INTEGER DEFAULT 0, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS blocks (blocker_id INTEGER NOT NULL, blocked_id INTEGER NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (blocker_id, blocked_id));
CREATE TABLE IF NOT EXISTS ai_chats (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, title TEXT DEFAULT 'New chat', created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS ai_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, chat_id INTEGER NOT NULL, role TEXT NOT NULL, content TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
`;

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex')
  const hash = crypto.scryptSync(password, salt, 64).toString('hex')
  return `${salt}:${hash}`
}
export function verifyPassword(password, stored) {
  try {
    const [salt, hash] = stored.split(':')
    const candidate = crypto.scryptSync(password, salt, 64)
    const expected = Buffer.from(hash, 'hex')
    return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected)
  } catch {
    return false
  }
}
export const token = (n = 32) => crypto.randomBytes(n).toString('hex')
export const now = () => Date.now()

export async function initDb() {
  const exists = fs.existsSync(DB_FILE)
  db = new SQL.Database(exists ? fs.readFileSync(DB_FILE) : undefined)
  db.exec(SCHEMA)
  if (!exists) seed()
  persist()
  return db
}

export function seed() {
  const t = now()
  const ownerPassword = process.env.OWNER_PASSWORD || 'StugOwner#2026'
  const ownerId = insert(
    `INSERT INTO users (full_name, username, email, password_hash, bio, location, avatar, verified, role, interests, coins, created_at, last_seen)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      'Anotidaishe Munamba', 'anotidaishe', process.env.OWNER_EMAIL || 'owner@stug.app',
      hashPassword(ownerPassword), 'Founder & Owner of STUG. Connect. Create. Play.', 'Harare, Zimbabwe',
      '/icon.svg', 1, 'owner', JSON.stringify(['Music', 'Gaming', 'Tech', 'Design']), 100000, t, t
    ]
  )
  const channelId = insert(
    `INSERT INTO channels (name, description, photo, privacy, owner_id, official, created_at) VALUES (?,?,?,?,?,?,?)`,
    ['STUG Official', 'Official STUG announcements, updates and drops from the Founder.', '/icon.svg', 'public', ownerId, 1, t]
  )
  insert(`INSERT INTO channel_followers (channel_id, user_id, created_at) VALUES (?,?,?)`, [channelId, ownerId, t])
  run(
    `INSERT INTO chats (type, ref_id, created_at, updated_at) VALUES ('channel', ?, ?, ?)`,
    [channelId, t, t]
  )
  insert(
    `INSERT INTO announcements (user_id, text, pinned, created_at) VALUES (?,?,?,?)`,
    [ownerId, 'Welcome to STUG — Connect. Create. Play. Built by Anotidaishe Munamba. Be bold, be kind, and create something great.', 1, t]
  )
  insert(
    `INSERT INTO posts (user_id, text, kind, channel_id, hashtags, created_at) VALUES (?,?,?,?,?,?)`,
    [ownerId, 'STUG v1.0 is live. Feed, Chat, Music, Games and STUG AI — all in one app. Let us build the future together. 🚀', 'channel', channelId, JSON.stringify(['STUG', 'Launch']), t]
  )
  const games = [
    ['snake', 'Snake', 'Classic snake. Eat, grow, survive and set a high score.', 'snake'],
    ['memory', 'Memory Match', 'Flip the cards and match every pair before the timer runs out.', 'memory'],
    ['tap_race', 'Tap Race', 'Tap as fast as you can before the clock stops.', 'tap'],
    ['quiz', 'STUG Quiz', 'Test your knowledge and earn coins with every correct answer.', 'quiz']
  ]
  for (const [key, name, desc, img] of games) {
    insert(`INSERT INTO games (game_key, name, description, image, created_at) VALUES (?,?,?,?,?)`, [key, name, desc, `game:${img}`, t])
  }
  const features = [
    ['Feed', 'Main social feed with posts, likes, comments and shares', 'feed', 1],
    ['Chat', 'Real-time direct messages and typing indicators', 'chat', 1],
    ['Groups', 'Create and join public or private groups', 'groups', 1],
    ['Channels', 'Follow channels and get updates from creators', 'channels', 1],
    ['Music', 'Stream and upload songs, build playlists', 'music', 1],
    ['Games', 'Snake, Memory Match, Tap Race and Quiz', 'game', 1],
    ['STUG AI', 'Your built-in AI companion', 'ai', 1]
  ]
  for (const [name, desc, icon, enabled] of features) {
    insert(`INSERT INTO features (name, description, icon, enabled, created_at) VALUES (?,?,?,?,?)`, [name, desc, icon, enabled, t])
  }
  const tracks = [
    ['Harare Nights', 'STUG Studio', 'synth:0', '/icon.svg'],
    ['Neon Skyline', 'Munamba Beats', 'synth:1', '/icon.svg'],
    ['Electric Sunrise', 'STUG Studio', 'synth:2', '/icon.svg'],
    ['Purple Haze Drive', 'Munamba Beats', 'synth:3', '/icon.svg']
  ]
  for (const [title, artist, audioUrl, cover] of tracks) {
    insert(`INSERT INTO music (title, artist_name, artist_id, cover, audio_url, user_id, likes_count, plays, created_at) VALUES (?,?,?,?,?,?,?,?,?)`,
      [title, artist, ownerId, cover, audioUrl, ownerId, 0, 0, t])
  }
}
