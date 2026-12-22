export type ExportJob = { id: string; title: string; client: string; status: "queued" | "running"; progress: number };
const none: ExportJob[] = [];
export const useExportJobs = () => none;
export const useActiveExports = () => useExportJobs().length;
