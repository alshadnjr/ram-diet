// Prints the answer as a nutrition label.

/** @param {number} mb */
export const size = (mb) => (mb < 1024 ? `${mb} MB` : `${Number((mb / 1024).toFixed(mb % 1024 ? 2 : 0))} GB`);

/** @type {Record<import("./search.js").Outcome, string>} */
export const words = {
  ok: "works",
  killed: "killed",
  crashed: "crashed",
  failed: "test failed",
  slow: "too slow",
  unready: "didn't start in time",
};

/**
 * @typedef {{ image: string, from: number, peak: number, baseline: number[], repeat: number, margin: number, tries: import("./search.js").Try[], lowest: number, breaks: import("./search.js").Try | null, suggested: number, check: import("./search.js").Try | null }} Facts
 * @param {Facts} facts
 */
export function label(facts) {
  const width = 46;
  /** @param {string} left @param {string} right */
  const row = (left, right) => `│ ${left}${" ".repeat(Math.max(1, width - left.length - right.length))}${right} │`;
  const line = (/** @type {string} */ mark) => `├${mark.repeat(width + 2)}┤`;
  const cut = (/** @type {string} */ text) => (text.length >= width ? `${text.slice(0, width - 2)}…` : text);
  const saved = Math.round((1 - facts.suggested / facts.from) * 100);
  const speed = facts.check?.seconds ? facts.check.seconds / Math.max(...facts.baseline) : null;
  return [
    `┌${"─".repeat(width + 2)}┐`,
    row("MEMORY FACTS", ""),
    row(cut(facts.image.split("@")[0] ?? ""), ""),
    line("━"),
    row("You give it", size(facts.from)),
    ...(facts.peak ? [row("Most it was seen using", size(facts.peak))] : []),
    facts.breaks ? row("Breaks at", `${size(facts.breaks.limit)}, ${words[facts.breaks.outcome]}`) : row("Breaks at", "never, even at the minimum"),
    row(`Lowest that passed${facts.lowest === facts.from ? "" : ` ${facts.repeat} of ${facts.repeat}`}`, size(facts.lowest)),
    line("━"),
    row("SUGGESTED LIMIT", size(facts.suggested)),
    row(`with a ${facts.margin}% safety margin`, saved > 0 ? `${saved}% less than now` : "no saving found"),
    ...(speed ? [row("Test time at that limit", `${facts.check?.seconds?.toFixed(1)} s, was ${Math.max(...facts.baseline).toFixed(1)} s`)] : []),
    `└${"─".repeat(width + 2)}┘`,
  ].join("\n");
}
