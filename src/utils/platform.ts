const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
const plat = typeof navigator !== "undefined" ? navigator.platform : "";

export const isMac = /mac/i.test(plat) || /mac os x/i.test(ua);
export const isWindows = /win/i.test(plat) || /windows/i.test(ua);
export const platformName: "macos" | "windows" | "linux" = isMac
  ? "macos"
  : isWindows
    ? "windows"
    : "linux";

export const modKey = isMac ? "⌘" : "Ctrl";
export const fileManagerName = isMac ? "Finder" : isWindows ? "资源管理器" : "文件管理器";

export function formatShortcut(key: string): string {
  return isMac ? `⌘${key}` : `Ctrl+${key}`;
}

export function normalizeSlashes(p: string): string {
  return p.replace(/\\/g, "/");
}

export function stripTrailingSlashes(p: string): string {
  return p.replace(/[\\/]+$/, "");
}

export function pathsEqual(a: string, b: string): boolean {
  const na = stripTrailingSlashes(normalizeSlashes(a));
  const nb = stripTrailingSlashes(normalizeSlashes(b));
  return isWindows ? na.toLowerCase() === nb.toLowerCase() : na === nb;
}

export function getRelativeSubPath(
  parentPath: string,
  subPath: string,
  fallbackTailSegments?: number
): string {
  const baseNorm = stripTrailingSlashes(normalizeSlashes(parentPath));
  const subNorm = stripTrailingSlashes(normalizeSlashes(subPath));

  const baseCmp = isWindows ? baseNorm.toLowerCase() : baseNorm;
  const subCmp = isWindows ? subNorm.toLowerCase() : subNorm;

  if (subCmp === baseCmp) return ".";
  if (subCmp.startsWith(`${baseCmp}/`)) {
    return subNorm.slice(baseNorm.length + 1);
  }
  if (fallbackTailSegments && fallbackTailSegments > 0) {
    return subNorm.split("/").filter(Boolean).slice(-fallbackTailSegments).join("/");
  }
  return subPath;
}

export function getPathBasename(p: string): string {
  return normalizeSlashes(p).split("/").filter(Boolean).pop() ?? "";
}
