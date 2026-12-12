import { createClient } from '@supabase/supabase-js'
import type { RealtimeChannel } from '@supabase/supabase-js'
import type { AppData } from './db'
import { isAppData } from './db'

export interface SharedSnapshot {
  data: AppData
  revision: number
}

type CloudStatus = 'connecting' | 'connected' | 'offline'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

export const cloudConfigured = Boolean(supabaseUrl && supabaseAnonKey)

const supabase = cloudConfigured
  ? createClient(supabaseUrl!, supabaseAnonKey!, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
        detectSessionInUrl: false,
      },
      realtime: { params: { eventsPerSecond: 5 } },
    })
  : null

function client() {
  if (!supabase) throw new Error('尚未配置 Supabase，请设置 VITE_SUPABASE_URL 和 VITE_SUPABASE_ANON_KEY。')
  return supabase
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseSnapshot(value: unknown): SharedSnapshot {
  if (!isRecord(value) || !isAppData(value.data)
    || !Number.isSafeInteger(value.revision) || Number(value.revision) < 1) {
    throw new Error('云端返回的数据格式无效；本机缓存未更改。')
  }
  return { data: value.data, revision: Number(value.revision) }
}

export async function loadSharedState(seedData: AppData): Promise<SharedSnapshot> {
  const api = client()
  const { data, error } = await api
    .from('shared_app_state')
    .select('data, revision')
    .eq('id', 'active')
    .maybeSingle()
  if (error) throw error
  if (data) return parseSnapshot({ data: data.data, revision: data.revision })

  const { data: initialized, error: initializeError } = await api.rpc(
    'initialize_shared_app_state',
    { p_data: seedData },
  )
  if (initializeError) throw initializeError
  return parseSnapshot(initialized)
}

export async function saveSharedState(
  data: AppData,
  expectedRevision: number,
): Promise<SharedSnapshot> {
  const { data: result, error } = await client().rpc('save_shared_app_state', {
    p_expected_revision: expectedRevision,
    p_data: data,
  })
  if (error) {
    if (error.message.includes('sync_conflict')) {
      throw new Error('其他成员刚更新了数据，已载入最新版本；请检查后重新提交。')
    }
    throw error
  }
  return parseSnapshot(result)
}

export function subscribeToSharedState(
  onChange: () => void,
  onStatus: (status: CloudStatus) => void,
): RealtimeChannel {
  return client()
    .channel('shared-app-state')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'shared_app_state', filter: 'id=eq.active' },
      onChange,
    )
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') onStatus('connected')
      else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        onStatus('offline')
      } else {
        onStatus('connecting')
      }
    })
}

export async function removeCloudChannel(channel: RealtimeChannel): Promise<void> {
  const result = await client().removeChannel(channel)
  if (result !== 'ok') throw new Error(`关闭实时同步频道失败：${result}`)
}
