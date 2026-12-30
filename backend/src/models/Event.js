const mongoose = require('mongoose');

const eventSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 140 },
    category: { type: String, trim: true, lowercase: true, default: 'personal', maxlength: 40, index: true },
    date: { type: String, required: true, index: true }, // YYYY-MM-DD
    time: { type: String, default: '' }, // HH:MM optional
    isPinned: { type: Boolean, default: false, index: true },
    reminderEnabled: { type: Boolean, default: false, index: true },
    reminderOffsetMinutes: { type: Number, default: 30 }, // 0=custom, 10, 30, 60, 1440
    reminderDate: { type: String, default: '' }, // custom YYYY-MM-DD optional
    reminderTime: { type: String, default: '' }, // custom HH:MM optional
    reminderSound: { type: Boolean, default: true },
    reminderEmailSentAt: { type: String, default: null },
    notes: { type: String, default: '', maxlength: 500 },
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      versionKey: false,
      transform(_doc, ret) {
        ret.id = ret._id.toString();
        delete ret._id;
        return ret;
      },
    },
  }
);

module.exports = mongoose.models.Event || mongoose.model('Event', eventSchema);
