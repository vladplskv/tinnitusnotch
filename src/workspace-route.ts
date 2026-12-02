export function matchWorkspacePath(pathname: string, base: string) {
  const path = pathname.replace(/\/$/, '').toLowerCase();
  const root = base.toLowerCase();
  if (path === root) return 'workspace';
  if (path === root + '/am-therapy' || path === root + '/white-noise') {
    return 'legacy';
  }
}

export function legacyRedirectTarget(
  base: string,
  location: Pick<Location, 'search' | 'hash'>,
) {
  return (base || '/') + location.search + location.hash;
}
