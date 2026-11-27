import { useEffect, useState } from "react";
export function read<T>(key: string, fallback: T): T {
  try {
    return (
      JSON.parse(localStorage.getItem("stack-atlas.v1." + key) || "null") ??
      fallback
    );
  } catch {
    return fallback;
  }
}
export function put(key: string, value: unknown) {
  try {
    localStorage.setItem("stack-atlas.v1." + key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
export function useSaved<T>(key: string, fallback: T): [T, (v: T) => void] {
  const [val, S] = useState<T>(() => read(key, fallback));
  return [
    val,
    (v: T) => {
      S(v);
      put(key, v);
    },
  ];
}
export function useThemeMode(): "light" | "dark" {
  const [mode, setMode] = useState<"light" | "dark">("light");
  useEffect(() => {
    const sync = () =>
      setMode(
        document.documentElement.dataset.theme === "dark" ? "dark" : "light",
      );
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => observer.disconnect();
  }, []);
  return mode;
}
