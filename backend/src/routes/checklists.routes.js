const express = require('express');
const crypto = require('crypto');
const store = require('../store');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const lists = await store.listChecklists(req.user.id);
    res.json({ checklists: lists });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const { title, category, isPinned, items } = req.body || {};
    if (!title || !String(title).trim()) {
      return res.status(400).json({ message: 'Checklist title is required.' });
    }
    const safeItems = (Array.isArray(items) ? items : [])
      .filter((it) => it && String(it.text || '').trim())
      .map((it) => ({
        id: it.id || crypto.randomBytes(6).toString('hex'),
        text: String(it.text).trim().slice(0, 200),
        done: Boolean(it.done),
      }));
    const created = await store.createChecklist(req.user.id, {
      title: String(title).trim(),
      category: category || 'working',
      isPinned: Boolean(isPinned),
      items: safeItems,
    });
    return res.status(201).json(created);
  } catch (err) {
    return next(err);
  }
});

router.put('/:id', async (req, res, next) => {
  try {
    const patch = {};
    if (req.body.title !== undefined) patch.title = String(req.body.title).trim();
    if (req.body.category !== undefined) patch.category = String(req.body.category).trim().toLowerCase() || 'working';
    if (req.body.isPinned !== undefined) patch.isPinned = Boolean(req.body.isPinned);
    if (Array.isArray(req.body.items)) {
      patch.items = req.body.items
        .filter((it) => it && String(it.text || '').trim())
        .map((it) => ({
          id: it.id || crypto.randomBytes(6).toString('hex'),
          text: String(it.text).trim().slice(0, 200),
          done: Boolean(it.done),
        }));
    }
    const updated = await store.updateChecklist(req.user.id, req.params.id, patch);
    if (!updated) return res.status(404).json({ message: 'Checklist not found.' });
    return res.json(updated);
  } catch (err) {
    return next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const ok = await store.deleteChecklist(req.user.id, req.params.id);
    if (!ok) return res.status(404).json({ message: 'Checklist not found.' });
    return res.json({ message: 'Checklist deleted.', id: req.params.id });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
