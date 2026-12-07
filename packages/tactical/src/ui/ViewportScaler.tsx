import { useEffect, useState, type CSSProperties, type ReactNode } from "react";

// 1500px 的最小逻辑宽度可容纳完整双语顶部栏；720px 则是所有非滚动主视图的高度基线。
export const referenceViewport = { width: 1500, height: 720 } as const;
const maximumScale = 2;

export function calculateViewportScale(width: number, height: number): number {
  if (width <= 0 || height <= 0) return 1;
  const fittedScale = Math.min(width / referenceViewport.width, height / referenceViewport.height);
  return Math.round(Math.min(maximumScale, fittedScale) * 10_000) / 10_000;
}

function readViewport() {
  return { width: window.innerWidth, height: window.innerHeight };
}

interface ViewportScalerProps {
  children: ReactNode;
  responsive?: boolean;
}

type ViewportScalerStyle = CSSProperties & {
  "--logical-viewport-width": string;
  "--logical-viewport-height": string;
};

export function ViewportScaler({ children, responsive = false }: ViewportScalerProps) {
  const [{ width, height }, setViewport] = useState(readViewport);
  const compact = responsive && (width < 900 || height < 540);
  const scale = compact ? 1 : calculateViewportScale(width, height);

  useEffect(() => {
    // 窗口缩放、浏览器全屏和移动端可视区域变化都统一重算应用比例。
    const updateViewport = () => setViewport(readViewport());
    window.addEventListener("resize", updateViewport);
    window.visualViewport?.addEventListener("resize", updateViewport);
    document.addEventListener("fullscreenchange", updateViewport);
    return () => {
      window.removeEventListener("resize", updateViewport);
      window.visualViewport?.removeEventListener("resize", updateViewport);
      document.removeEventListener("fullscreenchange", updateViewport);
    };
  }, []);

  const style = {
    width: `${100 / scale}%`,
    height: `${100 / scale}%`,
    transform: compact ? undefined : `scale(${scale})`,
    "--logical-viewport-width": `${width / scale}px`,
    "--logical-viewport-height": `${height / scale}px`,
  } as ViewportScalerStyle;

  return <div className="viewport-scaler" style={style} data-ui-scale={scale} data-compact={compact || undefined}>{children}</div>;
}
