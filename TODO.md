# TODO

- [ ] Require passwords to be at least 20 characters long (no other requirements — no special characters, numbers, etc.)
- [ ] Make badges more fun — add icons and colors for each badge/tier
- [x] Add optional subtitle field to books
- [x] Support multiple authors per book (change author from a single string to a related data structure)
- [x] Allow logging reading sessions for past dates (not just today)
- [x] Add book covers via Open Library API (fetched automatically from ISBN)
- [x] Store cover images in the database (upload, link, or ISBN lookup)
- [x] Book series: progress, next up, read-elsewhere marks (`/books?view=series`, `/series/[id]`)
- [ ] Drop legacy `Book.author` and `Book.coverImage` columns after checking the migration in production
