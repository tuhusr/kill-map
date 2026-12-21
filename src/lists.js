// Map and act lists from valorant-api.com, in the shape the page uses.
const ROMAN = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6 };

export function usableMaps(list) {
  return list
    .filter((m) => m.displayIcon && m.xMultiplier && m.yMultiplier)
    .map((m) => ({
      id: m.uuid,
      name: m.displayName,
      image: `/maps/${m.uuid}.png`,
      transform: [m.xMultiplier, m.xScalarToAdd, m.yMultiplier, m.yScalarToAdd],
      callouts: (m.callouts ?? []).map((c) => ({ area: c.superRegionName, name: c.regionName, at: [c.location.x, c.location.y] })),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// "V26 // ACT VI" becomes "V26 Act 6".
export function actNames(list) {
  const names = {};
  for (const s of list) {
    const parts = s.type === 'EAresSeasonType::Act' && s.title?.match(/^(.+?)\s*\/\/\s*ACT\s+([IV]+)$/i);
    if (parts) names[s.uuid] = `${parts[1].replace(/^EPISODE/i, 'Episode')} Act ${ROMAN[parts[2].toUpperCase()]}`;
  }
  return names;
}

export async function fetchLists(fetchImpl = fetch) {
  const get = async (name) => {
    const response = await fetchImpl(`https://valorant-api.com/v1/${name}`, { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`${name} answered ${response.status}`);
    return (await response.json()).data;
  };
  const [maps, seasons] = await Promise.all([get('maps'), get('seasons')]);
  const lists = { maps: usableMaps(maps), acts: actNames(seasons) };
  if (!lists.maps.length || !Object.keys(lists.acts).length) throw new Error('Empty lists');
  return lists;
}
