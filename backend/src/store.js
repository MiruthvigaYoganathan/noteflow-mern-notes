const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const mongoose = require('mongoose');
const User = require('./models/User');
const Note = require('./models/Note');
const Checklist = require('./models/Checklist');
const Event = require('./models/Event');

const IS_VERCEL = Boolean(process.env.VERCEL);
const DATA_DIR = IS_VERCEL
  ? path.join('/tmp', 'noteflow-data')
  : path.join(__dirname, '..', 'data');
const NOTES_FILE = path.join(DATA_DIR, 'notes.json');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const CHECKLISTS_FILE = path.join(DATA_DIR, 'checklists.json');
const EVENTS_FILE = path.join(DATA_DIR, 'events.json');

let mode = 'local'; // 'mongodb' | 'local'
let localNotes = null;
let localUsers = null;
let localChecklists = null;
let localEvents = null;

// ONLY 1 clean starter note when a new user registers
const STARTER_NOTE = {
  title: 'Welcome to Noteflow',
  content:
    'This is your single starter note — click it to read the full view, edit with <b>bold</b>, <i>italic</i>, or <mark>highlight</mark>, or delete it anytime. Use the left sidebar to switch between Notes, Checklists, Calendar, Favorites, and Trash.',
  category: 'personal',
  tags: ['welcome'],
  color: 'emerald',
  isPinned: false,
  isCompleted: false,
  isTrashed: false,
};

function writeJson(file, data) {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmp, file);
  } catch (err) {
    console.warn('[Store] Write warning:', err.message);
  }
}

function readJson(file, fallback) {
  try {
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (err) {
    console.warn('[Store] Read warning:', err.message);
  }
  return fallback;
}

function getLocalUsers() {
  if (!localUsers) localUsers = readJson(USERS_FILE, []);
  return localUsers;
}
function getLocalNotes() {
  if (!localNotes) localNotes = readJson(NOTES_FILE, []);
  return localNotes;
}
function getLocalChecklists() {
  if (!localChecklists) localChecklists = readJson(CHECKLISTS_FILE, []);
  return localChecklists;
}
function getLocalEvents() {
  if (!localEvents) localEvents = readJson(EVENTS_FILE, []);
  return localEvents;
}

function newId() {
  return crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(12).toString('hex');
}

function normalizeCategory(cat) {
  const cleaned = String(cat || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .slice(0, 40);
  return cleaned || 'personal';
}

function normalizeDate(val) {
  const s = String(val || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  return new Date().toISOString().slice(0, 10);
}

function normalizeTags(tags) {
  if (!Array.isArray(tags)) {
    tags = String(tags || '').split(',').map((t) => t.trim());
  }
  return Array.from(
    new Set(
      tags.map((t) => String(t).trim().toLowerCase().replace(/^#/, '')).filter(Boolean).slice(0, 8)
    )
  );
}

async function connectDatabase() {
  const uri = process.env.MONGODB_URI && process.env.MONGODB_URI.trim();
  if (uri) {
    try {
      await mongoose.connect(uri, { maxPoolSize: 10, serverSelectionTimeoutMS: 5000 });
      mode = 'mongodb';
      console.log('[DB] Connected to MongoDB Atlas.');
      return mode;
    } catch (err) {
      console.warn('[DB] MongoDB unavailable, using local store:', err.message);
    }
  }
  mode = 'local';
  getLocalUsers();
  getLocalNotes();
  getLocalChecklists();
  getLocalEvents();
  console.log('[DB] Using persistent local JSON store (set MONGODB_URI for MongoDB Atlas).');
  return mode;
}

function getDbMode() {
  return mode;
}

// --- Users ---
async function findUserByEmail(email) {
  const norm = String(email || '').trim().toLowerCase();
  if (mode === 'mongodb') {
    const doc = await User.findOne({ email: norm });
    return doc
      ? {
          id: doc._id.toString(),
          fullName: doc.fullName,
          email: doc.email,
          avatar: doc.avatar || '',
          passwordHash: doc.passwordHash,
          isEmailVerified: doc.isEmailVerified,
          verifyTokenHash: doc.verifyTokenHash,
          verifyTokenExpiresAt: doc.verifyTokenExpiresAt,
          resetTokenHash: doc.resetTokenHash,
          resetTokenExpiresAt: doc.resetTokenExpiresAt,
        }
      : null;
  }
  return getLocalUsers().find((u) => u.email === norm) || null;
}

async function findUserByVerifyTokenHash(tokenHash) {
  if (mode === 'mongodb') {
    const doc = await User.findOne({ verifyTokenHash: tokenHash });
    return doc
      ? {
          id: doc._id.toString(),
          fullName: doc.fullName,
          email: doc.email,
          avatar: doc.avatar || '',
          verifyTokenExpiresAt: doc.verifyTokenExpiresAt,
        }
      : null;
  }
  return getLocalUsers().find((u) => u.verifyTokenHash === tokenHash) || null;
}

async function findUserByResetTokenHash(tokenHash) {
  if (mode === 'mongodb') {
    const doc = await User.findOne({ resetTokenHash: tokenHash });
    return doc
      ? {
          id: doc._id.toString(),
          fullName: doc.fullName,
          email: doc.email,
          resetTokenExpiresAt: doc.resetTokenExpiresAt,
        }
      : null;
  }
  return getLocalUsers().find((u) => u.resetTokenHash === tokenHash) || null;
}

async function updateUserFields(id, patch) {
  if (mode === 'mongodb') {
    if (!mongoose.isValidObjectId(id)) return null;
    const doc = await User.findByIdAndUpdate(id, patch, { new: true });
    return doc ? doc.toJSON() : null;
  }
  const users = getLocalUsers();
  const u = users.find((x) => x.id === id);
  if (!u) return null;
  Object.assign(u, patch);
  writeJson(USERS_FILE, localUsers);
  return {
    id: u.id,
    fullName: u.fullName,
    avatar: u.avatar || '',
    isEmailVerified: u.isEmailVerified,
    createdAt: u.createdAt,
  };
}

async function findUserById(id) {
  if (mode === 'mongodb') {
    if (!mongoose.isValidObjectId(id)) return null;
    const doc = await User.findById(id);
    return doc ? doc.toJSON() : null;
  }
  const u = getLocalUsers().find((x) => x.id === id);
  if (!u) return null;
  return { id: u.id, fullName: u.fullName, avatar: u.avatar || '', createdAt: u.createdAt };
}

async function createUser({ fullName, email, passwordHash, verifyTokenHash = null, verifyTokenExpiresAt = null }) {
  const norm = String(email).trim().toLowerCase();
  const cleanName = String(fullName).trim();

  let user;
  if (mode === 'mongodb') {
    const doc = await User.create({
      fullName: cleanName,
      email: norm,
      passwordHash,
      isEmailVerified: false,
      verifyTokenHash,
      verifyTokenExpiresAt,
    });
    user = doc.toJSON();
  } else {
    user = {
      id: newId(),
      fullName: cleanName,
      email: norm,
      passwordHash,
      avatar: '',
      isEmailVerified: false,
      verifyTokenHash,
      verifyTokenExpiresAt,
      resetTokenHash: null,
      resetTokenExpiresAt: null,
      createdAt: new Date().toISOString(),
    };
    getLocalUsers().push(user);
    writeJson(USERS_FILE, localUsers);
    user = { id: user.id, fullName: user.fullName, avatar: '', isEmailVerified: false, createdAt: user.createdAt };
  }

  // No random starter notes are auto-created for new accounts.
  return user;
}

async function updateUserAvatar(id, avatar) {
  const cleanAvatar = typeof avatar === 'string' ? avatar.trim() : '';
  if (mode === 'mongodb') {
    if (!mongoose.isValidObjectId(id)) return null;
    const doc = await User.findByIdAndUpdate(id, { avatar: cleanAvatar }, { new: true });
    return doc ? doc.toJSON() : null;
  }
  const users = getLocalUsers();
  const u = users.find((x) => x.id === id);
  if (!u) return null;
  u.avatar = cleanAvatar;
  writeJson(USERS_FILE, localUsers);
  return { id: u.id, fullName: u.fullName, avatar: u.avatar, createdAt: u.createdAt };
}

// --- Notes ---
async function listNotes(
  userId,
  {
    search = '',
    category = 'all',
    tag = '',
    pinned = false,
    trashed = false,
    startDate = '',
    endDate = '',
    sort = 'updated',
  } = {}
) {
  const q = String(search || '').trim().toLowerCase();
  const cat = String(category || 'all').trim().toLowerCase();
  const tagFilter = String(tag || '').trim().toLowerCase();
  const from = String(startDate || '').trim();
  const to = String(endDate || '').trim();

  if (mode === 'mongodb') {
    const filter = { userId, isTrashed: Boolean(trashed) };
    if (cat && cat !== 'all') filter.category = cat;
    if (tagFilter) filter.tags = tagFilter;
    if (pinned) filter.isPinned = true;
    if (from || to) {
      filter.noteDate = {};
      if (from) filter.noteDate.$gte = from;
      if (to) filter.noteDate.$lte = to;
    }
    if (q) {
      filter.$or = [
        { title: { $regex: q, $options: 'i' } },
        { content: { $regex: q, $options: 'i' } },
        { tags: { $elemMatch: { $regex: q, $options: 'i' } } },
      ];
    }
    const sortMap = {
      updated: { isPinned: -1, updatedAt: -1 },
      created: { isPinned: -1, createdAt: -1 },
      title: { isPinned: -1, title: 1 },
    };
    const docs = await Note.find(filter).sort(sortMap[sort] || sortMap.updated);
    return docs.map((d) => d.toJSON());
  }

  let items = getLocalNotes().filter(
    (n) => n.userId === userId && Boolean(n.isTrashed) === Boolean(trashed)
  );
  if (cat && cat !== 'all') items = items.filter((n) => n.category === cat);
  if (tagFilter) items = items.filter((n) => (n.tags || []).includes(tagFilter));
  if (pinned) items = items.filter((n) => n.isPinned);
  if (from || to) {
    items = items.filter((n) => {
      const d = (n.noteDate || (n.createdAt || '').slice(0, 10)).slice(0, 10);
      if (from && d < from) return false;
      if (to && d > to) return false;
      return true;
    });
  }
  if (q) {
    items = items.filter(
      (n) =>
        n.title.toLowerCase().includes(q) ||
        n.content.toLowerCase().includes(q) ||
        (n.tags || []).some((t) => t.toLowerCase().includes(q))
    );
  }
  items.sort((a, b) => {
    if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
    if (sort === 'title') return a.title.localeCompare(b.title);
    if (sort === 'created') return new Date(b.createdAt) - new Date(a.createdAt);
    return new Date(b.updatedAt) - new Date(a.updatedAt);
  });
  return items;
}

async function getNoteById(userId, id) {
  if (mode === 'mongodb') {
    if (!mongoose.isValidObjectId(id)) return null;
    const doc = await Note.findOne({ _id: id, userId });
    return doc ? doc.toJSON() : null;
  }
  return getLocalNotes().find((n) => n.id === id && n.userId === userId) || null;
}

async function createNote(userId, payload) {
  const validColors = ['cyan', 'violet', 'emerald', 'amber', 'rose'];
  const data = {
    userId,
    title: String(payload.title || '').trim(),
    content: String(payload.content || '').trim(),
    category: normalizeCategory(payload.category),
    tags: normalizeTags(payload.tags),
    color: validColors.includes(payload.color) ? payload.color : 'emerald',
    isPinned: Boolean(payload.isPinned),
    isCompleted: Boolean(payload.isCompleted),
    isTrashed: false,
    noteDate: normalizeDate(payload.noteDate),
  };

  if (mode === 'mongodb') {
    const doc = await Note.create(data);
    return doc.toJSON();
  }
  const now = new Date().toISOString();
  const note = { id: newId(), ...data, createdAt: now, updatedAt: now };
  getLocalNotes().unshift(note);
  writeJson(NOTES_FILE, localNotes);
  return note;
}

async function updateNote(userId, id, payload) {
  const validColors = ['cyan', 'violet', 'emerald', 'amber', 'rose'];
  const patch = {};
  if (payload.title !== undefined) patch.title = String(payload.title).trim();
  if (payload.content !== undefined) patch.content = String(payload.content).trim();
  if (payload.category !== undefined) patch.category = normalizeCategory(payload.category);
  if (payload.color !== undefined && validColors.includes(payload.color)) patch.color = payload.color;
  if (payload.tags !== undefined) patch.tags = normalizeTags(payload.tags);
  if (payload.isPinned !== undefined) patch.isPinned = Boolean(payload.isPinned);
  if (payload.isCompleted !== undefined) patch.isCompleted = Boolean(payload.isCompleted);
  if (payload.isTrashed !== undefined) patch.isTrashed = Boolean(payload.isTrashed);
  if (payload.noteDate !== undefined) patch.noteDate = normalizeDate(payload.noteDate);

  if (mode === 'mongodb') {
    if (!mongoose.isValidObjectId(id)) return null;
    const doc = await Note.findOneAndUpdate({ _id: id, userId }, patch, { new: true, runValidators: true });
    return doc ? doc.toJSON() : null;
  }
  const items = getLocalNotes();
  const idx = items.findIndex((n) => n.id === id && n.userId === userId);
  if (idx === -1) return null;
  items[idx] = { ...items[idx], ...patch, updatedAt: new Date().toISOString() };
  writeJson(NOTES_FILE, localNotes);
  return items[idx];
}

async function deleteNote(userId, id, permanent = false) {
  if (!permanent) {
    const moved = await updateNote(userId, id, { isTrashed: true, isPinned: false });
    return Boolean(moved);
  }
  if (mode === 'mongodb') {
    if (!mongoose.isValidObjectId(id)) return false;
    const doc = await Note.findOneAndDelete({ _id: id, userId });
    return Boolean(doc);
  }
  const items = getLocalNotes();
  const idx = items.findIndex((n) => n.id === id && n.userId === userId);
  if (idx === -1) return false;
  items.splice(idx, 1);
  writeJson(NOTES_FILE, localNotes);
  return true;
}

async function getStats(userId) {
  const active = await listNotes(userId, { trashed: false });
  const trashed = await listNotes(userId, { trashed: true });
  const categories = {};
  const tagSet = new Set();
  let pinned = 0;
  for (const n of active) {
    categories[n.category] = (categories[n.category] || 0) + 1;
    if (n.isPinned) pinned += 1;
    (n.tags || []).forEach((t) => tagSet.add(t));
  }
  return {
    total: active.length,
    trashed: trashed.length,
    pinned,
    categories,
    tags: Array.from(tagSet).sort(),
  };
}

// --- Checklists ---
async function listChecklists(userId) {
  if (mode === 'mongodb') {
    const docs = await Checklist.find({ userId }).sort({ isPinned: -1, updatedAt: -1 });
    return docs.map((d) => d.toJSON());
  }
  return getLocalChecklists()
    .filter((c) => c.userId === userId)
    .sort((a, b) => {
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
      return new Date(b.updatedAt) - new Date(a.updatedAt);
    });
}

async function createChecklist(userId, payload) {
  if (mode === 'mongodb') {
    const doc = await Checklist.create({ userId, ...payload });
    return doc.toJSON();
  }
  const now = new Date().toISOString();
  const list = {
    id: newId(),
    userId,
    title: payload.title,
    category: normalizeCategory(payload.category || 'working'),
    isPinned: Boolean(payload.isPinned),
    items: Array.isArray(payload.items) ? payload.items : [],
    createdAt: now,
    updatedAt: now,
  };
  getLocalChecklists().unshift(list);
  writeJson(CHECKLISTS_FILE, localChecklists);
  return list;
}

async function updateChecklist(userId, id, patch) {
  if (mode === 'mongodb') {
    if (!mongoose.isValidObjectId(id)) return null;
    const doc = await Checklist.findOneAndUpdate({ _id: id, userId }, patch, { new: true });
    return doc ? doc.toJSON() : null;
  }
  const lists = getLocalChecklists();
  const idx = lists.findIndex((c) => c.id === id && c.userId === userId);
  if (idx === -1) return null;
  lists[idx] = { ...lists[idx], ...patch, updatedAt: new Date().toISOString() };
  writeJson(CHECKLISTS_FILE, localChecklists);
  return lists[idx];
}

async function deleteChecklist(userId, id) {
  if (mode === 'mongodb') {
    if (!mongoose.isValidObjectId(id)) return false;
    const doc = await Checklist.findOneAndDelete({ _id: id, userId });
    return Boolean(doc);
  }
  const lists = getLocalChecklists();
  const idx = lists.findIndex((c) => c.id === id && c.userId === userId);
  if (idx === -1) return false;
  lists.splice(idx, 1);
  writeJson(CHECKLISTS_FILE, localChecklists);
  return true;
}

// --- Calendar Events / Birthdays / Reminders ---
async function listEvents(userId, { month = '' } = {}) {
  if (mode === 'mongodb') {
    const filter = { userId };
    if (month && /^\d{4}-\d{2}$/.test(month)) {
      filter.date = { $regex: `^${month}` };
    }
    const docs = await Event.find(filter).sort({ date: 1, time: 1 });
    return docs.map((d) => d.toJSON());
  }
  let items = getLocalEvents().filter((e) => e.userId === userId);
  if (month && /^\d{4}-\d{2}$/.test(month)) {
    items = items.filter((e) => String(e.date || '').startsWith(month));
  }
  items.sort((a, b) => (a.date + ' ' + (a.time || '')).localeCompare(b.date + ' ' + (b.time || '')));
  return items;
}

async function createEvent(userId, payload) {
  if (mode === 'mongodb') {
    const doc = await Event.create({ userId, ...payload });
    return doc.toJSON();
  }
  const now = new Date().toISOString();
  const ev = { id: newId(), userId, ...payload, createdAt: now, updatedAt: now };
  getLocalEvents().push(ev);
  writeJson(EVENTS_FILE, localEvents);
  return ev;
}

async function findUserEmailById(id) {
  if (mode === 'mongodb') {
    if (!mongoose.isValidObjectId(id)) return null;
    const doc = await User.findById(id);
    return doc ? { id: doc._id.toString(), fullName: doc.fullName, email: doc.email } : null;
  }
  const u = getLocalUsers().find((x) => x.id === id);
  return u ? { id: u.id, fullName: u.fullName, email: u.email } : null;
}

async function listAllEventsWithPendingReminders() {
  if (mode === 'mongodb') {
    const docs = await Event.find({ reminderEnabled: true, reminderEmailSentAt: null });
    return docs.map((d) => d.toJSON());
  }
  return getLocalEvents().filter((e) => e.reminderEnabled && !e.reminderEmailSentAt);
}

async function updateEvent(userId, id, payload) {
  const patch = {};
  if (payload.title !== undefined) patch.title = String(payload.title).trim();
  if (payload.category !== undefined) patch.category = normalizeCategory(payload.category);
  if (payload.date !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(String(payload.date))) {
    patch.date = String(payload.date);
  }
  if (payload.time !== undefined) patch.time = String(payload.time || '').trim();
  if (payload.isPinned !== undefined) patch.isPinned = Boolean(payload.isPinned);
  if (payload.reminderEnabled !== undefined) patch.reminderEnabled = Boolean(payload.reminderEnabled);
  if (payload.reminderOffsetMinutes !== undefined) {
    patch.reminderOffsetMinutes = Math.max(0, Number(payload.reminderOffsetMinutes) || 0);
  }
  if (payload.reminderDate !== undefined) patch.reminderDate = String(payload.reminderDate || '').trim();
  if (payload.reminderTime !== undefined) patch.reminderTime = String(payload.reminderTime || '').trim();
  if (payload.reminderSound !== undefined) patch.reminderSound = Boolean(payload.reminderSound);
  if (payload.reminderEmailSentAt !== undefined) patch.reminderEmailSentAt = payload.reminderEmailSentAt;
  if (payload.notes !== undefined) patch.notes = String(payload.notes || '').trim();

  if (mode === 'mongodb') {
    if (!mongoose.isValidObjectId(id)) return null;
    const doc = await Event.findOneAndUpdate({ _id: id, userId }, patch, { new: true });
    return doc ? doc.toJSON() : null;
  }
  const items = getLocalEvents();
  const idx = items.findIndex((e) => e.id === id && e.userId === userId);
  if (idx === -1) return null;
  items[idx] = { ...items[idx], ...patch, updatedAt: new Date().toISOString() };
  writeJson(EVENTS_FILE, localEvents);
  return items[idx];
}

async function deleteEvent(userId, id) {
  if (mode === 'mongodb') {
    if (!mongoose.isValidObjectId(id)) return false;
    const doc = await Event.findOneAndDelete({ _id: id, userId });
    return Boolean(doc);
  }
  const items = getLocalEvents();
  const idx = items.findIndex((e) => e.id === id && e.userId === userId);
  if (idx === -1) return false;
  items.splice(idx, 1);
  writeJson(EVENTS_FILE, localEvents);
  return true;
}

async function deleteUserAndAllData(userId) {
  if (mode === 'mongodb') {
    if (!mongoose.isValidObjectId(userId)) return false;
    await Note.deleteMany({ userId });
    await Checklist.deleteMany({ userId });
    await Event.deleteMany({ userId });
    const deleted = await User.findByIdAndDelete(userId);
    return Boolean(deleted);
  }

  const users = getLocalUsers();
  const uIdx = users.findIndex((u) => u.id === userId);
  if (uIdx === -1) return false;
  users.splice(uIdx, 1);
  writeJson(USERS_FILE, localUsers);

  localNotes = getLocalNotes().filter((n) => n.userId !== userId);
  writeJson(NOTES_FILE, localNotes);

  localChecklists = getLocalChecklists().filter((c) => c.userId !== userId);
  writeJson(CHECKLISTS_FILE, localChecklists);

  localEvents = getLocalEvents().filter((e) => e.userId !== userId);
  writeJson(EVENTS_FILE, localEvents);

  return true;
}

module.exports = {
  connectDatabase,
  getDbMode,
  findUserByEmail,
  findUserById,
  findUserEmailById,
  findUserByVerifyTokenHash,
  findUserByResetTokenHash,
  updateUserFields,
  createUser,
  deleteUserAndAllData,
  updateUserAvatar,
  listNotes,
  getNoteById,
  createNote,
  updateNote,
  deleteNote,
  getStats,
  listChecklists,
  createChecklist,
  updateChecklist,
  deleteChecklist,
  listEvents,
  listAllEventsWithPendingReminders,
  createEvent,
  updateEvent,
  deleteEvent,
};
