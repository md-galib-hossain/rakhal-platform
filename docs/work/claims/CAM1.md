---
id: CAM1
title: "Mobile: farm profile camera button uses the owner's camera icon"
status: active
agent: nexus
harness: claude-code
branch: fix/mobile-camera-icon
started: 2027-01-01
updated: 2027-01-01
paths:
  - apps/mobile/src/assets/icons/**
  - apps/mobile/src/farm-profile/CameraButton.tsx
  - apps/mobile/src/components/internal/Glyph.tsx
  - apps/mobile/src/components/internal/Glyph.test.tsx
shared: []
depends_on: []
blocked_by: []
resolved: []
---

# CAM1: camera icon on the farm profile pictures

Owner: the drawn camera glyph has thick borders and does not look like a camera. Replace it with the owner's
`camera.png` (black line art), tinted white.
