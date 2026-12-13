import { createClient } from "@supabase/supabase-js";
const url = import.meta.env.VITE_SUPABASE_URL as string;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string;
export const supabase = createClient(url || "https://pldwrbjolcytodqedrqc.supabase.co", key || "sb_publishable_NvlCKo8LQFIi74V0FPgZ_Q_qT40YS77", { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
export type FieldflowRole = "admin" | "manager" | "sales" | "delivery_manager" | "delivery_staff" | "partner" | "inventory_manager" | "accountant" | "viewer";
export const roleLabels: Record<FieldflowRole,string> = {admin:"Administrator",manager:"Manager",sales:"Sales",delivery_manager:"Delivery manager",delivery_staff:"Delivery staff",partner:"Business partner",inventory_manager:"Inventory manager",accountant:"Accountant",viewer:"Viewer"};