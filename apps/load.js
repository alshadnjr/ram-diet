// Sends many requests to a web page and checks every answer.
// node load.js <url> <how many> <how many at once> <text every answer must contain>
const [url = "", total = "1000", atOnce = "20", expected = ""] = process.argv.slice(2);
let left = Number(total);
let wrong = 0;
let example = "";

async function worker() {
  while (left-- > 0) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
      const text = await response.text();
      if (response.ok && text.includes(expected)) continue;
      example = `${response.status} ${text.slice(0, 200)}`;
    } catch (error) {
      example = String(error);
    }
    wrong++;
    if (wrong > 20) left = 0;
  }
}

await Promise.all(Array.from({ length: Number(atOnce) }, worker));
console.log(wrong ? `${wrong} wrong or missing answers, for example: ${example}` : `${total} right answers`);
process.exitCode = wrong ? 1 : 0;
