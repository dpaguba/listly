import { createContext, useContext } from "react";

/** Where the server keeps the products. Some texts depend on it. */
export type Storage = "local" | "notion";

const StorageContext = createContext<Storage>("notion");
export const StorageProvider = StorageContext.Provider;
export const useStorage = (): Storage => useContext(StorageContext);
