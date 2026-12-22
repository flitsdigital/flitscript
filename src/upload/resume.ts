// Remembers what an unfinished upload needs to continue after a reload: the file on disk and the parts already sent.

export type ResumeRecord = { videoId: string; key: string; uploadId?: string; handle?: FileSystemFileHandle };

function store<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("flitscript-uploads", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("uploads", { keyPath: "videoId" });
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      // An error thrown in here would reach nobody, and whoever waits would wait forever.
      try {
        const request = run(db.transaction("uploads", mode).objectStore("uploads"));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
        request.transaction!.oncomplete = () => db.close();
      } catch (error) {
        db.close();
        reject(error);
      }
    };
  });
}

// Resuming is a convenience: a private window without storage may still upload.
export const saveRecord = (record: ResumeRecord) => store("readwrite", (s) => s.put(record)).catch(console.warn);
export const loadRecord = (videoId: string) => store<ResumeRecord | undefined>("readonly", (s) => s.get(videoId)).catch(() => undefined);
export const dropRecord = (videoId: string) => store("readwrite", (s) => s.delete(videoId)).catch(console.warn);

/** The file behind a handle; asks for permission when the browser forgot it. Null when it's gone or refused. */
export async function openHandle(handle: FileSystemFileHandle | undefined): Promise<File | null> {
  if (!handle) return null;
  try {
    if ((await handle.queryPermission({ mode: "read" })) !== "granted" && (await handle.requestPermission({ mode: "read" })) !== "granted") return null;
    return await handle.getFile();
  } catch {
    return null;
  }
}

export type Picked = { file: File; handle?: FileSystemFileHandle };
const VIDEO = /\.(mp4|mov|m4v|webm|mkv)$/i;
const isVideo = (file: File) => file.type.startsWith("video/") || VIDEO.test(file.name);

/** Null when the user closes the picker. */
export async function pickVideos(multiple = true): Promise<Picked[] | null> {
  try {
    const handles = await window.showOpenFilePicker({ multiple, types: [{ description: "Video", accept: { "video/*": [".mp4", ".mov", ".m4v", ".webm", ".mkv"] } }] });
    return await Promise.all(handles.map(async (handle) => ({ handle, file: await handle.getFile() })));
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return null;
    throw error;
  }
}

/** Dropped videos, with handles where the browser gives them. Must be called during the drop event. */
export async function droppedVideos(data: DataTransfer): Promise<Picked[]> {
  const items = [...data.items].filter((i) => i.kind === "file");
  const picked = await Promise.all(
    items.map(async (item): Promise<Picked | null> => {
      const file = item.getAsFile();
      const handle = await item.getAsFileSystemHandle?.().catch(() => null);
      return file && { file, handle: handle?.kind === "file" ? (handle as FileSystemFileHandle) : undefined };
    }),
  );
  return picked.filter((p): p is Picked => !!p && isVideo(p.file));
}
