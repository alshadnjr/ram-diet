// Stores 60,000 values in memcached, then reads them back and checks every one.
import { connect } from "node:net";

const total = 60_000;
const value = (/** @type {number} */ n) => String(n).padStart(500, ".");
const socket = connect(18080, "127.0.0.1");
socket.setTimeout(20_000, () => socket.destroy(new Error("no answer for 20 seconds")));
let buffer = "";
socket.setEncoding("latin1");
socket.on("data", (data) => {
  buffer += data;
});

/** Sends a batch and waits until `done` is satisfied. @param {string} text @param {() => boolean} done */
async function exchange(text, done) {
  buffer = "";
  socket.write(text, "latin1");
  while (!done()) {
    await new Promise((resolve, reject) => {
      if (socket.destroyed) return reject(new Error("memcached closed the connection"));
      socket.once("data", resolve);
      socket.once("close", () => reject(new Error("memcached closed the connection")));
    });
    socket.removeAllListeners("close");
  }
  return buffer;
}

try {
  for (let start = 0; start < total; start += 500) {
    const batch = Array.from({ length: 500 }, (_, i) => `set k${start + i} 0 0 500\r\n${value(start + i)}\r\n`).join("");
    const answer = await exchange(batch, () => buffer.split("\r\n").length > 500);
    if (answer !== "STORED\r\n".repeat(500)) throw new Error(`a value wasn't stored: ${answer.replace(/(STORED\r\n)+/, "").slice(0, 100)}`);
  }
  for (let start = 0; start < total; start += 500) {
    const keys = Array.from({ length: 500 }, (_, i) => `k${start + i}`);
    const answer = await exchange(`get ${keys.join(" ")}\r\n`, () => buffer.endsWith("END\r\n"));
    for (let i = 0; i < 500; i++) if (!answer.includes(`VALUE k${start + i} 0 500\r\n${value(start + i)}\r\n`)) throw new Error(`k${start + i} was lost or wrong`);
  }
  console.log(`${total} values stored and read back`);
} catch (error) {
  console.log(String(error));
  process.exitCode = 1;
}
socket.destroy();
