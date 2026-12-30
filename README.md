# NOTEFLOW — Full-Stack MERN Notes & Task App

> **Trainlyze Web Development Task 3 · Project 01**  
> A modern dark-theme full-stack notes & task workspace with complete **RESTful CRUD (`GET`, `POST`, `PUT`, `DELETE`)**, **Mongoose schema with timestamps & category indexing**, **live search**, **tags**, **pinning**, **task completion**, and a sleek **modal editor**.

## ✨ Features

- **Complete CRUD API** (`src/routes/notes.routes.js`):
  - `GET /api/notes` — list with `search`, `category`, `tag`, `pinned`, and `sort`
  - `GET /api/notes/:id` — fetch single note
  - `POST /api/notes` — create note (`201`)
  - `PUT /api/notes/:id` — update note, pin, or completion status
  - `DELETE /api/notes/:id` — delete note permanently
  - `GET /api/notes/stats` — workspace counts & tag directory
- **MongoDB Atlas Ready** (`src/models/Note.js`, `src/store.js`):
  - Real Mongoose schema with `timestamps: true`, `category` index, `isPinned` index, and compound text search index.
  - Managed connection pooling (`maxPoolSize: 10`) when `MONGODB_URI` is set in `.env`.
  - Automatic persistent local JSON fallback (`data/notes.json`) so it runs immediately with zero setup!
- **Modern Dark Glass UI** (`public/`):
  - Category filters (`All`, `Work`, `Tasks`, `Ideas`, `Code`, `Personal`), Pinned-only toggle, clickable tag cloud
  - Instant debounced live search (`Ctrl+K`), Grid / List toggle, and sorting
  - Color-coded note cards with Pin, Complete, and Delete actions
  - Smooth Modal Editor with live tag preview, accent color swatches, and loading skeletons
  - Toast notifications & responsive mobile layout

## 🚀 Quick Start

```bash
npm install
cp .env.example .env   # optional — add MONGODB_URI for MongoDB Atlas
npm start
```

Open **http://localhost:5000** in your browser.
