/** requestAnimationFrame driver: feeds real frame dt (seconds) to a callback. */
export function startFrameDriver(onFrame: (dt: number, now: number) => void): () => void {
  let last = performance.now();
  let handle = 0;
  const frame = (now: number) => {
    const dt = Math.min((now - last) / 1000, 0.25);
    last = now;
    onFrame(dt, now / 1000);
    handle = requestAnimationFrame(frame);
  };
  handle = requestAnimationFrame(frame);
  return () => cancelAnimationFrame(handle);
}
