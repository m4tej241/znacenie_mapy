import { supabase } from './supabase'

const PAGE = 1000 // Supabase vracia najviac 1000 riadkov na jednu požiadavku

function client() {
  if (!supabase) throw new Error('Chýba nastavenie Supabase.')
  return supabase
}

/** Všetky moje označené úseky (RLS vráti len riadky prihláseného používateľa). */
export async function loadWalked(): Promise<Set<string>> {
  const db = client()
  const walked = new Set<string>()
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db
      .from('user_segments')
      .select('segment_id')
      .order('segment_id')
      .range(from, from + PAGE - 1)
    if (error) throw error
    for (const row of data) walked.add(row.segment_id as string)
    if (data.length < PAGE) return walked
  }
}

/** Označí úsek. Idempotentné: opakované označenie nie je chyba. */
export async function markWalked(sid: string): Promise<void> {
  // user_id doplní databáza (default auth.uid()).
  const { error } = await client()
    .from('user_segments')
    .upsert({ segment_id: sid }, { onConflict: 'user_id,segment_id', ignoreDuplicates: true })
  if (error) throw error
}

/** Zruší označenie úseku. Idempotentné. */
export async function unmarkWalked(sid: string): Promise<void> {
  const { error } = await client().from('user_segments').delete().eq('segment_id', sid)
  if (error) throw error
}
