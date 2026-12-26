// Sets the page's accent colours to the business's own.
export function Accent({ colors }: { colors: [string, string] }) {
  const ok = (c: string) => /^\d{1,3} \d{1,3} \d{1,3}$/.test(c);
  if (!ok(colors[0]) || !ok(colors[1])) return null;
  return <style>{`:root{--accent-a:${colors[0]};--accent-b:${colors[1]};}`}</style>;
}
