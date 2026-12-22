/** Files in this browser's private storage: big results are written to disk, so a long video doesn't have to fit in memory. */
const folder = async () => (await navigator.storage.getDirectory()).getDirectoryHandle("exports", { create: true });
const lockName = (name: string) => `export:${name}`;

async function removeFile(name: string) {
  // A stopped worker lets go of its file a moment later.
  for (let attempt = 0; attempt < 30; attempt++) {
    try {
      return await (await folder()).removeEntry(name);
    } catch (error) {
      if (error instanceof DOMException && error.name === "NotFoundError") return;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
}

/** Keeps other tabs from tidying the file away until `discard`. */
export function claimScratch(name: string): { read: () => Promise<File>; discard: () => void } {
  let release = () => {};
  void navigator.locks.request(lockName(name), () => new Promise<void>((resolve) => (release = resolve)));
  return {
    read: async () => (await (await folder()).getFileHandle(name)).getFile(),
    discard: () => void removeFile(name).finally(() => release()),
  };
}

/** For writing, in a worker. */
export const openScratch = async (name: string) => (await (await folder()).getFileHandle(name, { create: true })).createSyncAccessHandle();

/** Files left behind by a tab that was closed. */
export async function tidyScratch() {
  const directory = await folder();
  for await (const name of directory.keys()) await navigator.locks.request(lockName(name), { ifAvailable: true }, (lock) => (lock ? removeFile(name) : undefined));
}
