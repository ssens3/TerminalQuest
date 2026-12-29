// A tiny event emitter. Engines emit, the interface and the mission checker listen.
export class Emitter {
  #on = new Map();
  on(type, fn) {
    if (!this.#on.has(type)) this.#on.set(type, new Set());
    this.#on.get(type).add(fn);
    return () => this.#on.get(type)?.delete(fn);
  }
  emit(type, data) {
    for (const key of [type, '*']) for (const fn of [...(this.#on.get(key) ?? [])]) fn(data, type);
  }
}
