import { boot } from './app/boot.ts';

boot(document.getElementById('app')!).catch((err: unknown) => {
  console.error(err);
});
