export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "", attributes: Record<string, string> = {}) => {
  const element = document.createElement(tag);
  element.textContent = text;
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  return element;
};
let toastTimer = 0;
export function toast(text: string) {
  $("toast").textContent = text;
  $("toast").classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => $("toast").classList.remove("on"), 2600);
}
export async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast("Copied. Paste it in your terminal.");
  } catch {
    toast("Your browser blocked copying. Select the text instead.");
  }
}
