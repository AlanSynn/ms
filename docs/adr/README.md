# Architecture Decision Records

Store durable architecture decisions here. Current decision: web runtime uses bundled npm dependencies with no CDN import maps, and shipped browser/Tauri builds exclude image-recognition models and runtimes.

- [Class space](2026-12-18-class-space.md): the owner reopened server scope for group cards, teacher Google sign-in, and class saves on one Worker with D1 and R2; local-first saving stays first and versions are never merged.
- [Retained artwork and painted build PDFs](2026-09-07-retained-artwork-printing.md): separate ink and physical geometry, shared composition, print resolution, source ownership, and lazy image-capable PDF resources.
