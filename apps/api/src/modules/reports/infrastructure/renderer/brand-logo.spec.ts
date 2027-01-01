import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LOGO_LETTER_PATHS, LOGO_MARK_PATHS } from './brand-logo';

describe('report brand logo', () => {
  it('is the same drawing as the web logo file', () => {
    const svg = readFileSync(
      join(__dirname, '../../../../../../web/public/logo-mark.svg'),
      'utf8',
    );
    const paths = [...svg.matchAll(/<path d="([^"]+)"/g)].map((m) => m[1]);
    expect([...LOGO_LETTER_PATHS, ...LOGO_MARK_PATHS]).toEqual(paths);
  });
});
