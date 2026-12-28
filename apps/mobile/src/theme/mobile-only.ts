/**
 * Mobile-only colour tokens: they do NOT exist in the web file (rakhal-consumer-frontend/app/globals.css) and are
 * therefore not part of `colorsLight`/`colorsDark` in tokens.ts (those are the web-shared, drift-checked set).
 * Owner decision 2026-11-11 (contrast gaps A and B): the web `border`/`input`/`ring`/`primary`/`warning` tokens stay
 * as they are (hairline dividers and brand fills); mobile gets stronger tokens for the roles that need >= 3:1
 * (WCAG 1.4.11 non-text contrast) on BOTH `background` and `card`.
 *
 * Drift rules (scripts/check-token-drift.ts, scripts/lib/drift.ts checkMobileOnly):
 *  - a name listed here must NOT also be in colorsLight/colorsDark (that would hide drift);
 *  - if the web file later declares the same CSS variable (--input-border, --focus-ring, --primary-edge,
 *    --warning-edge) with a DIFFERENT value, or as a non-hex value, the check fails; the owner then decides which wins;
 *  - an undeclared extra token anywhere else fails as plain drift ("missing in web").
 *
 * Allowed to contain hex literals (with tokens.ts and divergences.ts), enforced by test/boundary.test.ts.
 * Values are the lightest (light theme) / darkest (dark theme) colours of the same hue family as the token they
 * support that clear 3:1 on both surfaces with a small margin (>= 3.05); ratios are asserted in test/contrast.test.ts.
 *
 * Usage:
 *  - inputBorder: outline of text inputs, selects, segmented controls (the cue that a field exists). Not for dividers
 *    (use `border`).
 *  - focusRing: opaque 2dp focus/selection outline. Replaces the web `ring` (40% alpha green) on mobile.
 *  - primaryEdge / warningEdge: STANDALONE borders and icons in the brand/warning hue. The brand fills `primary` and
 *    `warning` are unchanged and remain the choice for filled buttons/badges (their labels are checked as text).
 */
export const mobileOnlyColorsLight = {
  inputBorder: '#828c9c', // same hue family as border #e7e9ec
  focusRing: '#009f65', // same hue family as primary/ring
  primaryEdge: '#009f65',
  warningEdge: '#c17c08', // same hue family as warning
} as const;

export type MobileOnlyColorName = keyof typeof mobileOnlyColorsLight;

/** Dark values; primaryEdge/warningEdge need no change (the dark brand/warning colours already clear 3:1). */
export const mobileOnlyColorsDark: Record<MobileOnlyColorName, string> = {
  inputBorder: '#586b7b',
  focusRing: '#12774e',
  primaryEdge: '#1ec883',
  warningEdge: '#fbbf24',
};

export const mobileOnlyColors = { light: mobileOnlyColorsLight as Record<MobileOnlyColorName, string>, dark: mobileOnlyColorsDark } as const;

/**
 * Artwork colours of the Scoreboard stage (T-20261228-galib-02): the podium, medals, garlands, animal portraits and
 * badges. One set for both themes, like a picture: the stage is always a dark green pasture. Not for normal UI. Text pairs
 * are asserted in test/scoreboard-model.test.ts.
 */
export const boardArt = {
  stageTop: '#033326',
  stage: '#055640',
  stageGlow: '#0c7d59',
  stageRaised: '#0a4736',
  hillBack: '#0a6a4b',
  hillFront: '#139163',
  onStage: '#ffffff',
  onStageMuted: '#c3e2d5',
  gold: '#ffd257',
  goldDeep: '#b97a06',
  ink: '#2a1a00',
  up: '#8ff0bd',
  down: '#ffb9b0',
  metals: {
    1: { light: '#fff0b3', mid: '#f7bd2b', deep: '#b97a06', banner: '#8d1f33', petal: '#ff9416', petalAlt: '#ffc83d' },
    2: { light: '#ffffff', mid: '#c6d0da', deep: '#7b8996', banner: '#1f4b8a', petal: '#f7fafc', petalAlt: '#cfdae4' },
    3: { light: '#ffd9b8', mid: '#dd935a', deep: '#93501f', banner: '#7a3b16', petal: '#d9541e', petalAlt: '#f2894a' },
  },
  coats: [
    { base: '#a5512b', patch: '#8a3f1f', blaze: '#a5512b' },
    { base: '#fbfaf7', patch: '#2b2b30', blaze: '#fbfaf7' },
    { base: '#d9a066', patch: '#c48648', blaze: '#fbefdc' },
    { base: '#b9bcc2', patch: '#8f939b', blaze: '#dfe1e5' },
  ],
  muzzle: '#f3b9a7',
  nostril: '#8b4a3c',
  horn: '#efe0bd',
  eye: '#1c1512',
  shine: '#ffffff',
  earTag: '#ffd21f',
  leaf: '#3fae5a',
  sky: '#d8f1e4',
  barn: '#c23b2e',
  barnDark: '#8a241b',
  roof: '#5b2a22',
  emblems: { milk: '#2f7fd6', growth: '#7a4fd0', health: '#d6336c', calf: '#0f8f7c', fire: '#e2570f', cup: '#8d1f33' },
  locked: '#8b959e',
  lockedLight: '#c3cad0',
} as const;
