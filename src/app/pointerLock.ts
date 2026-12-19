/**
 * Pointer lock with error handling. Browsers may refuse a re-lock (Chrome blocks it for
 * about 1 s after the user pressed Esc, and a key press may not count as a gesture), so
 * callers get a boolean and show "Click to resume" on failure.
 */
export async function requestLock(el: HTMLElement): Promise<boolean> {
  if (document.pointerLockElement === el) return true;
  try {
    // Older Safari returns undefined instead of a promise.
    const result = el.requestPointerLock() as unknown as Promise<void> | undefined;
    if (result && typeof result.then === 'function') {
      await result;
      return true;
    }
    return await new Promise<boolean>((resolve) => {
      const done = (ok: boolean) => {
        document.removeEventListener('pointerlockchange', onChange);
        document.removeEventListener('pointerlockerror', onError);
        resolve(ok);
      };
      const onChange = () => done(document.pointerLockElement === el);
      const onError = () => done(false);
      document.addEventListener('pointerlockchange', onChange);
      document.addEventListener('pointerlockerror', onError);
      setTimeout(() => done(document.pointerLockElement === el), 1000);
    });
  } catch {
    return false;
  }
}

export const isLocked = (el: HTMLElement): boolean => document.pointerLockElement === el;
