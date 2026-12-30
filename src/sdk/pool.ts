export class Pool<T> {
  private readonly free: T[] = [];
  readonly active = new Set<T>();
  constructor(
    private readonly create: () => T,
    private readonly capacity: number,
  ) {}
  /** Returns undefined at capacity: effects are dropped, never allocated without limit. */
  acquire(): T | undefined {
    const item = this.free.pop() ?? (this.active.size < this.capacity ? this.create() : undefined);
    if (item !== undefined) this.active.add(item);
    return item;
  }
  release(item: T): void {
    if (this.active.delete(item)) this.free.push(item);
  }
}
