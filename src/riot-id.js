export function parseRiotId(text) {
  const parts = String(text ?? '').match(/^\s*([^#]{1,32}?)\s*#\s*([^\s#][^#]{0,9}?)\s*$/u);
  return parts ? { name: parts[1], tag: parts[2] } : null;
}

export const riotKey = ({ name, tag }) => `${name}#${tag}`.normalize('NFC').toLowerCase();
