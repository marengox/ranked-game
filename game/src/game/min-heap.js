// Both walking and surveying visit the cheapest estimated route (f) first.
export class MinHeap {
  #items = [];

  get size() { return this.#items.length; }

  push(node) {
    const a = this.#items;
    let i = a.length;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (a[parent].f <= node.f) break;
      a[i] = a[parent];
      i = parent;
    }
    a[i] = node;
  }

  pop() {
    const a = this.#items, first = a[0], last = a.pop();
    if (a.length) {
      let i = 0;
      while (2 * i + 1 < a.length) {
        let child = 2 * i + 1;
        if (child + 1 < a.length && a[child + 1].f < a[child].f) child++;
        if (last.f <= a[child].f) break;
        a[i] = a[child];
        i = child;
      }
      a[i] = last;
    }
    return first;
  }
}
