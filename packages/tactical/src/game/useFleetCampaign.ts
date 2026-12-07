import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { gameConfig } from "../config/gameConfig";

export function useFleetCampaign<T>(key: string, fresh: () => T, restore: (state: unknown, version: number) => T | undefined) {
  const [state, setState] = useState<T>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? "null");
      if (saved?.version === 1 || saved?.version === 2) return restore(saved.state, saved.version) ?? fresh();
    } catch {
      // 旧版本或不可读存档，从初始战役进入。
    }
    return fresh();
  });
  const latest = useRef(state);
  useLayoutEffect(() => { latest.current = state; }, [state]);
  useEffect(() => {
    let lastSaved: T | undefined;
    const save = () => {
      if (latest.current === lastSaved) return;
      try {
        localStorage.setItem(key, JSON.stringify({ version: 2, state: latest.current }));
        lastSaved = latest.current;
      } catch {
        // 存储失败不阻塞任务。
      }
    };
    const timer = window.setInterval(save, 1000);
    window.addEventListener("pagehide", save);
    return () => {
      save();
      window.clearInterval(timer);
      window.removeEventListener("pagehide", save);
    };
  }, [key]);
  return [state, setState] as const;
}

export function useBattleClock<T>(running: boolean, speed: number, setState: Dispatch<SetStateAction<T>>, tick: (state: T, dt: number) => T) {
  useEffect(() => {
    if (!running) return;
    let previous = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const dt = Math.min(gameConfig.loop.maxDeltaSeconds, (now - previous) / 1000);
      previous = now;
      setState((current) => {
        // 倍速只增加子步数，保持移动与探测采用原战场的同一时间步。
        let next = current;
        for (let i = 0; i < speed; i += 1) {
          const stepped = tick(next, dt);
          if (stepped === next) break;
          next = stepped;
        }
        return next;
      });
    }, 50);
    return () => window.clearInterval(timer);
  }, [running, speed, setState, tick]);
}
