import { useLayoutEffect, useRef } from "react";
import { useThree } from "@react-three/fiber";

// The first frame can cache a stationary aim before passive effects run.
export function useSceneWrap() {
  const { gl } = useThree();
  const wrap = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const el = gl.domElement.closest(".scene-wrap");
    wrap.current = el instanceof HTMLElement ? el : null;
  }, [gl]);
  return wrap;
}
