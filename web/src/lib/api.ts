// Small helper for calling our backend.
// Paths start with /api: the browser sends them to the frontend's own address and
// Next.js forwards them to Express (see next.config.ts), so cookies just work.

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: options.method ?? "GET",
      headers: options.body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError("Cannot reach the server. Check your connection.", 0);
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(data.error ?? "Something went wrong.", res.status);
  }
  return data as T;
}

/** Sends a file as multipart/form-data (the browser sets the right header itself). */
export async function apiUpload<T>(path: string, file: File): Promise<T> {
  const form = new FormData();
  form.append("file", file);
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { method: "POST", body: form });
  } catch {
    throw new ApiError("Upload failed. Check your connection.", 0);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error ?? "Upload failed.", res.status);
  return data as T;
}

export type User = { id: string; email: string };

export type DocumentStatus = "processing" | "ready" | "failed";

export type DocumentVersion = {
  versionNumber: number;
  filename: string;
  sizeBytes: number;
  status: DocumentStatus;
  error: string | null;
  pageCount: number | null;
  createdAt: string;
};

export type DocumentItem = {
  id: string;
  title: string;
  createdAt: string;
  /** The version that answers questions (null until the first one is ready). */
  activeVersionNumber: number | null;
  pageCount: number | null;
  /** All versions, newest first. */
  versions: DocumentVersion[];
};

export type ChatSource = {
  number: number;
  documentId: string;
  documentTitle: string;
  versionNumber: number;
  pageNumber: number;
  heading: string | null;
  excerpt: string;
};

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  /** Assistant only: false when the app declined (not found in the documents). */
  answered: boolean | null;
  createdAt: string;
  sources: ChatSource[];
};
