export function oncePerDb<T extends object>(
  store: WeakMap<T, Promise<void>>,
  key: T,
  init: () => Promise<void>,
): Promise<void> {
  let pending = store.get(key);
  if (!pending) {
    pending = init().catch((err) => {
      if (store.get(key) === pending) store.delete(key);
      throw err;
    });
    store.set(key, pending);
  }
  return pending;
}
