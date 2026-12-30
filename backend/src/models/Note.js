const mongoose = require('mongoose');

/**
 * Mongoose Note Schema with automatic timestamps & category indexing.
 * Used when MONGODB_URI is configured for MongoDB Atlas persistence.
 */
const noteSchema = new mongoose.Schema(
  {
    userId: {
      type: String,
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: [true, 'Title is required'],
      trim: true,
      maxlength: [140, 'Title cannot exceed 140 characters'],
    },
    content: {
      type: String,
      default: '',
      trim: true,
      maxlength: [8000, 'Content cannot exceed 8000 characters'],
    },
    category: {
      type: String,
      trim: true,
      lowercase: true,
      maxlength: [40, 'Category cannot exceed 40 characters'],
      default: 'personal',
      index: true, // Category index for fast filtering
    },
    tags: {
      type: [String],
      default: [],
      index: true,
    },
    color: {
      type: String,
      enum: ['cyan', 'violet', 'emerald', 'amber', 'rose'],
      default: 'cyan',
    },
    isPinned: {
      type: Boolean,
      default: false,
      index: true,
    },
    isCompleted: {
      type: Boolean,
      default: false,
    },
    isTrashed: {
      type: Boolean,
      default: false,
      index: true,
    },
    noteDate: {
      type: String, // ISO YYYY-MM-DD chosen by the user
      default: () => new Date().toISOString().slice(0, 10),
      index: true,
    },
  },
  {
    timestamps: true, // Adds createdAt & updatedAt automatically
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

// Compound text index for fast live search across title, content, and tags
noteSchema.index({ title: 'text', content: 'text', tags: 'text' });

module.exports = mongoose.models.Note || mongoose.model('Note', noteSchema);
