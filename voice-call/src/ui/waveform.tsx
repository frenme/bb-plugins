import { useEffect, useRef } from "react";

const BAR_WIDTH = 3;
const BAR_GAP = 2;
const BAR_HEIGHT = 28;
const STEP_MS = 30;
const GAIN = 6;
const CURVE = 0.7;

// A scrolling strip of the microphone level: dots in silence, tall bars when speaking.
export function Waveform({ level }: { level: { readonly current: number } }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context) return;
    let width = 0;
    let history: number[] = [];

    // Match the canvas to its box, keeping the newest bars.
    const fit = () => {
      const ratio = window.devicePixelRatio || 1;
      width = element.clientWidth;
      element.width = width * ratio;
      element.height = BAR_HEIGHT * ratio;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.fillStyle = getComputedStyle(element).color;
      const count = Math.floor(width / (BAR_WIDTH + BAR_GAP));
      const kept = history.slice(Math.max(0, history.length - count));
      history = [...new Array<number>(count - kept.length).fill(0), ...kept];
    };
    fit();
    const resize = new ResizeObserver(fit);
    resize.observe(element);

    let lastStep = 0;
    let frame = 0;
    const draw = (now: number) => {
      if (now - lastStep >= STEP_MS && history.length > 0) {
        lastStep = now;
        history.push(Math.min(1, level.current * GAIN) ** CURVE);
        history.shift();
      }
      context.clearRect(0, 0, width, BAR_HEIGHT);
      history.forEach((value, index) => {
        const height = Math.max(BAR_WIDTH, value * BAR_HEIGHT);
        context.beginPath();
        context.roundRect(index * (BAR_WIDTH + BAR_GAP), (BAR_HEIGHT - height) / 2, BAR_WIDTH, height, BAR_WIDTH / 2);
        context.fill();
      });
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
    };
  }, [level]);

  return <canvas ref={canvas} className="h-7 min-w-0 flex-1 text-foreground/70" />;
}
