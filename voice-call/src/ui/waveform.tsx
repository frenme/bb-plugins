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
    const ratio = window.devicePixelRatio || 1;
    const width = element.clientWidth;
    element.width = width * ratio;
    element.height = BAR_HEIGHT * ratio;
    context.scale(ratio, ratio);
    context.fillStyle = getComputedStyle(element).color;

    const history = new Array<number>(Math.floor(width / (BAR_WIDTH + BAR_GAP))).fill(0);
    let lastStep = 0;
    let frame = 0;
    const draw = (now: number) => {
      if (now - lastStep >= STEP_MS) {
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
    return () => cancelAnimationFrame(frame);
  }, [level]);

  return <canvas ref={canvas} className="h-7 min-w-0 flex-1 text-foreground/70" />;
}
