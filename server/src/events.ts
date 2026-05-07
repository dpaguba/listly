/** Tells open pages which product this server has changed. */
export interface ProductEvents {
  emit(productId: string): void;
  /** Returns the function that ends the subscription. */
  subscribe(listener: (productId: string) => void): () => void;
}

export function createProductEvents(): ProductEvents {
  const listeners = new Set<(productId: string) => void>();
  return {
    emit(productId) {
      for (const listener of listeners) listener(productId);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
