import { supabase } from "./supabase";

async function readFunctionError(error: unknown, action: string): Promise<string> {
 const fallback = error instanceof Error ? error.message : "Unknown network or server error";
 const context = (error as { context?: unknown } | null)?.context;
 if (context && typeof context === "object" && "clone" in context) {
  const response = context as Response;
  try {
   const payload = await response.clone().json() as { error?: unknown; message?: unknown };
   const detail = payload?.error ?? payload?.message;
   if (typeof detail === "string" && detail.trim()) return detail;
  } catch {
   try {
    const detail = await response.clone().text();
    if (detail.trim()) return detail.slice(0, 500);
   } catch { /* Keep the SDK fallback message. */ }
  }
  if (response.status) return `Could not ${action.replaceAll("-", " ")} (HTTP ${response.status}). ${fallback}`;
 }
 return fallback;
}

export async function fieldflowApi<T = any>(action: string, payload: Record<string, unknown> = {}): Promise<T> {
 const { data, error } = await supabase.functions.invoke("fieldflow-api", { body: { action, ...payload } });
 if (error) throw new Error(await readFunctionError(error, action));
 if (data?.error) throw new Error(String(data.error));
 return data as T;
}
