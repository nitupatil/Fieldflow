import { supabase } from "./supabase";
export async function fieldflowApi<T=any>(action:string,payload:Record<string,unknown>={}):Promise<T>{
 const {data,error}=await supabase.functions.invoke("fieldflow-api",{body:{action,...payload}});
 if(error)throw new Error(error.message||"Fieldflow request failed");
 if(data?.error)throw new Error(String(data.error));
 return data as T;
}
