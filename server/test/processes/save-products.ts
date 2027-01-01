// Saves products with photos until it is killed. For sqlite-store.test.ts.
import { SqliteStore } from "../../src/sqlite/store.js";

const store = new SqliteStore({ dir: process.argv[2]! });
for (let number = 1; ; number++) {
  const photo = (index: number) => Buffer.alloc(200_000, `${number}-${index} `);
  const { id } = await store.create({ notes: null, fields: { title: String(number) }, photos: [photo(0), photo(1)] });
  await store.addPhotos(id, [photo(2), photo(3)]);
  console.log(`saved ${number}`);
}
