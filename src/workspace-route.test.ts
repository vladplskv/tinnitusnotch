import { expect, it } from 'vitest';
import { legacyRedirectTarget, matchWorkspacePath } from './workspace-route';

it('accepts a single trailing slash on case-insensitive legacy links', () => {
  expect(
    matchWorkspacePath('/TinnitusNotch/White-Noise/', '/tinnitusnotch'),
  ).toBe('legacy');
  expect(
    matchWorkspacePath('/TinnitusNotch/White-Noise//', '/tinnitusnotch'),
  ).toBeUndefined();
});

it('preserves the query and fragment at the canonical deployment root', () => {
  const suffix = { search: '?from=bookmark', hash: '#settings' };
  expect(legacyRedirectTarget('', suffix)).toBe('/?from=bookmark#settings');
  expect(legacyRedirectTarget('/tinnitusnotch', suffix)).toBe(
    '/tinnitusnotch?from=bookmark#settings',
  );
});
