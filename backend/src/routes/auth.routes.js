const express = require('express');
const bcrypt = require('bcryptjs');
const store = require('../store');
const { signToken, requireAuth } = require('../middleware/auth');

const router = express.Router();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// POST /api/auth/register — creates account and signs in immediately
router.post('/register', async (req, res, next) => {
  try {
    const { fullName, email, password } = req.body || {};
    if (!fullName || String(fullName).trim().length < 2) {
      return res.status(400).json({ message: 'Full name must be at least 2 characters.' });
    }
    const normEmail = String(email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(normEmail)) {
      return res.status(400).json({ message: 'Please enter a valid email address.' });
    }
    if (!password || String(password).length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters.' });
    }
    if (await store.findUserByEmail(normEmail)) {
      return res.status(409).json({ message: 'An account with this email already exists.' });
    }

    const passwordHash = await bcrypt.hash(String(password), 10);
    const user = await store.createUser({
      fullName: String(fullName).trim(),
      email: normEmail,
      passwordHash,
    });
    const token = signToken({ id: user.id, fullName: user.fullName, email: normEmail });

    return res.status(201).json({
      message: 'Account created! Welcome to NoteFlow!',
      user,
      token,
    });
  } catch (err) {
    return next(err);
  }
});

// POST /api/auth/login
router.post('/login', async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    const normEmail = String(email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(normEmail) || !password) {
      return res.status(400).json({ message: 'Valid email and password are required.' });
    }

    const found = await store.findUserByEmail(normEmail);
    if (!found) {
      return res.status(401).json({ message: 'Invalid email or password.' });
    }
    const ok = await bcrypt.compare(String(password), found.passwordHash);
    if (!ok) {
      return res.status(401).json({ message: 'Invalid email or password.' });
    }

    const user = { id: found.id, fullName: found.fullName, avatar: found.avatar || '' };
    const token = signToken({ id: found.id, fullName: found.fullName, email: found.email });
    return res.json({ message: 'Welcome back!', user, token });
  } catch (err) {
    return next(err);
  }
});

// POST /api/auth/forgot-password — direct password reset (no email verification step)
router.post('/forgot-password', async (req, res, next) => {
  try {
    const { email, newPassword } = req.body || {};
    const normEmail = String(email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(normEmail)) {
      return res.status(400).json({ message: 'Please enter a valid email address.' });
    }
    if (!newPassword || String(newPassword).length < 6) {
      return res.status(400).json({ message: 'New password must be at least 6 characters.' });
    }

    const found = await store.findUserByEmail(normEmail);
    if (!found) {
      return res.status(404).json({ message: 'No account found with that email address.' });
    }

    const passwordHash = await bcrypt.hash(String(newPassword), 10);
    await store.updateUserFields(found.id, {
      passwordHash,
      resetTokenHash: null,
      resetTokenExpiresAt: null,
    });

    return res.json({
      message: 'Password reset successfully! You can now sign in with your new password.',
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const user = await store.findUserById(req.user.id);
    if (!user) return res.status(401).json({ message: 'Account not found.' });
    return res.json({ user });
  } catch (err) {
    return next(err);
  }
});

router.put('/profile', requireAuth, async (req, res, next) => {
  try {
    const { avatar } = req.body || {};
    if (avatar && (typeof avatar !== 'string' || !avatar.startsWith('data:image/'))) {
      return res.status(400).json({ message: 'Please upload a valid image file.' });
    }
    const updated = await store.updateUserAvatar(req.user.id, avatar || '');
    if (!updated) return res.status(404).json({ message: 'Account not found.' });
    return res.json({
      message: avatar ? 'Profile picture updated!' : 'Profile picture removed.',
      user: updated,
    });
  } catch (err) {
    return next(err);
  }
});

// DELETE /api/auth/account — permanently deletes user + all notes, checklists & events
router.delete('/account', requireAuth, async (req, res, next) => {
  try {
    const { confirm } = req.body || {};
    if (String(confirm || '').trim() !== 'DELETE') {
      return res.status(400).json({
        message: 'Confirmation required. Please type DELETE to permanently remove your account.',
      });
    }
    const deleted = await store.deleteUserAndAllData(req.user.id);
    if (!deleted) {
      return res.status(404).json({ message: 'Account not found.' });
    }
    return res.json({
      message: 'Your account and all associated data have been permanently deleted.',
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
