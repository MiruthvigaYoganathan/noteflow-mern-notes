const express = require('express');
const store = require('../store');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const events = await store.listEvents(req.user.id, {
      month: req.query.month || '',
    });
    res.json({ events });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const {
      title,
      category,
      date,
      time,
      isPinned,
      reminderEnabled,
      reminderOffsetMinutes,
      reminderDate,
      reminderTime,
      reminderSound,
      notes,
    } = req.body || {};
    if (!title || !String(title).trim()) {
      return res.status(400).json({ message: 'Event title is required.' });
    }
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(String(date))) {
      return res.status(400).json({ message: 'Valid date (YYYY-MM-DD) is required.' });
    }
    const created = await store.createEvent(req.user.id, {
      title: String(title).trim(),
      category: String(category || 'personal').trim().toLowerCase() || 'personal',
      date: String(date),
      time: String(time || '').trim(),
      isPinned: Boolean(isPinned),
      reminderEnabled: Boolean(reminderEnabled),
      reminderOffsetMinutes: Number.isFinite(Number(reminderOffsetMinutes))
        ? Math.max(0, Number(reminderOffsetMinutes))
        : 30,
      reminderDate: String(reminderDate || '').trim(),
      reminderTime: String(reminderTime || '').trim(),
      reminderSound: reminderSound !== false,
      notes: String(notes || '').trim(),
    });
    return res.status(201).json(created);
  } catch (err) {
    return next(err);
  }
});

router.put('/:id', async (req, res, next) => {
  try {
    const updated = await store.updateEvent(req.user.id, req.params.id, req.body || {});
    if (!updated) return res.status(404).json({ message: 'Event not found.' });
    return res.json(updated);
  } catch (err) {
    return next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const ok = await store.deleteEvent(req.user.id, req.params.id);
    if (!ok) return res.status(404).json({ message: 'Event not found.' });
    return res.json({ message: 'Event deleted.', id: req.params.id });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
