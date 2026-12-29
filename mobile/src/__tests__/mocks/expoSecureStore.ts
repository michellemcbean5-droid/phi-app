// In-memory expo-secure-store double for Vitest (native module unavailable in Node).
const memory = new Map<string, string>();

export const getItemAsync = (key: string): Promise<string | null> =>
  Promise.resolve(memory.get(key) ?? null);

export const setItemAsync = (key: string, value: string): Promise<void> => {
  memory.set(key, value);
  return Promise.resolve();
};

export const deleteItemAsync = (key: string): Promise<void> => {
  memory.delete(key);
  return Promise.resolve();
};

export const isAvailableAsync = (): Promise<boolean> => Promise.resolve(true);

export const __clearForTests = (): void => memory.clear();
