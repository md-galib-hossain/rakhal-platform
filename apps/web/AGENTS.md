<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

## Reading Next 16 docs without burning tokens
The `node_modules/next/dist/docs/` tree is 421 files / ~2.5MB — never browse it. Use it surgically:
- Only consult it when a task touches Next-specific APIs: config, file conventions, caching
  (`use cache`), metadata, image/font, routing, or when you suspect an API changed in v16.
  Styling/component/UI work in this repo does not need it.
- Locate with Glob, extract with Grep (pattern + context lines), full-Read only the one relevant
  file, and only the section you need. Maximum 2 docs per task.
- If a doc contradicts what the repo already does, the repo wins — report the conflict in the PR
  instead of "modernizing" working code.
