export type ThemePref = "system" | "light" | "dark";
const KEY = "kb-theme";

export function getThemePref(): ThemePref {
  try { const v = localStorage.getItem(KEY); if (v === "light" || v === "dark") return v; } catch {}
  return "system";
}

export function applyTheme(pref: ThemePref) {
  const dark = pref === "dark" || (pref === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#000000" : "#f2f2f7");
}

export function setThemePref(pref: ThemePref) {
  try { pref === "system" ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, pref); } catch {}
  applyTheme(pref);
}

/** Pokreće se prije prvog crtanja da ne bljesne pogrešna tema */
export const themeBootScript = `(function(){try{var p=localStorage.getItem("${KEY}");var d=p==="dark"||(p!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.dataset.theme=d?"dark":"light"}catch(e){}})()`;
