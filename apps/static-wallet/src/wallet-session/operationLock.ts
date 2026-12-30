import { KEY } from "../lib/model";

export async function withOperationLock<T>(action: () => Promise<T>): Promise<T> {
  if (!navigator.locks) {
    throw Error("This browser cannot safely coordinate wallet changes across tabs.");
  }
  return navigator.locks.request(KEY, action);
}
