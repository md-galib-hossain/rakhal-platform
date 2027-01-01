---
id: RPT-LOGO
title: Report PDF draws the real Rakhal logo, not the drawn "R" badge
status: active
agent: claude
harness: claude-code
branch: fix/report-brand-logo
paths:
  - apps/api/src/modules/reports/infrastructure/renderer/**
started: 2027-01-01
updated: 2027-01-01
---

Owner request 2027-01-01: reports must use the same logo file as web and mobile
(`apps/web/public/logo-mark.svg`).
