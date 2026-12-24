export type Entry = { name: string; path: string; folder: boolean; size: number; modifiedAt: string };
export type UploadResult = { path: string; result: 'created' | 'unchanged' | 'new_version' };

/**
 * Everything the app needs from a document library. Paths are relative to the library root and use "/".
 * All writes must be safe to repeat. docs/ARCHITECTURE.md maps each method to Microsoft Graph.
 */
export interface SharePointProvider {
  name: string;
  simulated: boolean;
  sites(): Promise<{ site: string; libraries: string[] }[]>;
  list(path: string): Promise<Entry[]>;
  exists(path: string): Promise<boolean>;
  /** Creates missing folders. Existing folders and their content are left as they are. */
  ensureFolder(path: string): Promise<'created' | 'exists'>;
  /** Same content: nothing happens. Different content: the old file is kept as a version. */
  upload(path: string, content: Buffer, meta: Record<string, string>): Promise<UploadResult>;
  download(path: string): Promise<Buffer>;
  /** If the move already happened, does nothing. Never replaces an existing folder. */
  move(from: string, to: string): Promise<'moved' | 'already_moved'>;
}
