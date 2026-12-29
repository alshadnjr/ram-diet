import { $, make } from "./dom.ts";

export type Command = [name: string, run: () => void];

/** The menu that opens with Ctrl K or Cmd K. */
export function menu(commands: () => Command[]) {
  const dialog = $<HTMLDialogElement>("commands");
  const input = $<HTMLInputElement>("command-input");
  const list = $("command-list");
  let shown: Command[] = [];
  let at = 0;

  const mark = () => {
    [...list.children].forEach((item, i) => {
      item.setAttribute("aria-selected", String(i === at));
      if (i === at) item.scrollIntoView({ block: "nearest" });
    });
    if (shown.length) input.setAttribute("aria-activedescendant", `command-${at}`);
    else input.removeAttribute("aria-activedescendant");
  };
  const run = () => {
    const command = shown[at];
    if (!command) return;
    dialog.close();
    command[1]();
  };
  const fill = () => {
    const words = input.value.toLowerCase().split(/\s+/);
    shown = commands().filter(([name]) => words.every((word) => name.toLowerCase().includes(word)));
    at = 0;
    list.replaceChildren(
      ...shown.map(([name], i) => {
        const item = make("li", name, { role: "option", id: `command-${i}` });
        item.addEventListener("pointermove", () => {
          if (at === i) return;
          at = i;
          mark();
        });
        item.addEventListener("click", () => {
          at = i;
          run();
        });
        return item;
      }),
    );
    if (!shown.length) list.append(make("li", "Nothing here has that name.", { class: "none", role: "option", "aria-disabled": "true" }));
    mark();
  };
  const open = () => {
    input.value = "";
    fill();
    dialog.showModal();
  };

  input.addEventListener("input", fill);
  input.addEventListener("keydown", (event) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step && shown.length) {
      event.preventDefault();
      at = (at + step + shown.length) % shown.length;
      mark();
    } else if (event.key === "Enter") {
      event.preventDefault();
      run();
    }
  });
  dialog.addEventListener("click", (event) => event.target === dialog && dialog.close());
  $("open-commands").addEventListener("click", open);
  document.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      if (dialog.open) dialog.close();
      else open();
    }
  });
  if (/Mac|iPhone|iPad/.test(navigator.platform)) (document.querySelector("#open-commands kbd") as HTMLElement).textContent = "⌘K";
}
