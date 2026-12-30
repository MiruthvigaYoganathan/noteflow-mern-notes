const express = require('express');
const store = require('../store');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

// Every notes route is private to the authenticated user
router.use(requireAuth);

router.get('/stats', async (req, res, next) => {
  try {
    res.json(await store.getStats(req.user.id));
  } catch (err) {
    next(err);
  }
});

router.get('/', async (req, res, next) => {
  try {
    const notes = await store.listNotes(req.user.id, {
      search: req.query.search || '',
      category: req.query.category || 'all',
      tag: req.query.tag || '',
      pinned: req.query.pinned === 'true',
      trashed: req.query.trashed === 'true',
      startDate: req.query.startDate || '',
      endDate: req.query.endDate || '',
      sort: req.query.sort || 'updated',
    });
    const stats = await store.getStats(req.user.id);
    res.json({ notes, stats });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const note = await store.getNoteById(req.user.id, req.params.id);
    if (!note) return res.status(404).json({ message: 'Note not found.' });
    return res.json(note);
  } catch (err) {
    return next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const { title } = req.body || {};
    if (!title || !String(title).trim()) {
      return res.status(400).json({ message: 'Note title is required.' });
    }
    const note = await store.createNote(req.user.id, req.body);
    return res.status(201).json(note);
  } catch (err) {
    return next(err);
  }
});

router.put('/:id', async (req, res, next) => {
  try {
    if (req.body && req.body.title !== undefined && !String(req.body.title).trim()) {
      return res.status(400).json({ message: 'Note title cannot be empty.' });
    }
    const updated = await store.updateNote(req.user.id, req.params.id, req.body || {});
    if (!updated) return res.status(404).json({ message: 'Note not found.' });
    return res.json(updated);
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/restore', async (req, res, next) => {
  try {
    const restored = await store.updateNote(req.user.id, req.params.id, { isTrashed: false });
    if (!restored) return res.status(404).json({ message: 'Note not found.' });
    return res.json(restored);
  } catch (err) {
    return next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const permanent = req.query.permanent === 'true';
    const deleted = await store.deleteNote(req.user.id, req.params.id, permanent);
    if (!deleted) return res.status(404).json({ message: 'Note not found.' });
    return res.json({
      message: permanent ? 'Note permanently deleted.' : 'Note moved to Trash.',
      id: req.params.id,
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
