/** Avatar sheets hold 3 walk frames across and 4 directions down, twice as tall as wide. */
export function isSheetSize(width: number, height: number): boolean {
  return height === width * 2 && width >= 48 && width % 3 === 0;
}
