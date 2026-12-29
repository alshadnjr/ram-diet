// Stores 20,000 documents in Elasticsearch, then searches them and checks the counts.
const url = "http://127.0.0.1:18080";
const kinds = ["apple", "bread", "carrot", "dates", "egg"];

/** @param {string} path @param {RequestInit} [options] */
async function ask(path, options) {
  const response = await fetch(url + path, { ...options, signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`${path}: ${response.status} ${(await response.text()).slice(0, 300)}`);
  return response.json();
}

for (let start = 0; start < 20_000; start += 2000) {
  const lines = Array.from(
    { length: 2000 },
    (_, i) => `{"index":{}}\n${JSON.stringify({ n: start + i, kind: kinds[(start + i) % 5], text: `${"words to search through ".repeat(20)}${start + i}` })}\n`,
  );
  const done = await ask("/food/_bulk", { method: "POST", headers: { "content-type": "application/x-ndjson" }, body: lines.join("") });
  if (done.errors) throw new Error("some documents were not stored");
}
await ask("/food/_refresh", { method: "POST" });
await Promise.all(
  Array.from({ length: 300 }, async (_, i) => {
    const found = await ask(`/food/_count?q=kind:${kinds[i % 5]}`);
    if (found.count !== 4000) throw new Error(`expected 4000 documents, found ${found.count}`);
    const sums = await ask("/food/_search?size=0", { method: "POST", headers: { "content-type": "application/json" }, body: '{"aggs":{"kinds":{"terms":{"field":"kind.keyword"}}}}' });
    if (sums.aggregations.kinds.buckets.length !== 5) throw new Error("the summary is wrong");
  }),
);
console.log("20,000 documents stored and searched");
