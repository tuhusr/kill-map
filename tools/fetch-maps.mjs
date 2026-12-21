// Saves the current minimaps and lists with the site, so it does not depend on another server to open.
import { mkdir, writeFile } from 'node:fs/promises';
import { fetchLists } from '../src/lists.js';

const dir = new URL('../public/maps/', import.meta.url);
await mkdir(dir, { recursive: true });
const lists = await fetchLists();
await writeFile(new URL('lists.json', dir), JSON.stringify(lists));
await Promise.all(lists.maps.map(async ({ id }) => {
  const response = await fetch(`https://media.valorant-api.com/maps/${id}/displayicon.png`);
  if (!response.ok) throw new Error(`${id} answered ${response.status}`);
  await writeFile(new URL(`${id}.png`, dir), Buffer.from(await response.arrayBuffer()));
}));
console.log(`${lists.maps.length} maps, ${Object.keys(lists.acts).length} acts`);
